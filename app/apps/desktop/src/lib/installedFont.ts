// SPDX-License-Identifier: Apache-2.0
// Make a font installed on this computer usable by page CSS.
//
// macOS WKWebView only resolves `font-family` names of fonts that ship with the
// OS (a fingerprinting defence), so a font in ~/Library/Fonts never matched by
// name. Rust finds it by family name in the OS font folders and returns its
// bytes (installed_fonts.rs); here they become a FontFace under the scope's
// alias, which prefs.ts `customFontStack` puts first. Regular (400) is
// required; bold (700) is registered when the family has one, else the
// browser synthesizes it.

import { readInstalledFont } from "./ipc";
import { CUSTOM_FONT_ALIAS, sanitizeFontName, type FontScope } from "./prefs";

/** found: registered; missing: no installed family by that name; unknown: the
 *  lookup itself failed (no Tauri, read error) — the typed name still applies. */
export type InstalledFontStatus = "idle" | "loading" | "found" | "missing" | "unknown";

/** A registered face and the bytes it came from (dashboards get a copy). */
export type FontBytes = { family: string; weight: string; style: string; data: ArrayBuffer };

const faces: Record<FontScope, FontFace[]> = { app: [], editor: [] };
const bytes: Record<FontScope, FontBytes[]> = { app: [], editor: [] };
const generation: Record<FontScope, number> = { app: 0, editor: 0 };

type Loaded = { face: FontFace; bytes: FontBytes };

function swapFaces(scope: FontScope, next: Loaded[]): void {
  bytes[scope] = next.map((l) => l.bytes);
  const set = typeof document === "undefined" ? undefined : document.fonts;
  if (!set) return;
  for (const l of next) set.add(l.face);
  for (const f of faces[scope]) set.delete(f);
  faces[scope] = next.map((l) => l.face);
}

/** The bytes behind the faces currently registered for `scope`. */
export function installedFontBytes(scope: FontScope): FontBytes[] {
  return bytes[scope];
}

async function face(scope: FontScope, name: string, weight: number): Promise<Loaded | null> {
  try {
    const data = await readInstalledFont(name, weight);
    const desc = { family: CUSTOM_FONT_ALIAS[scope], weight: String(weight), style: "normal" };
    // FontFace may detach the buffer it is given; keep our own copy for dashboards.
    const f = new FontFace(desc.family, data.slice(0), { weight: desc.weight, style: desc.style });
    return { face: await f.load(), bytes: { ...desc, data } };
  } catch (e) {
    if (String(e).includes("font_not_found")) return null;
    throw e;
  }
}

/**
 * Register `name` for `scope`, replacing what was there. A newer call for the
 * same scope wins: an older one that resolves late changes nothing and
 * answers null.
 */
export async function loadInstalledFont(scope: FontScope, name: string): Promise<InstalledFontStatus | null> {
  const gen = ++generation[scope];
  const safe = sanitizeFontName(name);
  if (!safe) {
    swapFaces(scope, []);
    return "idle";
  }
  try {
    const regular = await face(scope, safe, 400);
    if (gen !== generation[scope]) return null;
    if (!regular) {
      swapFaces(scope, []);
      return "missing";
    }
    const bold = await face(scope, safe, 700).catch(() => null);
    if (gen !== generation[scope]) return null;
    swapFaces(scope, bold ? [regular, bold] : [regular]);
    return "found";
  } catch {
    if (gen !== generation[scope]) return null;
    swapFaces(scope, []);
    return "unknown";
  }
}
