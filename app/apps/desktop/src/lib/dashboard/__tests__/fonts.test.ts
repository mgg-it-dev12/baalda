// SPDX-License-Identifier: Apache-2.0
// The app font's faces posted to HTML dashboards (lib/dashboard/fonts.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  state: {
    appFont: "sauce" as string,
    customFonts: { app: "", editor: "" },
    customFontStatus: { app: "idle", editor: "idle" },
  },
  installed: [] as Array<{ family: string; weight: string; style: string; data: ArrayBuffer }>,
}));
vi.mock("../../../store", () => ({ useStore: { getState: () => mocks.state } }));
vi.mock("../../installedFont", () => ({ installedFontBytes: () => mocks.installed }));

import { dashboardFontKey, dashboardFonts } from "../fonts";

const fetched: string[] = [];
beforeEach(() => {
  fetched.length = 0;
  mocks.state.appFont = "sauce";
  mocks.state.customFonts.app = "";
  mocks.state.customFontStatus.app = "idle";
  mocks.installed = [];
  vi.stubGlobal("fetch", async (url: string) => {
    fetched.push(url);
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("dashboard fonts", () => {
  it("sends the bundled faces the app font names", async () => {
    const sauce = await dashboardFonts();
    expect(sauce.map((f) => f.family)).toEqual(Array(6).fill("Open Sauce Two"));
    expect(sauce.every((f) => f.data.byteLength === 8)).toBe(true);

    mocks.state.appFont = "pretendard";
    const pretendard = await dashboardFonts();
    expect(pretendard).toEqual([
      expect.objectContaining({ family: "Pretendard Variable", weight: "45 920", style: "normal" }),
    ]);
  });

  it("sends nothing for a system font", async () => {
    mocks.state.appFont = "systemko";
    expect(await dashboardFonts()).toEqual([]);
    expect(fetched).toEqual([]);
  });

  it("puts an installed font first, Open Sauce behind it", async () => {
    mocks.state.appFont = "custom";
    mocks.installed = [{ family: "Baalda Installed App Font", weight: "400", style: "normal", data: new ArrayBuffer(4) }];
    const faces = await dashboardFonts();
    expect(faces[0].family).toBe("Baalda Installed App Font");
    expect(faces.slice(1).every((f) => f.family === "Open Sauce Two")).toBe(true);
  });

  it("leaves out faces past the size cap", async () => {
    mocks.state.appFont = "custom";
    mocks.installed = [{ family: "Huge", weight: "400", style: "normal", data: new ArrayBuffer(49 * 1024 * 1024) }];
    const faces = await dashboardFonts();
    expect(faces.some((f) => f.family === "Huge")).toBe(false);
    expect(faces.length).toBe(6);
  });

  it("keys on the choice, the typed name and its lookup", () => {
    const before = dashboardFontKey();
    mocks.state.customFontStatus.app = "found";
    expect(dashboardFontKey()).not.toBe(before);
  });
});
