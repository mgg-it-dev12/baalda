// SPDX-License-Identifier: Apache-2.0
// Theme tokens and app-font faces pushed to a dashboard frame (host.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  key: "sauce||idle",
  faces: [{ family: "Open Sauce Two", weight: "400", style: "normal", data: new ArrayBuffer(1) }],
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("../../../store", () => ({ useStore: { getState: () => ({}) } }));
vi.mock("../../auth/authManager", () => ({ authManager: { api: {} } }));
vi.mock("../../sync/docSession", () => ({ syncManager: { registry: {} } }));
vi.mock("../../ipc", () => ({}));
vi.mock("../queries", () => ({ queryNotes: vi.fn() }));
vi.mock("../fonts", () => ({
  dashboardFontKey: () => mocks.key,
  dashboardFonts: async () => mocks.faces,
}));

import { DASHBOARD_PROTOCOL } from "../bridge";
import { dashboardTheme, pushDashboardTheme } from "../host";

const tokens: Record<string, string> = { "--font-body": '"Pretendard Variable", sans-serif', "--accent": "#123" };
beforeEach(() => {
  mocks.key = "sauce||idle";
  vi.stubGlobal("document", { documentElement: { dataset: { theme: "dark" } } });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: (name: string) => tokens[name] ?? "" }));
});
afterEach(() => vi.unstubAllGlobals());

const flush = () => new Promise((r) => setTimeout(r, 0));
function frame() {
  const posted: Array<{ event: string; result: unknown }> = [];
  const el = { contentWindow: { postMessage: (m: { event: string; result: unknown }) => posted.push(m) } };
  return { el: el as unknown as HTMLIFrameElement, posted };
}

describe("dashboard theme", () => {
  it("publishes the app font stack as --app-font-body", () => {
    const theme = dashboardTheme();
    expect(theme.theme).toBe("dark");
    expect(theme.tokens["--app-font-body"]).toBe('"Pretendard Variable", sans-serif');
    expect(theme.tokens["--accent"]).toBe("#123");
  });

  it("posts the faces once per font choice, and again after a reload", async () => {
    const { el, posted } = frame();
    pushDashboardTheme(el, true);
    await flush();
    expect(posted.map((m) => m.event)).toEqual(["theme", "fonts"]);
    expect(posted[1]).toMatchObject({ channel: DASHBOARD_PROTOCOL, result: { key: "sauce||idle", faces: mocks.faces } });

    pushDashboardTheme(el);
    await flush();
    expect(posted.map((m) => m.event)).toEqual(["theme", "fonts", "theme"]);

    mocks.key = "pretendard||idle";
    pushDashboardTheme(el);
    await flush();
    expect(posted.filter((m) => m.event === "fonts")).toHaveLength(2);

    pushDashboardTheme(el, true);
    await flush();
    expect(posted.filter((m) => m.event === "fonts")).toHaveLength(3);
  });
});
