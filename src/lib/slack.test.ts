import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureKind, captureTitle } from "./slack-capture";
import { verifySlackSignature } from "./slack-events";
import { postSlackConnection, postSlackEvent } from "./slack-handlers";
import { splitChunks } from "./slack-ingest";

const secret = "signing-secret";

function sign(body: string, timestamp = String(Math.floor(Date.now() / 1000))) {
  return {
    timestamp,
    signature: `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex")}`,
  };
}

function event(body: string, signature = sign(body)) {
  return new NextRequest("http://localhost/api/slack/events", {
    method: "POST",
    body,
    headers: {
      "x-slack-request-timestamp": signature.timestamp,
      "x-slack-signature": signature.signature,
    },
  });
}

afterEach(() => vi.unstubAllEnvs());

describe("Slack request verification", () => {
  it("accepts only fresh, correctly signed bodies", () => {
    const { timestamp, signature } = sign("body");
    expect(verifySlackSignature("body", timestamp, signature, secret)).toBe(
      true,
    );
    for (const args of [
      ["tampered", timestamp, signature, secret],
      ["body", timestamp, signature, "other"],
      ["body", timestamp, "v0=short", secret],
      ["body", null, signature, secret],
      ["body", timestamp, null, secret],
    ] as [string, string | null, string | null, string][])
      expect(verifySlackSignature(...args)).toBe(false);
    expect(
      verifySlackSignature(
        "body",
        timestamp,
        signature,
        secret,
        Date.now() + 6 * 60 * 1000,
      ),
    ).toBe(false);
  });

  it("answers the URL challenge and defers events", async () => {
    const defer = vi.fn();
    expect((await postSlackEvent(event("{}"), defer)).status).toBe(503);
    vi.stubEnv("SLACK_SIGNING_SECRET", secret);
    const challenge = JSON.stringify({
      type: "url_verification",
      challenge: "abc",
    });
    expect(
      await (await postSlackEvent(event(challenge), defer)).json(),
    ).toEqual({ challenge: "abc" });
    const bad = { ...sign("{}"), signature: "v0=bad" };
    expect((await postSlackEvent(event("{}", bad), defer)).status).toBe(401);
    expect((await postSlackEvent(event("nope"), defer)).status).toBe(400);
    const huge = "x".repeat(1024 * 1024 + 1);
    expect((await postSlackEvent(event(huge), defer)).status).toBe(413);
    expect(defer).not.toHaveBeenCalled();
    const callback = JSON.stringify({ type: "event_callback" });
    expect((await postSlackEvent(event(callback), defer)).status).toBe(200);
    expect(defer).toHaveBeenCalledOnce();
  });

  it("requires a signed-in user for setup", async () => {
    const response = await postSlackConnection(
      new NextRequest("http://localhost/api/slack/connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: "xoxb-1234567890" }),
      }),
    );
    expect(response.status).toBe(401);
  });
});

describe("Slack capture rules", () => {
  it("matches the default and configured emoji, ignoring skin tones", () => {
    expect(captureKind("rigour")).toBe("ask");
    expect(captureKind("rigour::skin-tone-2")).toBe("ask");
    expect(captureKind("rigour_followup")).toBe("followup");
    expect(captureKind("eyes")).toBeUndefined();
    vi.stubEnv("SLACK_ASK_EMOJI", ":ticket:");
    vi.stubEnv("SLACK_FOLLOWUP_EMOJI", "alarm_clock");
    expect(captureKind("ticket")).toBe("ask");
    expect(captureKind("alarm_clock")).toBe("followup");
    expect(captureKind("rigour")).toBeUndefined();
  });

  it("titles from the first line and splits long threads", () => {
    expect(captureTitle("\nFirst\nSecond")).toBe("First");
    expect(captureTitle("")).toBe("Slack message");
    expect(captureTitle("x".repeat(200))).toHaveLength(120);
    expect(splitChunks(["aaaa", "bbbb", "cccccccccccc"], 9)).toEqual([
      "aaaa\nbbbb",
      "ccccccccc",
      "ccc",
    ]);
    expect(splitChunks([])).toEqual([]);
  });
});
