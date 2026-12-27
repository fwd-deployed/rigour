import { clusterAsks } from "./store";

export function schedulePatternClustering(minutes: number) {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await clusterAsks();
    } catch (cause) {
      console.error(
        "Pattern clustering failed.",
        cause instanceof Error ? cause.message : "",
      );
    } finally {
      running = false;
    }
  };
  // Node runs delays above this limit every millisecond instead.
  const delay = Math.min(minutes * 60_000, 2 ** 31 - 1);
  return setInterval(run, delay).unref();
}
