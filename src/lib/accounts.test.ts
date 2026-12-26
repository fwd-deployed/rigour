import { describe, expect, it } from "vitest";
import {
  accountFormFields,
  accountMarkdownUrl,
  describeActivity,
  formatArr,
  type AccountFields,
} from "./accounts";
import { parseAccountFields } from "./account-validation";

const account: AccountFields = {
  name: "Northstar",
  domain: null,
  tier: "Enterprise",
  health: "Green",
  arr: 0,
  fdeOwnerId: "7269676f-7572-4000-8000-000000000001",
  industry: null,
  partnerOwner: "Morgan Ellis",
  slackChannelUrl: null,
  docsUrl: "https://example.com/",
  environmentNotes: "    first line\r\n    second line",
};

function editForm() {
  const form = new FormData();
  for (const [key, value] of Object.entries(account)) {
    form.set(key, String(value ?? "").replaceAll("\r\n", "\n"));
  }
  return form;
}

describe("account form payloads", () => {
  it("sends only edited fields, including cleared values", () => {
    const form = editForm();
    form.set("name", "Northstar Health");
    form.set("arr", "");
    form.set("partnerOwner", "");
    expect(accountFormFields(form, account)).toEqual({
      name: "Northstar Health",
      arr: null,
      partnerOwner: "",
    });
  });

  it("omits unchanged fields, including optional values and normalized line endings", () => {
    expect(accountFormFields(editForm(), account)).toEqual({});
  });

  it("keeps the create payload complete and converts ARR to a number", () => {
    expect(accountFormFields(editForm())).toMatchObject({
      name: "Northstar",
      arr: 0,
      domain: "",
      health: "Green",
    });
  });
});

describe("account field validation", () => {
  it("preserves indentation and Markdown line breaks, while clearing blank notes", () => {
    const notes = "    code block\n\nLine with a break  \nNext line  ";
    expect(parseAccountFields({ environmentNotes: notes })).toEqual({
      environmentNotes: notes,
    });
    expect(parseAccountFields({ environmentNotes: "  \n\t " })).toEqual({
      environmentNotes: null,
    });
    expect(() => parseAccountFields({ environmentNotes: 123 })).toThrow(
      "Environment notes",
    );
  });

  it("limits the serialized URL, including percent encoding added by normalization", () => {
    const prefix = "https://example.com/";
    const boundary = prefix + "x".repeat(2048 - prefix.length - 6) + "é";
    const normalized = new URL(boundary).href;
    expect(normalized).toHaveLength(2048);
    expect(
      parseAccountFields({ docsUrl: boundary, slackChannelUrl: "" }),
    ).toEqual({ docsUrl: normalized, slackChannelUrl: null });
    expect(parseAccountFields({ docsUrl: normalized })).toEqual({
      docsUrl: normalized,
    });
    expect(() => parseAccountFields({ docsUrl: boundary + "x" })).toThrow(
      "2048 characters after normalization",
    );
  });
});

describe("account Markdown links", () => {
  it.each([
    "/accounts?health=Yellow",
    "#environment-heading",
    "http://example.com/",
    "https://example.com/docs",
    "mailto:owner@example.com",
  ])("allows %s", (url) => {
    expect(accountMarkdownUrl(url)).toBe(url);
  });

  it.each([
    "",
    "//example.com",
    "/\\example.com",
    "/\t/example.com",
    "docs/page",
    "ftp://example.com",
    "javascript:void(0)",
  ])("rejects %j", (url) => {
    expect(accountMarkdownUrl(url)).toBeUndefined();
  });
});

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
