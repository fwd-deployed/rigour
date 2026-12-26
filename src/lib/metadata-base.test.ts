import { describe, expect, it } from "vitest";
import { metadataBase } from "./metadata-base";

describe("metadataBase", () => {
  it("accepts http and https app URLs", () => {
    expect(metadataBase("https://crm.example.com")?.href).toBe(
      "https://crm.example.com/",
    );
    expect(metadataBase("http://localhost:3100")?.origin).toBe(
      "http://localhost:3100",
    );
  });

  it.each([undefined, "", "crm.example.com", "localhost:3000", "ftp://a.test"])(
    "ignores %j",
    (value) => {
      expect(metadataBase(value)).toBeUndefined();
    },
  );
});
