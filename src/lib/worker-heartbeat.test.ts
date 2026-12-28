import { expect, it, vi } from "vitest";
import { createWorkerHeartbeatTracker } from "./worker-heartbeat";

it("writes a heartbeat only after both lanes can poll and resumes after recovery", async () => {
  const record = vi.fn().mockResolvedValue(undefined);
  const heartbeat = createWorkerHeartbeatTracker(record);

  heartbeat.setLaneHealthy("general", true);
  await heartbeat.recordIfHealthy();
  expect(record).not.toHaveBeenCalled();

  heartbeat.setLaneHealthy("pre_call", true);
  await heartbeat.recordIfHealthy();
  expect(record).toHaveBeenCalledTimes(1);

  heartbeat.setLaneHealthy("general", false);
  await heartbeat.recordIfHealthy();
  expect(record).toHaveBeenCalledTimes(1);

  heartbeat.setLaneHealthy("general", true);
  await heartbeat.recordIfHealthy();
  expect(record).toHaveBeenCalledTimes(2);
});
