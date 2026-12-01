// SPDX-License-Identifier: Apache-2.0
//! User-installed fonts for the App font / Note font "Installed
//! font…" choice (lib/prefs.ts).
//!
//! macOS WKWebView shows page CSS only the fonts that ship with the OS (a
//! fingerprinting defence), so a typed `font-family` name never matched a font
//! the user installed in ~/Library/Fonts or /Library/Fonts. The webview asks
//! here instead: the platform font folders are scanned once (fontdb —
//! /System/Library/Fonts, /Library/Fonts and ~/Library/Fonts on macOS;
//! C:\Windows\Fonts and the per-user Fonts folder on Windows), the typed name
//! is matched against each face's family names (every language in the font's
//! name table, so "나눔고딕" and "NanumGothic" both work) and PostScript name,
//! and the closest face's bytes are returned for the page to register as a
//! `FontFace`. Read-only, and only files the scan found in those folders: the
//! caller names a font, never a path.

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use crate::error::AppError;

type AppResult<T> = Result<T, AppError>;

/// Sanity cap: the largest CJK fonts are ~30 MB.
const MAX_FONT_BYTES: u64 = 64 * 1024 * 1024;
const MAX_NAME_CHARS: usize = 64;

/// The last scan and when it ran. A miss rescans (a font installed while the
/// app runs), but at most every `RESCAN_AFTER`, so typing a name letter by
/// letter does not walk the font folders on every keystroke.
static DB: Mutex<Option<(fontdb::Database, Instant)>> = Mutex::new(None);
const RESCAN_AFTER: Duration = Duration::from_secs(10);

fn normalize(s: &str) -> String {
    s.chars()
        .filter(|c| !c.is_whitespace() && *c != '-' && *c != '_')
        .flat_map(char::to_lowercase)
        .collect()
}

/// One matched face: where it lives and how heavy it is.
struct Hit {
    path: PathBuf,
    index: u32,
    weight: u16,
    italic: bool,
}

fn find_in(db: &fontdb::Database, key: &str) -> Vec<Hit> {
    db.faces()
        .filter(|f| {
            normalize(&f.post_script_name) == key
                || f.families.iter().any(|(name, _)| normalize(name) == key)
        })
        .filter_map(|f| match &f.source {
            fontdb::Source::File(p) | fontdb::Source::SharedFile(p, _) => Some(Hit {
                path: p.clone(),
                index: f.index,
                weight: f.weight.0,
                italic: f.style != fontdb::Style::Normal,
            }),
            fontdb::Source::Binary(_) => None,
        })
        .collect()
}

/// Matches for `key`: the cached scan, rescanned on a miss (see `DB`).
fn find(key: &str) -> Vec<Hit> {
    let mut guard = DB.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((db, scanned)) = guard.as_ref() {
        let hits = find_in(db, key);
        if !hits.is_empty() || scanned.elapsed() < RESCAN_AFTER {
            return hits;
        }
    }
    let mut db = fontdb::Database::new();
    db.load_system_fonts();
    let hits = find_in(&db, key);
    *guard = Some((db, Instant::now()));
    hits
}

/// The face nearest `weight`, upright preferred. None when asking for a bold
/// (>= 600) and the family has nothing heavier than 500: the page then lets
/// the browser synthesize bold from the regular face.
fn pick(hits: Vec<Hit>, weight: u16) -> Option<Hit> {
    let best = hits
        .into_iter()
        .min_by_key(|h| (h.italic, (i32::from(h.weight) - i32::from(weight)).abs()))?;
    if weight >= 600 && best.weight < 600 {
        return None;
    }
    Some(best)
}

fn be_u32(b: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes(b.get(at..at + 4)?.try_into().ok()?))
}

fn be_u16(b: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes(b.get(at..at + 2)?.try_into().ok()?))
}

/// A `FontFace` cannot take a TrueType collection (.ttc), so copy face
/// `index` out into a standalone font: its table directory with each table
/// re-packed (4-byte aligned) behind it. Table checksums are per table and
/// stay valid; nothing is parsed beyond the directory.
fn extract_from_collection(b: &[u8], index: u32) -> Option<Vec<u8>> {
    let count = be_u32(b, 8)?;
    if index >= count {
        return None;
    }
    let dir = be_u32(b, 12 + 4 * index as usize)? as usize;
    let num_tables = be_u16(b, dir + 4)? as usize;
    let mut out = b.get(dir..dir + 12 + 16 * num_tables)?.to_vec();
    for i in 0..num_tables {
        let rec = dir + 12 + 16 * i;
        let offset = be_u32(b, rec + 8)? as usize;
        let length = be_u32(b, rec + 12)? as usize;
        let table = b.get(offset..offset.checked_add(length)?)?;
        while out.len() % 4 != 0 {
            out.push(0);
        }
        let new_offset = u32::try_from(out.len()).ok()?;
        out[12 + 16 * i + 8..12 + 16 * i + 12].copy_from_slice(&new_offset.to_be_bytes());
        out.extend_from_slice(table);
    }
    Some(out)
}

fn read_face(hit: &Hit) -> AppResult<Vec<u8>> {
    let size = std::fs::metadata(&hit.path)?.len();
    if size > MAX_FONT_BYTES {
        return Err(AppError::new("font_too_large"));
    }
    let bytes = std::fs::read(&hit.path)?;
    if bytes.starts_with(b"ttcf") {
        return extract_from_collection(&bytes, hit.index)
            .ok_or_else(|| AppError::new("font_unreadable"));
    }
    Ok(bytes)
}

/// The font file for an installed family, as raw bytes. Errors are codes the
/// settings screen turns into a short notice: `font_not_found` (no family by
/// that name, or no bold face when `weight >= 600`), `font_too_large`,
/// `font_unreadable`.
#[tauri::command]
pub async fn read_installed_font(
    webview: tauri::Webview,
    name: String,
    weight: u16,
) -> AppResult<tauri::ipc::Response> {
    crate::agent_runner::trusted_window(&webview)?;
    let key = normalize(&name.chars().take(MAX_NAME_CHARS).collect::<String>());
    if key.is_empty() {
        return Err(AppError::new("font_not_found"));
    }
    let bytes = tauri::async_runtime::spawn_blocking(move || -> AppResult<Vec<u8>> {
        let hit = pick(find(&key), weight).ok_or_else(|| AppError::new("font_not_found"))?;
        read_face(&hit)
    })
    .await
    .map_err(|e| AppError::new(e.to_string()))??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hit(weight: u16, italic: bool) -> Hit {
        Hit { path: PathBuf::new(), index: 0, weight, italic }
    }

    #[test]
    fn names_match_ignoring_case_spaces_and_dashes() {
        assert_eq!(normalize("Nanum Gothic"), normalize("nanumgothic"));
        assert_eq!(normalize("Elice DX-Neolli"), "elicedxneolli");
        assert_eq!(normalize("나눔 고딕"), "나눔고딕");
    }

    #[test]
    fn picks_the_nearest_upright_weight_and_refuses_a_fake_bold() {
        let got = pick(vec![hit(700, false), hit(400, true), hit(400, false)], 400).unwrap();
        assert_eq!((got.weight, got.italic), (400, false));
        assert!(pick(vec![hit(300, false), hit(500, false)], 700).is_none());
        assert_eq!(pick(vec![hit(400, false), hit(800, false)], 700).unwrap().weight, 800);
    }

    #[test]
    fn copies_one_face_out_of_a_collection() {
        // A 2-face collection; face 1 has one 4-byte table "abcd".
        let mut b = b"ttcf".to_vec();
        b.extend_from_slice(&0x0001_0000u32.to_be_bytes());
        b.extend_from_slice(&2u32.to_be_bytes());
        b.extend_from_slice(&20u32.to_be_bytes()); // face 0 (unused)
        b.extend_from_slice(&20u32.to_be_bytes()); // face 1
        let dir = b.len();
        assert_eq!(dir, 20);
        b.extend_from_slice(&0x0001_0000u32.to_be_bytes());
        b.extend_from_slice(&1u16.to_be_bytes());
        b.extend_from_slice(&[0; 6]);
        b.extend_from_slice(b"abcd");
        b.extend_from_slice(&7u32.to_be_bytes()); // checksum
        b.extend_from_slice(&48u32.to_be_bytes()); // offset in the collection
        b.extend_from_slice(&4u32.to_be_bytes());
        b.extend_from_slice(b"DATA");
        let out = extract_from_collection(&b, 1).unwrap();
        assert_eq!(&out[0..4], &0x0001_0000u32.to_be_bytes());
        assert_eq!(be_u32(&out, 12 + 8), Some(28)); // re-pointed behind the directory
        assert_eq!(&out[28..32], b"DATA");
        assert!(extract_from_collection(&b, 2).is_none());
    }
}
