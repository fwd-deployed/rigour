import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DELETE,
  PATCH,
} from "@/app/api/accounts/[id]/contacts/[contactId]/route";
import { GET, POST } from "@/app/api/accounts/[id]/contacts/route";
import type { Contact } from "@/db/schema";
import { withActiveContactAccount } from "./contact-store";
import {
  contactFormFields,
  contactPersonas,
  contactPersonaVariants,
  parseContactFields,
} from "./contacts";
import { resolveSession } from "./session";

vi.mock("./contact-store");
vi.mock("./session");

const accountId = "7269676f-7572-4000-8000-000000000101";
const contactId = "7269676f-7572-4000-8000-000000000301";
const collection = { params: Promise.resolve({ id: accountId }) };
const item = { params: Promise.resolve({ id: accountId, contactId }) };
const timestamp = new Date("2026-12-01T00:00:00Z");
const contact: Contact = {
  id: contactId,
  workspaceId: "workspace-1",
  accountId,
  name: "Priya Rao",
  persona: "Champion",
  email: "priya@example.com",
  roleTitle: null,
  commsChannel: "Slack: @priya",
  createdAt: timestamp,
  updatedAt: timestamp,
};
const store = {
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
};

function request(method: string, body?: unknown) {
  return new NextRequest(
    `http://localhost/api/accounts/${accountId}/contacts`,
    {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(resolveSession).mockResolvedValue({
    id: contactId,
    name: "FDE User",
    email: "fde@example.com",
    workspaceId: "test-workspace",
    role: "member",
    emailVerifiedAt: null,
  });
  vi.mocked(withActiveContactAccount).mockImplementation(async (_, action) =>
    action(store),
  );
});

describe("Contacts routes", () => {
  function allMethods() {
    return Promise.all([
      GET(request("GET"), collection),
      POST(request("POST", { name: "Priya", persona: "Champion" }), collection),
      PATCH(request("PATCH", { name: "Priya" }), item),
      DELETE(request("DELETE"), item),
    ]);
  }

  it("requires authentication before touching contacts", async () => {
    vi.mocked(resolveSession).mockResolvedValue(null);
    expect((await allMethods()).map(({ status }) => status)).toEqual([
      401, 401, 401, 401,
    ]);
    expect(withActiveContactAccount).not.toHaveBeenCalled();
  });

  it("rejects invalid account and contact IDs", async () => {
    expect(
      (
        await GET(request("GET"), {
          params: Promise.resolve({ id: "invalid" }),
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await DELETE(request("DELETE"), {
          params: Promise.resolve({ id: accountId, contactId: "invalid" }),
        })
      ).status,
    ).toBe(400);
    expect(withActiveContactAccount).not.toHaveBeenCalled();
  });

  it("returns 404 for missing or archived accounts", async () => {
    vi.mocked(withActiveContactAccount).mockResolvedValue(undefined);
    expect((await allMethods()).map(({ status }) => status)).toEqual([
      404, 404, 404, 404,
    ]);
    for (const method of Object.values(store))
      expect(method).not.toHaveBeenCalled();
  });

  it("lists contacts scoped to the account, including an empty result", async () => {
    store.list.mockResolvedValueOnce([contact]).mockResolvedValueOnce([]);
    const response = await GET(request("GET"), collection);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      contacts: [{ id: contactId, accountId }],
    });
    expect(withActiveContactAccount).toHaveBeenCalledWith(
      accountId,
      expect.any(Function),
    );
    expect(await (await GET(request("GET"), collection)).json()).toEqual({
      contacts: [],
    });
  });

  it("creates a contact with a valid persona and defaults optional fields to null", async () => {
    store.create.mockResolvedValue(contact);
    const response = await POST(
      request("POST", { name: " Priya Rao ", persona: "Champion" }),
      collection,
    );
    expect(response.status).toBe(201);
    expect(store.create).toHaveBeenCalledWith({
      name: contact.name,
      persona: contact.persona,
      email: null,
      roleTitle: null,
      commsChannel: null,
    });
    expect(await response.json()).toMatchObject({ contact: { id: contactId } });
  });

  it("updates only supplied fields and returns the updated row", async () => {
    const updatedAt = new Date("2026-12-02T00:00:00Z");
    store.update.mockResolvedValue({ ...contact, email: null, updatedAt });
    const response = await PATCH(request("PATCH", { email: "" }), item);
    expect(response.status).toBe(200);
    expect(store.update).toHaveBeenCalledWith(contactId, { email: null });
    expect(await response.json()).toMatchObject({
      contact: { email: null, updatedAt: updatedAt.toISOString() },
    });
  });

  it("deletes a scoped contact and returns 404 if a contact is missing from the account", async () => {
    store.remove.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect((await DELETE(request("DELETE"), item)).status).toBe(204);
    expect(store.remove).toHaveBeenCalledWith(contactId);
    expect((await DELETE(request("DELETE"), item)).status).toBe(404);
    expect(
      (await PATCH(request("PATCH", { name: "Priya" }), item)).status,
    ).toBe(404);
  });

  it("rejects invalid or empty writes, and handles an unavailable store", async () => {
    expect(
      (await POST(request("POST", { name: "Priya" }), collection)).status,
    ).toBe(400);
    expect(
      (
        await POST(
          request("POST", { name: "Priya", persona: "Unknown" }),
          collection,
        )
      ).status,
    ).toBe(400);
    expect((await PATCH(request("PATCH", {}), item)).status).toBe(400);
    expect(
      (await PATCH(request("PATCH", { email: "invalid" }), item)).status,
    ).toBe(400);
    expect((await PATCH(request("PATCH"), item)).status).toBe(400);
    expect(store.create).not.toHaveBeenCalled();
    expect(store.update).not.toHaveBeenCalled();
    store.list.mockRejectedValue(new Error("database details"));
    const unavailable = await GET(request("GET"), collection);
    expect(unavailable.status).toBe(503);
    expect(await unavailable.text()).not.toContain("database details");
  });
});

describe("contact fields and persona styling", () => {
  it("formats all four supported personas with distinct badge variants", () => {
    for (const persona of contactPersonas)
      expect(parseContactFields({ persona })).toEqual({ persona });
    expect(
      new Set(contactPersonas.map((persona) => contactPersonaVariants[persona]))
        .size,
    ).toBe(4);
  });

  it("rejects whitespace-only names and unsupported fields; normalizes optional contact fields", () => {
    expect(() => parseContactFields({ name: "  " })).toThrow("contact name");
    expect(() => parseContactFields({ accountId })).toThrow("Unsupported");
    expect(
      parseContactFields({
        roleTitle: "  ",
        commsChannel: " Slack: @priya ",
        email: " priya@example.com ",
      }),
    ).toEqual({
      roleTitle: null,
      commsChannel: contact.commsChannel,
      email: contact.email,
    });
  });

  it("only submits modified edit values, including cleared optional values", () => {
    const form = new FormData();
    form.set("name", contact.name);
    form.set("persona", contact.persona);
    form.set("roleTitle", "");
    expect(contactFormFields(form, contact)).toEqual({});
    form.set("email", "");
    form.set("persona", "Operator");
    expect(contactFormFields(form, contact)).toEqual({
      email: "",
      persona: "Operator",
    });
    expect(contactFormFields(form)).toMatchObject({
      name: contact.name,
      persona: "Operator",
    });
  });
});
