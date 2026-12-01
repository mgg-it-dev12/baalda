// SPDX-License-Identifier: Apache-2.0
// App font + Korean/custom font choices (lib/prefs.ts).
import { describe, expect, it } from "vitest";
import { appFontStack, customFontStack, EDITOR_FONTS, sanitizeFontName } from "../prefs";

describe("custom font names", () => {
  it("cannot close the CSS string or start a new declaration", () => {
    expect(sanitizeFontName('Evil"; } body { color: red; } "')).toBe("Evil body color red");
    expect(sanitizeFontName("a\\b\n'c'")).toBe("abc");
    expect(sanitizeFontName("  Nanum   Gothic ")).toBe("Nanum Gothic");
    expect(sanitizeFontName("나눔고딕")).toBe("나눔고딕");
  });

  it("quotes the name in front of the fallback, or uses the fallback alone", () => {
    expect(customFontStack("Nanum Gothic", "var(--font-body)", "editor")).toBe(
      '"Baalda Installed Note Font", "Nanum Gothic", var(--font-body)',
    );
    expect(customFontStack('  ";{} ', "var(--font-body)", "editor")).toBe("var(--font-body)");
  });
});

describe("app font stacks", () => {
  it("keeps the stylesheet default for Open Sauce and an empty custom name", () => {
    expect(appFontStack("sauce")).toBeNull();
    expect(appFontStack("custom", "   ")).toBeNull();
  });

  it("never references --font-body (it is the property being set)", () => {
    for (const id of ["pretendard", "systemko"] as const) {
      expect(appFontStack(id)).not.toContain("--font-body");
    }
    expect(appFontStack("custom", "Nanum Gothic")).toMatch(
      /^"Baalda Installed App Font", "Nanum Gothic", "Open Sauce Two", /,
    );
  });

  it("keeps the original five note fonts", () => {
    expect(EDITOR_FONTS.slice(0, 5).map((f) => f.id)).toEqual(["sauce", "inter", "literata", "atkinson", "plexmono"]);
  });
});
