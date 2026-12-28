export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { loadExtensions } = await import("./lib/extensions/load");
    await loadExtensions();
    const minutes = Number(process.env.CONTEXT_INDEX_INTERVAL_MINUTES);
    if (minutes > 0) {
      const { scheduleContextIndexing } =
        await import("./lib/context-index/schedule");
      scheduleContextIndexing(minutes);
    }
    if (process.env.BRIEF_SCHEDULE_ENABLED === "true") {
      const { scheduleBriefs } = await import("./lib/briefs/schedule");
      scheduleBriefs();
    }
    const clustering = Number(process.env.PATTERN_CLUSTER_INTERVAL_MINUTES);
    if (clustering > 0) {
      const { schedulePatternClustering } =
        await import("./lib/patterns/schedule");
      schedulePatternClustering(clustering);
    }
  }
}
