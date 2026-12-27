import { syncCalendar } from "../calendar/store";
import { sendDuePreCallBriefs, sendMondayTriage } from "./deliver";

const calendarSyncTicks = 5;

export function scheduleBriefs() {
  let running = false;
  let tick = 0;
  const attempt = async (label: string, task: () => Promise<unknown>) => {
    try {
      await task();
    } catch (cause) {
      console.error(
        `${label} failed.`,
        cause instanceof Error ? cause.message : "",
      );
    }
  };
  const run = async () => {
    if (running) return;
    running = true;
    // The mock feed moves with the clock, so only a live calendar is re-read.
    if (
      process.env.CALENDAR_SYNC_MODE === "live" &&
      tick++ % calendarSyncTicks === 0
    )
      await attempt("Calendar sync", syncCalendar);
    await attempt("Pre-call briefs", sendDuePreCallBriefs);
    await attempt("Monday triage", sendMondayTriage);
    running = false;
  };
  return setInterval(run, 60_000).unref();
}
