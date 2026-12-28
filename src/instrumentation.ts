export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { loadExtensions } = await import("./lib/extensions/load");
    await loadExtensions();
  }
}
