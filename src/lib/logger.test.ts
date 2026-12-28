import { afterEach, expect, it, vi } from "vitest";
import { createLogger, logger } from "./logger";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("emits one structured line with inherited and per-call context", () => {
  vi.stubEnv("LOG_LEVEL", "debug");
  const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
  createLogger({ component: "worker" })
    .child({ lane: "general" })
    .debug("one\ntwo", { lane: "pre_call", level: "info", count: 1 });
  expect(debug).toHaveBeenCalledOnce();
  const line = debug.mock.calls[0][0];
  expect(line).not.toContain("\n");
  expect(JSON.parse(line)).toEqual({
    component: "worker",
    lane: "pre_call",
    count: 1,
    timestamp: expect.any(String),
    level: "debug",
    msg: "one\ntwo",
  });
});

it("filters all levels below the configured threshold", () => {
  vi.stubEnv("LOG_LEVEL", "warn");
  const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  logger.debug("debug");
  logger.info("info");
  logger.warn("warn");
  logger.error("error");
  expect(debug).not.toHaveBeenCalled();
  expect(info).not.toHaveBeenCalled();
  expect(warn).toHaveBeenCalledOnce();
  expect(error).toHaveBeenCalledOnce();
});

it.each([undefined, "", "unknown"])("defaults to info with %s", (level) => {
  vi.stubEnv("LOG_LEVEL", level);
  const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  logger.debug("filtered");
  logger.info("visible");
  expect(debug).not.toHaveBeenCalled();
  expect(info).toHaveBeenCalledOnce();
});
