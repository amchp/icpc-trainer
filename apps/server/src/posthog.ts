import { createAnalytics } from "@icpc-trainer/api";
import type { DatabaseService } from "@icpc-trainer/db";
import { PostHog } from "posthog-node";

export function startAnalytics(database: DatabaseService, env = process.env) {
  const token = env.POSTHOG_API_KEY?.trim();
  if (!token || (env.RAILWAY_ENVIRONMENT_NAME ?? env.NODE_ENV) !== "production") return;
  const client = new PostHog(token, {
    host: env.POSTHOG_HOST?.trim() || "https://us.i.posthog.com",
    enableExceptionAutocapture: false,
    disableGeoip: true,
    fetchRetryCount: 0,
    requestTimeout: 2000
  });
  const tracker = createAnalytics(database, payload =>
    client.captureImmediate({ ...payload, disableGeoip: true, sendFeatureFlags: false }));
  return {
    capture: tracker.capture,
    async close() {
      await Promise.race([
        tracker.close().then(() => client.shutdown()).catch(() => undefined),
        new Promise<void>(resolve => setTimeout(resolve, 2500).unref())
      ]);
    }
  };
}
