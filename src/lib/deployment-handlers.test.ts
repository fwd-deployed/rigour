import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET as detail, PATCH } from "@/app/api/deployments/[id]/route";
import { GET, POST } from "@/app/api/deployments/route";
import * as store from "./deployment-store";
import { parseDeploymentFields } from "./deployment-validation";
import { deploymentFormFields, formatGoLive } from "./deployments";
import { resolveSession } from "./session";

vi.mock("./deployment-store");
vi.mock("./session");

const accountId = "7269676f-7572-4000-8000-000000000101";
const fdeOwnerId = "7269676f-7572-4000-8000-000000000001";
const id = "7269676f-7572-4000-8000-000000000201";
const context = { params: Promise.resolve({ id }) };
const fields = {
  accountId,
  fdeOwnerId,
  title: "Clinical intake",
  stage: "Scoping",
} as const;
const stamp = new Date("2026-12-01T00:00:00Z");
const deployment: store.DeploymentDetails = {
  ...fields,
  id,
  account: { id: accountId, name: "Northstar", health: "Green" },
  fdeOwner: { id: fdeOwnerId, name: "Maya" },
  createdAt: stamp,
  updatedAt: stamp,
  targetGoLiveDate: null,
  successCriteria: null,
  complianceNotes: null,
  promisedIntegrations: null,
  repoUrl: null,
  trackerUrl: null,
};

function request(method = "GET", suffix = "", body?: unknown) {
  return new NextRequest(`http://localhost/api/deployments${suffix}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(resolveSession).mockResolvedValue({
    id: fdeOwnerId,
    name: "Maya",
    email: "maya@rigour.example",
  });
});

describe("Deployment routes", () => {
  it("requires authentication for every method", async () => {
    vi.mocked(resolveSession).mockResolvedValue(null);
    const responses = await Promise.all([
      GET(request()),
      POST(request("POST", "", fields)),
      detail(request(), context),
      PATCH(request("PATCH", "", { stage: "Building" }), context),
      DELETE(request("DELETE"), context),
    ]);
    expect(responses.map((response) => response.status)).toEqual([
      401, 401, 401, 401, 401,
    ]);
    for (const query of [
      store.listDeployments,
      store.createDeployment,
      store.getDeployment,
      store.updateDeployment,
      store.deleteDeployment,
    ])
      expect(query).not.toHaveBeenCalled();
  });

  it("forwards stage, account, owner and search filters; rejects invalid filters", async () => {
    vi.mocked(store.listDeployments)
      .mockResolvedValueOnce([deployment])
      .mockResolvedValueOnce([]);
    const filtered = await GET(
      request(
        "GET",
        `?stage=Scoping&accountId=${accountId}&owner=${fdeOwnerId}&q=%20clinical%20`,
      ),
    );
    expect(await filtered.json()).toMatchObject({
      deployments: [
        { account: deployment.account, fdeOwner: deployment.fdeOwner },
      ],
    });
    expect(store.listDeployments).toHaveBeenCalledWith({
      stage: "Scoping",
      accountId,
      owner: fdeOwnerId,
      q: "clinical",
    });
    expect(await (await GET(request())).json()).toEqual({ deployments: [] });
    expect((await GET(request("GET", "?stage=unknown"))).status).toBe(400);
    expect((await GET(request("GET", "?accountId=bogus"))).status).toBe(400);
    expect(store.listDeployments).toHaveBeenCalledTimes(2);
  });

  it("creates and retrieves a deployment with account and FDE owner", async () => {
    vi.mocked(store.createDeployment).mockResolvedValue(deployment);
    const response = await POST(
      request("POST", "", { ...fields, title: " Clinical intake " }),
    );
    expect(response.status).toBe(201);
    expect(store.createDeployment).toHaveBeenCalledWith({
      ...fields,
      targetGoLiveDate: null,
      successCriteria: null,
      complianceNotes: null,
      promisedIntegrations: null,
      repoUrl: null,
      trackerUrl: null,
    });
    vi.mocked(store.getDeployment).mockResolvedValue(deployment);
    expect(await (await detail(request(), context)).json()).toMatchObject({
      deployment: {
        id,
        account: deployment.account,
        fdeOwner: deployment.fdeOwner,
      },
    });
  });

  it("updates only the supplied stage and returns the new timestamp", async () => {
    const updatedAt = new Date("2026-12-02T00:00:00Z");
    vi.mocked(store.updateDeployment).mockResolvedValue({
      ...deployment,
      stage: "Live",
      updatedAt,
    });
    const response = await PATCH(
      request("PATCH", "", { stage: "Live" }),
      context,
    );
    expect(response.status).toBe(200);
    expect(store.updateDeployment).toHaveBeenCalledWith(id, { stage: "Live" });
    expect(await response.json()).toMatchObject({
      deployment: { stage: "Live", updatedAt: updatedAt.toISOString() },
    });
    expect(
      (await PATCH(request("PATCH", "", { stage: "Done" }), context)).status,
    ).toBe(400);
    expect((await PATCH(request("PATCH", "", {}), context)).status).toBe(400);
    expect(store.updateDeployment).toHaveBeenCalledTimes(1);
  });

  it("deletes an existing deployment and distinguishes invalid IDs from missing rows", async () => {
    vi.mocked(store.deleteDeployment)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    expect((await DELETE(request("DELETE"), context)).status).toBe(204);
    expect(store.deleteDeployment).toHaveBeenCalledWith(id);
    expect((await DELETE(request("DELETE"), context)).status).toBe(404);
    expect((await detail(request(), context)).status).toBe(404);
    expect(
      (await PATCH(request("PATCH", "", { title: "Renamed" }), context)).status,
    ).toBe(404);
    expect(
      (await detail(request(), { params: Promise.resolve({ id: "invalid" }) }))
        .status,
    ).toBe(400);
    expect(store.getDeployment).toHaveBeenCalledTimes(1);
  });

  it("rejects missing fields, invalid kickoff payloads and inactive accounts", async () => {
    for (const body of [
      {},
      { ...fields, fdeOwnerId: "no" },
      { ...fields, title: "" },
      { ...fields, repoUrl: "javascript:alert(1)" },
    ]) {
      expect((await POST(request("POST", "", body))).status).toBe(400);
    }
    expect(store.createDeployment).not.toHaveBeenCalled();
    vi.mocked(store.createDeployment).mockRejectedValueOnce(
      new store.InvalidDeploymentAccount(),
    );
    expect((await POST(request("POST", "", fields))).status).toBe(400);
    vi.mocked(store.createDeployment).mockRejectedValueOnce(
      new Error("private database error"),
    );
    const unavailable = await POST(request("POST", "", fields));
    expect(unavailable.status).toBe(503);
    expect(await unavailable.text()).not.toContain("private database error");
  });
});

describe("Kickoff fields", () => {
  it("preserves indented Markdown and clears empty optional values", () => {
    const notes = "    indented code\n\n**Bold text**  \nNext line";
    expect(
      parseDeploymentFields({
        successCriteria: notes,
        complianceNotes: notes,
        promisedIntegrations: "  ",
        repoUrl: "",
        targetGoLiveDate: "",
      }),
    ).toEqual({
      successCriteria: notes,
      complianceNotes: notes,
      promisedIntegrations: null,
      repoUrl: null,
      targetGoLiveDate: null,
    });
  });

  it("rejects URL length expansion beyond the stored maximum", () => {
    const prefix = "https://example.com/";
    const url = prefix + "x".repeat(2048 - prefix.length - 6) + "é";
    const serialized = new URL(url).href;
    expect(serialized).toHaveLength(2048);
    expect(parseDeploymentFields({ trackerUrl: url })).toEqual({
      trackerUrl: serialized,
    });
    expect(() => parseDeploymentFields({ trackerUrl: url + "x" })).toThrow(
      "after normalization",
    );
  });

  it("validates calendar dates and displays them without timezone shifts", () => {
    expect(parseDeploymentFields({ targetGoLiveDate: "2028-02-29" })).toEqual({
      targetGoLiveDate: "2028-02-29",
    });
    expect(() =>
      parseDeploymentFields({ targetGoLiveDate: "2027-02-29" }),
    ).toThrow("valid target go-live date");
    expect(formatGoLive("2028-02-29")).toBe("Feb 29, 2028");
    expect(formatGoLive(null)).toBe("Not set");
  });

  it("omits unchanged form fields when editing but keeps the create payload", () => {
    const form = new FormData();
    form.set("title", fields.title);
    form.set("stage", fields.stage);
    form.set("repoUrl", "");
    form.set("complianceNotes", "    Code\nnext line");
    const initial = { ...deployment, complianceNotes: "    Code\r\nnext line" };
    expect(deploymentFormFields(form, initial)).toEqual({});
    form.set("stage", "Handover");
    expect(deploymentFormFields(form, initial)).toEqual({ stage: "Handover" });
    expect(deploymentFormFields(form)).toMatchObject({
      title: fields.title,
      stage: "Handover",
    });
  });
});
