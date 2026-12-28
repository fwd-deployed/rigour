export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { assertProductionEnv } = await import("./lib/env-check");
    const { logger } = await import("./lib/logger");
    try {
      assertProductionEnv();
    } catch {
      await new Promise<void>((resolve) =>
        process.stderr.write("", () => resolve()),
      );
      process.exit(1);
    }
    const { loadExtensions } = await import("./lib/extensions/load");
    await loadExtensions();
    if (process.env.NEXT_PHASE !== "phase-production-build")
      logger.info("Web instrumentation initialized.", { component: "web" });
  }
}
