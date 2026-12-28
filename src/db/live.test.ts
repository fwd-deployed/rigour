import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as llm from "@/lib/ai/llm";
import { postAsk } from "@/lib/ask-handlers";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import { postLiveContext } from "@/lib/live/handlers";
import type { Card } from "@/lib/live/types";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { getDefaultWorkspaceId } from "./workspaces";
import { seedDatabase } from "./seed";

const connectionString = process.env.DATABASE_URL;

describe.skipIf(!connectionString)("Live context cards", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  const secret = "s".repeat(64);
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let workspaceId: string;
  let accountId: string;
  let useCaseId: string;

  beforeAll(async () => {
    admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
    await admin.query(`CREATE DATABASE "${database}"`);
    const url = new URL(connectionString!);
    url.pathname = `/${database}`;
    pool = new Pool({ connectionString: url.href });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: "drizzle" });
    workspaceId = await getDefaultWorkspaceId(db);
    await seedDatabase(db);
    vi.spyOn(databaseModule, "getDb").mockReturnValue(db);
    vi.spyOn(databaseModule, "getSystemDb").mockReturnValue(db);
    vi.stubEnv("SESSION_SECRET", secret);
    vi.stubEnv("LLM_PROVIDER", "mock");
    [{ id: accountId }] = await db
      .select()
      .from(schema.accounts)
      .where(eq(schema.accounts.name, "Northstar Health"));
    [{ id: useCaseId }] = await db
      .select()
      .from(schema.useCases)
      .where(eq(schema.useCases.title, "Safety escalation evals"));
  }, 15000);

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin?.end();
  });

  async function request(url: string, body: object, signedIn = true) {
    const [user] = await db.select().from(schema.users);
    return new NextRequest(`http://localhost${url}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(signedIn && {
          Cookie: `${SESSION_COOKIE}=${createSessionToken(user.id, secret)}`,
        }),
      },
      body: JSON.stringify(body),
    });
  }

  async function cards(lines: string[], model = false) {
    const response = await postLiveContext(
      await request("/api/live/context", {
        accountId,
        useCaseId,
        lines,
        model,
      }),
    );
    expect(response.status).toBe(200);
    return ((await response.json()) as { cards: Card[] }).cards;
  }
  const titles = (found: Card[]) => found.map((card) => card.title);

  it("requires a session and a use case of the account", async () => {
    const body = { accountId, useCaseId, lines: ["PrivateLink"] };
    const signedOut = await request("/api/live/context", body, false);
    expect((await postLiveContext(signedOut)).status).toBe(401);
    for (const wrong of [
      { ...body, useCaseId: randomUUID() },
      { ...body, accountId: "nope" },
    ]) {
      const response = await postLiveContext(
        await request("/api/live/context", wrong),
      );
      expect(response.status).toBe(404);
    }
    const long = { ...body, lines: Array(13).fill("x") };
    expect(
      (await postLiveContext(await request("/api/live/context", long))).status,
    ).toBe(400);
  });

  it("shows the topology and flags only what is new", async () => {
    const found = await cards([
      "Is our production deployment on PrivateLink?",
      "Does the integration support Okta SCIM?",
      "Could you also sync cases into Salesforce?",
    ]);
    expect(titles(found)).toContain("Not in scope: Salesforce");
    // Already connected at this account, so not a new commitment.
    expect(titles(found)).not.toContain("Not in scope: SCIM");
    expect(titles(found)).not.toContain("Not in scope: Okta");
    expect(titles(found)).not.toContain("Not in scope: PrivateLink");
    const production = found.find((card) =>
      card.title.startsWith("Northstar Production"),
    );
    expect(production).toMatchObject({ kind: "deployment" });
    expect(production?.body).toContain("PrivateLink");
    expect(await cards(["Thanks, speak soon."])).toEqual([]);
  });

  it("recalls compliance notes, tracked blockers and Slack decisions", async () => {
    const [user] = await db.select().from(schema.users);
    await db.insert(schema.asks).values({
      workspaceId,
      accountId,
      title: "Fix webhook retry timeout",
      kind: "Blocker",
      waitingOn: "Core Product",
      status: "In Progress",
      priority: "P0",
      externalUrl: "https://linear.app/rigour/issue/RIG-7/retry",
    });
    await db.insert(schema.activities).values({
      workspaceId,
      accountId,
      authorId: user.id,
      kind: "Slack Decision",
      summary: "Agreed to redact transcripts before evaluation export.",
      occurredAt: new Date(),
    });
    const found = await cards([
      "Where are we on the webhook retry timeout?",
      "Do we redact transcripts in the evaluation export, for HIPAA?",
    ]);
    expect(found.find((card) => card.kind === "ask")?.body).toContain(
      "Linear: In Progress · Blocker",
    );
    expect(found.find((card) => card.kind === "decision")?.body).toContain(
      "redact transcripts",
    );
    expect(found.map((card) => card.kind)).toContain("compliance");
  });

  it("flags go-live dates that differ from the target", async () => {
    await db
      .update(schema.useCases)
      .set({ targetGoLiveDate: "2027-03-15" })
      .where(eq(schema.useCases.id, useCaseId));
    expect(titles(await cards(["We go live on March 15."]))).not.toContain(
      "New go-live date?",
    );
    expect(titles(await cards(["Can we go live next month?"]))).toContain(
      "New go-live date?",
    );
  });

  it("adds what the model hears, and ignores what was never said", async () => {
    vi.stubEnv("LLM_PROVIDER", "ollama");
    const complete = vi.spyOn(llm, "complete").mockResolvedValue(
      `Sure: {"topics": ["VPC peering"], "commitments": [
        {"phrase": "nightly CSV export to their lakehouse", "kind": "integration"},
        {"phrase": "mainframe bridge", "kind": "integration"},
        {"phrase": "good to see you", "kind": "integration"},
        {"phrase": "Does it support Okta SCIM", "kind": "configuration"}]}`,
    );
    const line = "Could you drop a nightly CSV export into our lakehouse?";
    expect(await cards([line])).toEqual([]);
    expect(complete).not.toHaveBeenCalled();
    const found = await cards([line], true);
    expect(titles(found)).toContain(
      "Not in scope: nightly CSV export to their lakehouse",
    );
    expect(titles(found).join()).not.toMatch(/mainframe|good to see|Okta/);
    expect(found.map((card) => card.kind)).toContain("deployment");
    const greeting = await cards(["Good to see you again."], true);
    expect(greeting.map((card) => card.kind)).not.toContain("scope");
    complete.mockResolvedValue("I can't produce JSON.");
    expect(await cards([line], true)).toEqual([]);
    complete.mockRejectedValue(new Error("Ollama is down."));
    expect(await cards([line], true)).toEqual([]);
    complete.mockRestore();
    vi.stubEnv("LLM_PROVIDER", "mock");
  });

  it("queues a warning as an ask, after which it is tracked", async () => {
    const lines = ["Could you also sync cases into Salesforce?"];
    const warning = (await cards(lines)).find((card) => card.kind === "scope")!;
    const response = await postAsk(await request("/api/asks", warning.ask!));
    expect(response.status).toBe(201);
    expect((await response.json()).ask).toMatchObject({
      accountId,
      useCaseId,
      title: "Scope: Salesforce",
      kind: "Integration Promise",
      tags: ["scope-creep"],
    });
    expect(titles(await cards(lines))).not.toContain(
      "Not in scope: Salesforce",
    );
  });
});
