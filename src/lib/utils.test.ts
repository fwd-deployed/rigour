import { describe, expect, it } from "vitest";
import { cn } from "./utils";

describe("cn", () => {
  it("joins truthy classes and resolves conflicting Tailwind utilities", () => {
    expect(cn("px-2 font-bold", { hidden: false, block: true }, ["px-4"])).toBe(
      "font-bold block px-4",
    );
  });

  it("returns an empty string without classes", () => {
    expect(cn(null, undefined, false)).toBe("");
  });
});
