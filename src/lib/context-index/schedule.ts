import { indexAllAccounts } from "./store";

export function scheduleContextIndexing(minutes: number) {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const { documents, errors } = await indexAllAccounts();
      console.info(
        `Context index: ${documents} documents, ${errors.length} errors.`,
      );
      for (const { source, message } of errors)
        console.error(`Context index: ${source}: ${message}`);
    } catch (cause) {
      console.error(
        "Context index failed.",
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
