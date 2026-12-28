import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getAgentScope, postAgentMessage } from "@/lib/agent/handlers";
import { toDrafts, wantsDraft } from "@/lib/agent/drafts";
import { postActivity } from "@/lib/activity-handlers";
import { postAsk } from "@/lib/ask-handlers";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { getDefaultWorkspaceId } from "./workspaces";
import { seedDatabase } from "./seed";

const connectionString = process.env.DATABASE_URL;

describe.skipIf(!connectionString)("Context agent", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  const secret = "s".repeat(64);
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let workspaceId: string;
  let accountId: string;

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
    vi.stubEnv("EMBEDDINGS_PROVIDER", "mock");
    [{ id: accountId }] = await db
      .select()
      .from(schema.accounts)
      .where(eq(schema.accounts.name, "Northstar Health"));
  }, 15000);

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin?.end();
  });

  async function request(url: string, body?: object, signedIn = true) {
    const [user] = await db.select().from(schema.users);
    return new NextRequest(`http://localhost${url}`, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(signedIn && {
          cookie: `${SESSION_COOKIE}=${createSessionToken(user.id, secret)}`,
        }),
      },
      body: body && JSON.stringify(body),
    });
  }

  async function send(content: string, scope?: object) {
    const response = await postAgentMessage(
      await request("/api/agent", {
        scope,
        messages: [{ role: "user", content }],
      }),
    );
    expect(response.status).toBe(200);
    return response.json();
  }

  async function promptFor(content: string, scope?: object) {
    let prompt = "";
    vi.stubEnv("LLM_PROVIDER", "ollama");
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      prompt = JSON.parse(String(init.body)).messages.at(-1).content;
      return Response.json({ message: { content: "Ok [1]" } });
    });
    await send(content, scope);
    vi.unstubAllGlobals();
    vi.stubEnv("LLM_PROVIDER", "mock");
    return prompt;
  }

  // A deployment hosting one use case of the account, and another use case.
  async function hosting() {
    const projects = await db
      .select()
      .from(schema.useCases)
      .where(eq(schema.useCases.accountId, accountId));
    const hosted = projects.find((item) => item.deploymentId)!;
    const [other] = await db
      .insert(schema.useCases)
      .values({
        ...hosted,
        id: randomUUID(),
        title: `Elsewhere ${randomUUID()}`,
        deploymentId: null,
      })
      .returning();
    return { hosted, other };
  }

  const chunk = (content: string, values: object = {}) => ({
    workspaceId,
    accountId,
    source: "markdown",
    sourceId: randomUUID(),
    content,
    ...values,
  });

  const counts = async () => [
    (await db.select().from(schema.asks)).length,
    (await db.select().from(schema.activities)).length,
  ];

  it("cites deployment topology and blockers without indexing", async () => {
    const { citations } = await send(
      "Which deployments use PrivateLink, and what is blocked?",
    );
    const types = citations.map(
      (item: { source_type: string }) => item.source_type,
    );
    expect(citations[0]).toMatchObject({
      number: 1,
      url: expect.stringMatching(/^\//),
      excerpt: expect.any(String),
    });
    expect(types.length).toBeGreaterThan(0);

    let prompt = "";
    vi.stubEnv("LLM_PROVIDER", "ollama");
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      prompt = JSON.parse(String(init.body)).messages.at(-1).content;
      return Response.json({ message: { content: "Both [1][2]." } });
    });
    const cited = await send(
      "Which deployments use PrivateLink, and what is blocked?",
    );
    vi.unstubAllGlobals();
    vi.stubEnv("LLM_PROVIDER", "mock");
    expect(prompt).toContain("PrivateLink");
    expect(prompt).toContain("Open blocker:");
    expect(
      cited.citations.map((item: { number: number }) => item.number),
    ).toEqual([1, 2]);
  });

  it("limits sources to the scope", async () => {
    const [other] = await db
      .select()
      .from(schema.deployments)
      .innerJoin(
        schema.accounts,
        eq(schema.accounts.id, schema.deployments.accountId),
      )
      .then((rows) => rows.filter((row) => row.accounts.id !== accountId));
    let prompt = "";
    vi.stubEnv("LLM_PROVIDER", "ollama");
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      prompt = JSON.parse(String(init.body)).messages.at(-1).content;
      return Response.json({ message: { content: "Ok [1]" } });
    });
    await send("What is deployed?", { type: "account", id: accountId });
    vi.unstubAllGlobals();
    vi.stubEnv("LLM_PROVIDER", "mock");
    expect(prompt).toContain("Northstar");
    expect(prompt).not.toContain(other.deployments.name);
  });

  it("writes nothing until a draft is approved", async () => {
    const [useCase] = await db
      .select()
      .from(schema.useCases)
      .where(eq(schema.useCases.accountId, accountId));
    const before = await counts();
    const scope = { type: "useCase", id: useCase.id };
    const [ask] = (await send("Create an ask: Rotate the Okta secret", scope))
      .drafts;
    const [followUp] = (
      await send("Remind me to follow up: Check the rollout", scope)
    ).drafts;
    const [note] = (await send("Log a note: Kickoff went well", scope)).drafts;
    expect(ask).toMatchObject({
      type: "ask",
      accountName: "Northstar Health",
      useCaseTitle: useCase.title,
      body: { accountId, useCaseId: useCase.id, status: "Open" },
    });
    expect(followUp.body.kind).toBe("Follow-up");
    expect(note.body.kind).toBe("Note");
    expect(await counts()).toEqual(before);

    // Approval is the record's ordinary create request.
    expect((await postAsk(await request("/api/asks", ask.body))).status).toBe(
      201,
    );
    for (const draft of [followUp, note])
      expect(
        (await postActivity(await request("/api/activities", draft.body)))
          .status,
      ).toBe(201);
    expect(await counts()).toEqual([before[0] + 1, before[1] + 2]);
  });

  it("normalizes model arguments and finds the account", async () => {
    const workspace = { label: "Whole workspace" };
    const [ask] = await toDrafts(
      [
        {
          name: "propose_ask",
          input: { title: "SSO", kind: "blocker", priority: "urgent" },
        },
      ],
      workspace,
      "Add a blocker for northstar health: SSO",
    );
    expect(ask.body).toMatchObject({
      accountId,
      kind: "Blocker",
      priority: "P2",
    });

    const drafts = await toDrafts(
      [
        {
          name: "propose_follow_up",
          input: { summary: "Call", due_date: "Friday" },
        },
        { name: "delete_everything", input: {} },
        { name: "propose_ask", input: null },
      ],
      workspace,
      "remind me",
    );
    expect(drafts).toHaveLength(1);
    expect(drafts[0].body).toMatchObject({ accountId: null, dueAt: null });
    expect(drafts[0].accountOptions!.length).toBeGreaterThan(1);
  });

  it("offers tools only when a record is asked for", () => {
    for (const message of [
      "Create a P1 ask to rotate the certificate",
      "Please log that the kickoff went well",
      "Remind me to follow up with Priya",
      "After that call, can you add a follow-up?",
      "Open a blocker for the VPC quota",
      "Open a P1 blocker for the VPC quota",
      "What did they decide? Create an ask for it.",
      "When you get a chance, create an ask",
    ])
      expect(wantsDraft(message), message).toBe(true);
    for (const message of [
      "What are the open blockers?",
      "Open blockers for Northstar?",
      "Did anyone create an ask?",
      "Who should I ask to open a blocker?",
      "When did they open a ticket or log a note?",
      "Which deployments use AWS PrivateLink?",
      "Did anyone add SSO to the scope?",
      "Draft my Friday product sync update for all auth-related asks",
    ])
      expect(wantsDraft(message), message).toBe(false);
  });

  it("finds the account from a named use case", async () => {
    const [useCase] = await db
      .select()
      .from(schema.useCases)
      .where(eq(schema.useCases.accountId, accountId));
    const [draft] = await toDrafts(
      [
        {
          name: "propose_ask",
          input: { title: "SSO", use_case: useCase.title },
        },
      ],
      { label: "Whole workspace" },
      "Create an ask for SSO",
    );
    expect(draft.body).toMatchObject({ accountId, useCaseId: useCase.id });
    expect(draft.accountOptions).toBeUndefined();
  });

  it("leaves out documents of use cases hosted elsewhere", async () => {
    const { hosted, other } = await hosting();
    await db
      .insert(schema.contextChunks)
      .values([
        chunk("zebrafish hosted runbook", { useCaseId: hosted.id }),
        chunk("zebrafish account handbook"),
        chunk("zebrafish foreign runbook", { useCaseId: other.id }),
      ]);
    const prompt = await promptFor("zebrafish", {
      type: "deployment",
      id: hosted.deploymentId,
    });
    expect(prompt).toContain("zebrafish hosted runbook");
    expect(prompt).toContain("zebrafish account handbook");
    expect(prompt).not.toContain("zebrafish foreign runbook");
  });

  it("applies the page scope before limiting records", async () => {
    const { hosted, other } = await hosting();
    const [{ id: authorId }] = await db.select().from(schema.users);
    const activity = (useCaseId: string, summary: string, year: number) => ({
      workspaceId,
      accountId,
      useCaseId,
      authorId,
      kind: "Note" as const,
      summary,
      occurredAt: new Date(`${year}-01-01`),
    });
    await db
      .insert(schema.activities)
      .values([
        activity(hosted.id, "narwhal on this page", 2000),
        ...Array.from({ length: 40 }, () =>
          activity(other.id, "newer elsewhere", 2030),
        ),
      ]);
    for (const scope of [
      { type: "useCase", id: hosted.id },
      { type: "deployment", id: hosted.deploymentId },
    ])
      expect(await promptFor("narwhal", scope)).toContain(
        "narwhal on this page",
      );
    await db
      .delete(schema.activities)
      .where(eq(schema.activities.useCaseId, other.id));
  });

  it("does not let indexed deployments crowd out documents", async () => {
    await db
      .insert(schema.contextChunks)
      .values([
        ...Array.from({ length: 8 }, () =>
          chunk("quokka quokka quokka topology", { source: "deployment" }),
        ),
        chunk("quokka thread", { source: "slack" }),
      ]);
    expect(await promptFor("quokka")).toContain("quokka thread");
  });

  it("says whether a follow-up is still open", async () => {
    const [{ id: authorId }] = await db.select().from(schema.users);
    const followUp = (summary: string, completedAt: Date | null) => ({
      workspaceId,
      accountId,
      authorId,
      kind: "Follow-up" as const,
      summary,
      occurredAt: new Date(),
      completedAt,
    });
    await db
      .insert(schema.activities)
      .values([
        followUp("pangolin pending", null),
        followUp("pangolin finished", new Date("2026-01-02")),
      ]);
    const prompt = await promptFor("pangolin follow-ups", {
      type: "account",
      id: accountId,
    });
    expect(prompt).toMatch(/pangolin pending[^<]*Status: Open/);
    expect(prompt).toMatch(
      /pangolin finished[^<]*Status: Completed 2026-01-02/,
    );
  });

  it("validates requests and scopes", async () => {
    const body = { messages: [{ role: "user", content: "Hi" }] };
    expect(
      (await postAgentMessage(await request("/api/agent", body, false))).status,
    ).toBe(401);
    for (const invalid of [
      {},
      { messages: [{ role: "system", content: "x" }] },
      { messages: [{ role: "assistant", content: "x" }] },
      { ...body, scope: { type: "account", id: randomUUID() } },
      { ...body, scope: { type: "user", id: accountId } },
    ])
      expect([400, 404]).toContain(
        (await postAgentMessage(await request("/api/agent", invalid))).status,
      );
    const scope = await getAgentScope(
      await request(`/api/agent?type=account&id=${accountId}`),
    );
    expect(await scope.json()).toEqual({ label: "Northstar Health" });
  });
});
