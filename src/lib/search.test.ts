import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/search/route";
import * as search from "./search-store";
import { resolveSession } from "./session";

vi.mock("./session");

const user = {
  id: "user",
  name: "User",
  email: "user@example.com",
  workspaceId: "test-workspace",
  role: "viewer" as const,
  emailVerifiedAt: null,
};
const results = {
  accounts: [],
  useCases: [],
  deployments: [],
  contacts: [],
  asks: [],
};
const request = (q: string) =>
  new NextRequest(`http://localhost/api/search?q=${encodeURIComponent(q)}`);

beforeEach(() => vi.mocked(resolveSession).mockResolvedValue(user));
afterEach(() => vi.restoreAllMocks());

describe("Workspace search API", () => {
  it("requires authentication before looking up records", async () => {
    vi.mocked(resolveSession).mockResolvedValueOnce(null);
    const store = vi.spyOn(search, "searchWorkspace");
    expect((await GET(request("Northstar"))).status).toBe(401);
    expect(store).not.toHaveBeenCalled();
  });

  it.each([
    [" \n ", ""],
    ["  NortH  ", "NortH"],
  ])("passes query %j to the search store", async (raw, query) => {
    const store = vi
      .spyOn(search, "searchWorkspace")
      .mockResolvedValue(results);
    const response = await GET(request(raw));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual(results);
    expect(store).toHaveBeenCalledWith(query);
  });

  it("rejects overlong and NUL-containing input and handles database failure", async () => {
    const store = vi
      .spyOn(search, "searchWorkspace")
      .mockRejectedValue(new Error("database error"));
    expect((await GET(request("a".repeat(201)))).status).toBe(400);
    expect((await GET(request("a\0b"))).status).toBe(400);
    expect(store).not.toHaveBeenCalled();
    expect((await GET(request("Northstar"))).status).toBe(503);
  });
});

it("treats ILIKE metacharacters as literal substring characters", () => {
  expect(search.searchPattern(String.raw`100%_C:\ops`)).toBe(
    String.raw`%100\%\_C:\\ops%`,
  );
});
