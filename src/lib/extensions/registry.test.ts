import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { register } from "../../instrumentation";
import { importTarget, loadExtensions } from "./load";
import {
  getExtensions,
  registerExtensions,
  resetExtensions,
  type AuditSink,
} from "./registry";

afterEach(() => {
  resetExtensions();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function withModule(source: string, run: (path: string) => unknown) {
  const directory = await mkdtemp(join(tmpdir(), "rigour-extensions-"));
  try {
    const path = join(directory, "plugin.mjs");
    await writeFile(path, source);
    await run(path);
  } finally {
    await rm(directory, { recursive: true });
  }
}

const plugin = `export function registerCloudExtensions(register) {
  register({ settingsNav: { items: async () => [{ label: "Billing", href: "/settings/billing" }] } });
}`;

describe("open-source defaults", () => {
  it("allows everything and requires no SSO or verification", async () => {
    const { entitlements, auth, ai } = getExtensions();
    expect(await entitlements.isFeatureEnabled("w", "sso")).toBe(true);
    expect(await entitlements.checkSeatLimit("w")).toEqual({ allowed: true });
    expect(await entitlements.checkIntegrationLimit("w")).toEqual({
      allowed: true,
    });
    expect(await auth.ssoFor("a@example.com")).toBeNull();
    expect(auth.requiresEmailVerification()).toBe(false);
    expect(await ai.authorize("w", "llm")).toEqual({ allowed: true });
    const config = {} as Parameters<typeof ai.resolveConfig>[1];
    expect(await ai.resolveConfig("w", config)).toBe(config);
  });

  it("reads OAuth app credentials from the environment", async () => {
    vi.stubEnv("SLACK_CLIENT_ID", "id");
    vi.stubEnv("SLACK_CLIENT_SECRET", "secret");
    vi.stubEnv("SLACK_SIGNING_SECRET", "");
    vi.stubEnv("GITHUB_WEBHOOK_SECRET", "hook");
    vi.stubEnv("LINEAR_WEBHOOK_SECRET", "");
    const { oauth } = getExtensions();
    expect(await oauth.getConfig("slack")).toEqual({
      clientId: "id",
      clientSecret: "secret",
    });
    expect(await oauth.getConfig("github")).toEqual({ signingSecret: "hook" });
    expect(await oauth.getConfig("linear")).toBeNull();
    expect(await oauth.getConfig("google_calendar")).toBeNull();
  });

  it("writes audit events to stdout as JSON", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await getExtensions().audit.record({ action: "token.created" });
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({
      type: "audit",
      action: "token.created",
      at: expect.any(String),
    });
  });

  it("lists the default settings pages", async () => {
    expect(await getExtensions().settingsNav.items("w")).toEqual([
      { label: "Integrations", href: "/settings/integrations" },
      { label: "Team", href: "/settings/team" },
      { label: "Audit", href: "/settings/audit" },
    ]);
  });
});

describe("registration", () => {
  it("replaces only the registered extensions until reset", () => {
    const defaults = getExtensions();
    const audit: AuditSink = { record: async () => {} };
    registerExtensions({ audit });
    expect(getExtensions().audit).toBe(audit);
    expect(getExtensions().entitlements).toBe(defaults.entitlements);
    resetExtensions();
    expect(getExtensions().audit).toBe(defaults.audit);
  });

  it("is shared between separate copies of the module", async () => {
    const audit: AuditSink = { record: async () => {} };
    registerExtensions({ audit });
    vi.resetModules();
    const copy = await import("./registry");
    expect(copy.getExtensions().audit).toBe(audit);
  });
});

describe("loading a module", () => {
  it("does nothing when unset", async () => {
    const defaults = getExtensions();
    await loadExtensions("");
    expect(getExtensions()).toEqual(defaults);
  });

  it("converts Windows file paths to URLs", () => {
    expect(importTarget("C:\\app\\plugin.mjs", true)).toBe(
      "file:///C:/app/plugin.mjs",
    );
    expect(importTarget("d:/app/plugin.mjs", true)).toBe(
      "file:///d:/app/plugin.mjs",
    );
    expect(importTarget("\\\\server\\share\\plugin.mjs", true)).toBe(
      "file://server/share/plugin.mjs",
    );
    for (const path of [".\\plugin.mjs", "..\\plugin.mjs"])
      expect(importTarget(path, true)).toMatch(/^file:.*\/plugin\.mjs$/);
    expect(importTarget("@rigour/cloud", true)).toBe("@rigour/cloud");
    expect(importTarget("@rigour/cloud", false)).toBe("@rigour/cloud");
  });

  it("loads RIGOUR_EXTENSIONS_MODULE at server start", async () => {
    await withModule(plugin, async (path) => {
      vi.stubEnv("NEXT_RUNTIME", "nodejs");
      vi.stubEnv("RIGOUR_EXTENSIONS_MODULE", path);
      await register();
      expect(await getExtensions().settingsNav.items("w")).toEqual([
        { label: "Billing", href: "/settings/billing" },
      ]);
    });
  });

  it("fails when the module is missing or has no register function", async () => {
    await expect(loadExtensions("rigour-no-such-package")).rejects.toThrow();
    await withModule("export const other = 1;", async (path) => {
      await expect(loadExtensions(path)).rejects.toThrow(
        "does not export registerCloudExtensions()",
      );
    });
  });
});
