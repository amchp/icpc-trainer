import type { ContestTimeline } from "@icpc-trainer/api";
import { expect, it, vi } from "vitest";
import { cachedTimeline } from "../../judges/timelineCache.js";

it("shares identical reads, refreshes changed or expired runs and never caches an outage", async () => {
  const ready: ContestTimeline = { state: "ready", duration: 18000, runs: [] };
  const load = vi.fn(async (): Promise<ContestTimeline> => ready);
  const read = cachedTimeline(load);
  const input = { appUserId: 1, contestId: "789", profiles: ["solo"], submissions: [], friendSubmissions: [] };
  await Promise.all([read(input), read({ ...input })]);
  await read(input);
  expect(load).toHaveBeenCalledTimes(1);
  await read({ ...input, appUserId: 2 });
  await read({ ...input, friendSubmissions: [
    { handle: "friend", id: "1", problemId: "789A", submittedAt: new Date(), verdict: "AC" }
  ] });
  expect(load).toHaveBeenCalledTimes(3);
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 16 * 60000);
  try {
    load.mockResolvedValueOnce({ state: "unavailable" });
    expect(await read(input)).toEqual({ state: "unavailable" });
    expect(await read(input)).toBe(ready);
    expect(load).toHaveBeenCalledTimes(5);
  } finally { clock.mockRestore(); }
});
