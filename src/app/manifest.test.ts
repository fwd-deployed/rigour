import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import manifest from "./manifest";

describe("web app manifest", () => {
  it("points each install icon at a PNG of the declared size", () => {
    const icons = manifest().icons ?? [];
    expect(icons.map(({ sizes }) => sizes)).toEqual(["192x192", "512x512"]);
    for (const { src, sizes } of icons) {
      const path = new URL(`../../public${src}`, import.meta.url);
      expect(existsSync(path)).toBe(true);
      const png = readFileSync(path);
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(sizes);
    }
  });
});
