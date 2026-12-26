import { describe, expect, it } from "vitest";
import { describeActivity, formatArr } from "./accounts";

const now = Date.parse("2026-12-20T12:00:00.000Z");

describe("account display formatting", () => {
  it("presents recent dates and highlights activity strictly older than seven days", () => {
    expect(
      describeActivity(new Date("2026-12-20T11:00:00.000Z"), now),
    ).toMatchObject({ label: "Today", quiet: false });
    expect(describeActivity(new Date("2026-12-19T12:00:00.000Z"), now)).toEqual(
      { label: "1 day ago", date: "Dec 19, 2026", quiet: false },
    );
    expect(
      describeActivity(new Date("2026-12-13T12:00:00.000Z"), now).quiet,
    ).toBe(false);
    expect(describeActivity(new Date("2026-12-13T11:59:59.999Z"), now)).toEqual(
      { label: "7 days ago", date: "Dec 13, 2026", quiet: true },
    );
  });

  it("presents missing or invalid dates without treating them as quiet", () => {
    const empty = { label: "No activity yet", date: null, quiet: false };
    expect(describeActivity(null, now)).toEqual(empty);
    expect(describeActivity(new Date(NaN), now)).toEqual(empty);
  });

  it("distinguishes zero ARR from missing ARR", () => {
    expect(formatArr(0)).toBe("$0");
    expect(formatArr(125000)).toBe("$125,000");
    expect(formatArr(null)).toBe("—");
  });
});
