import type { ApiContext, ContestTimeline } from "@icpc-trainer/api";
import { createHash } from "node:crypto";

type Loader = NonNullable<ApiContext["judges"]["contestTimeline"]>;

// Called only after the Profile access check. Each server and judge owns a
// separate cache. The full input includes the viewer, verdicts, clocks,
// participating Friends and QOJ tasks, so a changed sync misses immediately.
export function cachedTimeline(load: Loader): Loader {
  const ready = new Map<string, { expires: number; result: ContestTimeline; bytes: number }>();
  const pending = new Map<string, Promise<ContestTimeline>>();
  const budget = 8 * 1024 * 1024;
  let size = 0;
  return input => {
    const key = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    const hit = ready.get(key);
    if (hit && hit.expires > Date.now()) return Promise.resolve(hit.result);
    const running = pending.get(key);
    if (running) return running;

    const request = load(input).then(result => {
      if (result.state !== "ready") return result;
      const bytes = Buffer.byteLength(JSON.stringify(result));
      if (bytes > budget) return result;
      const now = Date.now();
      for (const [id, item] of ready) {
        if (item.expires > now && ready.size < 100 && size + bytes <= budget) break;
        ready.delete(id);
        size -= item.bytes;
      }
      ready.set(key, { result, bytes, expires: now + 15 * 60_000 });
      size += bytes;
      return result;
    }).finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  };
}
