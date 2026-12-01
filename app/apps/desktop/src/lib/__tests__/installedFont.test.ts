// SPDX-License-Identifier: Apache-2.0
// Registering a user-installed font read by Rust (lib/installedFont.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const reads = vi.hoisted(() => [] as Array<{ name: string; weight: number; resolve: (v: unknown) => void; reject: (e: unknown) => void }>);
vi.mock("../ipc", () => ({
  readInstalledFont: (name: string, weight: number) =>
    new Promise((resolve, reject) => reads.push({ name, weight, resolve, reject })),
}));

import { loadInstalledFont } from "../installedFont";

const added = new Set<unknown>();
beforeEach(() => {
  reads.length = 0;
  added.clear();
  vi.stubGlobal("document", { fonts: { add: (f: unknown) => added.add(f), delete: (f: unknown) => added.delete(f) } });
  vi.stubGlobal(
    "FontFace",
    class {
      constructor(public family: string, public data: unknown, public desc: { weight: string }) {}
      load() { return Promise.resolve(this); }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("loadInstalledFont", () => {
  it("registers regular and bold under the scope's alias", async () => {
    const p = loadInstalledFont("editor", "NanumGothic");
    await flush();
    reads[0].resolve(new ArrayBuffer(4));
    await flush();
    reads[1].resolve(new ArrayBuffer(4));
    expect(await p).toBe("found");
    const faces = [...added] as Array<{ family: string; desc: { weight: string } }>;
    expect(faces.map((f) => [f.family, f.desc.weight])).toEqual([
      ["Baalda Installed Note Font", "400"],
      ["Baalda Installed Note Font", "700"],
    ]);
  });

  it("answers missing for an unknown family and clears the old faces", async () => {
    const p = loadInstalledFont("app", "NoSuchFont");
    await flush();
    reads[0].reject("font_not_found");
    expect(await p).toBe("missing");
    expect(added.size).toBe(0);
  });

  it("lets the newest name win over a slower older lookup", async () => {
    const older = loadInstalledFont("app", "Old");
    await flush();
    const newer = loadInstalledFont("app", "New");
    await flush();
    reads[1].reject("font_not_found");
    expect(await newer).toBe("missing");
    reads[0].resolve(new ArrayBuffer(4));
    expect(await older).toBeNull();
    expect(added.size).toBe(0);
  });
});
