import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { twoLines } from "@/lib/agent/agent";
import * as llm from "@/lib/ai/llm";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import { extractCall, parseReply } from "@/lib/closeouts/extract";
import { postCloseout, postItemReview } from "@/lib/closeouts/handlers";
import { pendingCloseouts } from "@/lib/closeouts/store";
import { postLiveQuery } from "@/lib/live/handlers";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { seedDatabase } from "./seed";

const connectionString = process.env.DATABASE_URL;

describe.skipIf(!connectionString)("Mid-call query and call closeout", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  const secret = "s".repeat(64);
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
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
    await seedDatabase(db);
    vi.spyOn(databaseModule, "getDb").mockReturnValue(db);
    vi.spyOn(databaseModule, "getSystemDb").mockReturnValue(db);
    vi.stubEnv("SESSION_SECRET", secret);
    vi.stubEnv("LLM_PROVIDER", "mock");
    vi.stubEnv("EMBEDDINGS_PROVIDER", "mock");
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

  const lines = [
    { speaker: "them", text: "Can you add Salesforce sync by Friday?" },
    { speaker: "them", text: "I wish the export would be easier." },
    { speaker: "you", text: "We will send the rollout plan." },
  ];

  const closeout = async (body: object = {}) =>
    postCloseout(
      await request("/api/live/closeouts", {
        key: randomUUID(),
        accountId,
        useCaseId,
        title: "Northstar architecture call",
        lines,
        ...body,
      }),
    );

  const review = async (id: string, action: string) =>
    postItemReview(await request(`/api/closeouts/items/${id}`, { action }), {
      params: Promise.resolve({ id }),
    });

  const counts = async () => ({
    asks: (await db.select().from(schema.asks)).length,
    activities: (await db.select().from(schema.activities)).length,
  });

  it("answers a question in two cited lines", async () => {
    const response = await postLiveQuery(
      await request("/api/live/query", {
        accountId,
        question: "Is production on PrivateLink?",
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.answer).toContain("[1]");
    expect(body.citations.length).toBeGreaterThan(0);
    expect(body.citations.length).toBeLessThanOrEqual(3);

    const denied = await postLiveQuery(
      await request("/api/live/query", { question: "Hello?" }, false),
    );
    expect(denied.status).toBe(401);
    const empty = await postLiveQuery(
      await request("/api/live/query", { accountId, question: " " }),
    );
    expect(empty.status).toBe(400);
  });

  it("keeps answers to two sentences", () => {
    expect(
      twoLines("Yes. [1] It is in prod [2].\nMore detail. Even more."),
    ).toBe("Yes. [1] It is in prod [2].");
    const long = twoLines(`${"word ".repeat(80)}[3].`);
    expect(long.length).toBeLessThan(250);
    expect(long).toContain("…");
  });

  it("drafts a call once and writes only what is approved", async () => {
    const before = await counts();
    const key = randomUUID();
    const first = await closeout({ key });
    expect(first.status).toBe(201);
    const saved = await first.json();
    expect(saved.items).toBe(4);
    expect(await (await closeout({ key })).json()).toEqual(saved);
    expect(await counts()).toEqual(before);

    const [pending] = await pendingCloseouts();
    expect(pending.items.map((item) => item.type)).toEqual([
      "call",
      "ask",
      "follow_up",
      "feedback",
    ]);
    const [call, ask, followUp, feedback] = pending.items;
    expect(ask.body).toMatchObject({ waitingOn: "FDE", status: "Open" });
    expect(followUp.body.dueAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    for (const item of [call, ask, followUp])
      expect((await review(item.id, "approve")).status).toBe(200);
    expect((await review(ask.id, "approve")).status).toBe(409);
    expect((await review(feedback.id, "dismiss")).status).toBe(200);
    // A call, a follow-up and the note that records the ask.
    expect(await counts()).toEqual({
      asks: before.asks + 1,
      activities: before.activities + 3,
    });
    const timeline = await db
      .select()
      .from(schema.activities)
      .orderBy(desc(schema.activities.createdAt))
      .limit(3);
    expect(timeline.map((item) => item.kind).sort()).toEqual([
      "Call",
      "Follow-up",
      "Note",
    ]);
    expect(await pendingCloseouts()).toEqual([]);
  });

  it("trims a long call's summary so that it can be approved", async () => {
    vi.stubEnv("LLM_PROVIDER", "ollama");
    const complete = vi
      .spyOn(llm, "complete")
      .mockResolvedValue(JSON.stringify({ summary: "s".repeat(4000) }));
    await closeout({
      lines: Array.from({ length: 80 }, () => ({
        speaker: "them",
        text: "word ".repeat(200),
      })),
    });
    complete.mockRestore();
    vi.stubEnv("LLM_PROVIDER", "mock");
    const [pending] = await pendingCloseouts();
    expect((await review(pending.items[0].id, "approve")).status).toBe(200);
  });

  it("dates a retried call by when it ended", async () => {
    await closeout({ endedAt: Date.parse("2026-03-02T10:00:00Z") });
    const [pending] = await pendingCloseouts();
    const [call] = pending.items;
    const followUp = pending.items.find((item) => item.type === "follow_up")!;
    expect(call.body.occurredAt).toBe("2026-03-02T10:00:00.000Z");
    expect(followUp.body.dueAt).toBe("2026-03-05");
  });

  it("records approved feedback as a Product Feedback ask", async () => {
    await closeout();
    const [pending] = await pendingCloseouts();
    const item = pending.items.find(({ type }) => type === "feedback")!;
    await review(item.id, "approve");
    const [ask] = await db
      .select()
      .from(schema.asks)
      .orderBy(desc(schema.asks.createdAt))
      .limit(1);
    expect(ask).toMatchObject({
      kind: "Product Feedback",
      waitingOn: "Core Product",
      accountId,
    });
  });

  it("rejects bad input and saves nothing when the model fails", async () => {
    expect((await closeout({ lines: [] })).status).toBe(400);
    expect((await closeout({ key: "nope" })).status).toBe(400);
    expect((await closeout({ accountId: randomUUID() })).status).toBe(404);

    vi.stubEnv("LLM_PROVIDER", "ollama");
    const complete = vi.spyOn(llm, "complete").mockResolvedValue("no json");
    const before = (await db.select().from(schema.callCloseouts)).length;
    expect((await closeout()).status).toBe(503);
    expect((await db.select().from(schema.callCloseouts)).length).toBe(before);
    complete.mockRestore();
    vi.stubEnv("LLM_PROVIDER", "mock");
  });

  it("keeps commitments that differ only by a short word", async () => {
    const found = await extractCall(
      ["QA", "IT", "QA"].map((team) => ({
        speaker: "you",
        text: `We will send API docs to ${team}.`,
      })),
      new Date(),
    );
    expect(found.followUps).toHaveLength(2);
  });

  it("cleans up what a model returns", () => {
    const parsed = parseReply(
      'Sure: {"summary":"Talked.","asks":[{"title":"Add SCIM","kind":"nonsense","waiting_on":"customer"},{}],"follow_ups":[{"summary":"Send plan","due_date":"2020-01-01"}]}',
      new Date("2026-03-02T10:00:00Z"),
    );
    expect(parsed.asks).toEqual([
      expect.objectContaining({
        kind: "Delivery Task",
        waitingOn: "Customer",
        priority: "P2",
      }),
    ]);
    expect(parsed.followUps[0].dueDate).toBe("2026-03-05");
    expect(parsed.feedback).toEqual([]);
  });
});
