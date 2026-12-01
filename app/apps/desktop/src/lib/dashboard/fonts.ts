// SPDX-License-Identifier: Apache-2.0
// The app font's faces, for HTML dashboards.
//
// A dashboard is an opaque-origin iframe with its own document, so it sees
// neither the app's @font-face rules nor FontFaces registered at runtime, and
// its CSP allows no font URL of ours. The host therefore posts the bytes of
// the faces that the app font (`--font-body`, sent as the `--app-font-body`
// token) names, and the SDK registers them under the same family names.
// System fonts ("System Korean") need no bytes.

import openSauceRegular from "../../assets/fonts/OpenSauceTwo-Regular.woff2?url";
import openSauceItalic from "../../assets/fonts/OpenSauceTwo-Italic.woff2?url";
import openSauceMedium from "../../assets/fonts/OpenSauceTwo-Medium.woff2?url";
import openSauceSemiBold from "../../assets/fonts/OpenSauceTwo-SemiBold.woff2?url";
import openSauceBold from "../../assets/fonts/OpenSauceTwo-Bold.woff2?url";
import openSauceBoldItalic from "../../assets/fonts/OpenSauceTwo-BoldItalic.woff2?url";
import pretendardVariable from "../../assets/fonts/PretendardVariable.woff2?url";
import { installedFontBytes, type FontBytes } from "../installedFont";
import { useStore } from "../../store";

type Source = { family: string; weight: string; style: string; url: string };

const OPEN_SAUCE: Source[] = [
  { family: "Open Sauce Two", weight: "400", style: "normal", url: openSauceRegular },
  { family: "Open Sauce Two", weight: "400", style: "italic", url: openSauceItalic },
  { family: "Open Sauce Two", weight: "500", style: "normal", url: openSauceMedium },
  { family: "Open Sauce Two", weight: "600", style: "normal", url: openSauceSemiBold },
  { family: "Open Sauce Two", weight: "700", style: "normal", url: openSauceBold },
  { family: "Open Sauce Two", weight: "700", style: "italic", url: openSauceBoldItalic },
];
const PRETENDARD: Source[] = [
  { family: "Pretendard Variable", weight: "45 920", style: "normal", url: pretendardVariable },
];

/** Total bytes posted to one dashboard at most; larger font sets are skipped. */
const MAX_DASHBOARD_FONT_BYTES = 48 * 1024 * 1024;

const cache = new Map<string, Promise<ArrayBuffer>>();
function bundled(url: string): Promise<ArrayBuffer> {
  let hit = cache.get(url);
  if (!hit) {
    hit = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`font ${r.status}`);
      return r.arrayBuffer();
    });
    hit.catch(() => cache.delete(url));
    cache.set(url, hit);
  }
  return hit;
}

/** Changes whenever the faces to send change. */
export function dashboardFontKey(): string {
  const s = useStore.getState();
  return `${s.appFont}|${s.customFonts.app}|${s.customFontStatus.app}`;
}

export async function dashboardFonts(): Promise<FontBytes[]> {
  const { appFont } = useStore.getState();
  let faces: FontBytes[];
  if (appFont === "custom") {
    // The installed face (if found), then Open Sauce, which stands behind it.
    faces = [...installedFontBytes("app"), ...(await load(OPEN_SAUCE))];
  } else if (appFont === "pretendard") faces = await load(PRETENDARD);
  else if (appFont === "sauce") faces = await load(OPEN_SAUCE);
  else faces = [];
  // A face that would pass the cap is skipped; the ones after it still fit.
  let total = 0;
  return faces.filter((f) => {
    if (total + f.data.byteLength > MAX_DASHBOARD_FONT_BYTES) return false;
    total += f.data.byteLength;
    return true;
  });
}

async function load(sources: Source[]): Promise<FontBytes[]> {
  return Promise.all(
    sources.map(async ({ url, ...desc }) => ({ ...desc, data: await bundled(url) })),
  );
}
