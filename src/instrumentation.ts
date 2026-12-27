export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const minutes = Number(process.env.CONTEXT_INDEX_INTERVAL_MINUTES);
    if (minutes > 0) {
      const { scheduleContextIndexing } =
        await import("./lib/context-index/schedule");
      scheduleContextIndexing(minutes);
    }
  }
}
