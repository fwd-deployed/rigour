import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { register } from "../instrumentation";
import { assertProductionEnv, assertSeedAllowed } from "./env-check";

vi.mock("./extensions/load", () => ({ loadExtensions: vi.fn() }));

const validEnv: NodeJS.ProcessEnv = {
  NODE_ENV: "production",
  SESSION_SECRET: "A6J_4rVjcVp90w9iGvxqL2j-RZaTLtOg",
  DATABASE_URL: "postgresql://localhost/rigour",
};

beforeEach(() => {
  vi.stubEnv("LOG_LEVEL", "info");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("production startup", () => {
  it.each([
    [{ RIGOUR_USE_MOCKS: "true" }, /RIGOUR_USE_MOCKS/],
    [{ SESSION_SECRET: "dev-secret" }, /SESSION_SECRET/],
    [
      { SESSION_SECRET: "change-me-to-a-long-value-before-startup" },
      /SESSION_SECRET/,
    ],
    [{ SESSION_SECRET: undefined }, /SESSION_SECRET/],
  ] as const)("refuses to boot with %o", async (overrides, error) => {
    const exit = vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("Stopped at startup");
    });
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NEXT_PHASE", undefined);
    for (const [key, value] of Object.entries({ ...validEnv, ...overrides }))
      vi.stubEnv(key, value);

    await expect(register()).rejects.toThrow("Stopped at startup");
    expect(exit).toHaveBeenCalledWith(1);
    expect(vi.mocked(console.error).mock.calls[0][0]).toMatch(error);
  });

  it("allows valid production, development and the production build", () => {
    expect(() => assertProductionEnv(validEnv)).not.toThrow();
    expect(() =>
      assertProductionEnv({ NODE_ENV: "development" }),
    ).not.toThrow();
    expect(() =>
      assertProductionEnv({
        NODE_ENV: "production",
        NEXT_PHASE: "phase-production-build",
      }),
    ).not.toThrow();
  });

  it("reports all violations without logging configured values", () => {
    expect(() =>
      assertProductionEnv({
        NODE_ENV: "production",
        INTEGRATION_ENCRYPTION_KEY: "private-value",
      }),
    ).toThrow(/SESSION_SECRET.*DATABASE_URL.*INTEGRATION_ENCRYPTION_KEY/);
    expect(console.error).toHaveBeenCalledOnce();
    expect(vi.mocked(console.error).mock.calls[0][0]).not.toContain(
      "private-value",
    );
  });
});

describe("db:seed safety", () => {
  it.each([
    { NODE_ENV: "production" },
    { RIGOUR_DEPLOYMENT_MODE: "hosted" },
  ] as const)("refuses demo seeding with %o", (env) => {
    expect(() => assertSeedAllowed(env)).toThrow(/db:seed is disabled/);
  });

  it("allows demo seeding in local development", () => {
    expect(() => assertSeedAllowed({ NODE_ENV: "development" })).not.toThrow();
  });
});
