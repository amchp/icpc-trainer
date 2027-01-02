import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { relative } from "node:path";
import { parseArgs } from "node:util";
import { DatabaseLive, DatabaseServiceTag } from "@icpc-trainer/db";
import { Cause, Effect, Fiber } from "effect";
import { loadServerConfig } from "../dist/src/config.js";
import { startServer } from "../dist/src/server.js";
import { createPreviewServer } from "../../web/scripts/preview-server.mjs";
import { prepareDatabase } from "./preview-database.mjs";

process.umask(0o077);
const root = process.cwd();
const { values } = parseArgs({ options: { fresh: { type: "boolean" } } });
const file = prepareDatabase(root, values);
const url = `file:${relative(root, file)}`;
const config = loadServerConfig({
  ...process.env,
  ICPC_TRAINER_DATABASE_URL: url,
  ICPC_TRAINER_DATABASE_AUTH_TOKEN: "",
  ICPC_TRAINER_HOST: "127.0.0.1",
  ICPC_TRAINER_PORT: "",
  PORT: ""
});

if (!config.clerk.publishableKey || !(config.clerk.secretKey || config.clerk.jwtKey)) {
  throw new Error("Configure development Clerk keys in .env.local before starting a preview.");
}

async function checkHealth(origin) {
  const response = await fetch(new URL("/health", origin), { signal: AbortSignal.timeout(5000) });
  const status = await response.json();
  assert.ok(response.ok && status.ok && status.service === "icpc-trainer" && status.database === "ok",
    `Database health check failed at ${origin}`);
}

const preview = Effect.gen(function* () {
  const database = yield* DatabaseServiceTag;
  const [main] = yield* Effect.promise(() => database.db.all("PRAGMA database_list"));
  assert.equal(realpathSync(main.file), file, "API opened the wrong database");

  // Bind first, then pass the actual listening address to Vite. No port probing race.
  const api = yield* startServer({ ...config, port: 0 });
  const web = yield* Effect.acquireRelease(
    Effect.promise(() => createPreviewServer(api.url)),
    server => Effect.promise(() => server.close())
  );
  yield* Effect.promise(async () => {
    await web.listen();
    const origin = `http://127.0.0.1:${web.httpServer.address().port}`;
    assert.equal(web.config.env.VITE_API_BASE_URL, api.url);
    await checkHealth(api.url);
    await checkHealth(origin);
    const page = await fetch(origin, { signal: AbortSignal.timeout(5000) });
    assert.ok(page.ok && (await page.text()).includes('id="root"'), "Web app did not load");
    console.log(`\nPreview: ${origin}/\nAPI: ${api.url}\nDatabase: ${relative(root, file)}\nPress Ctrl+C to stop both servers.`);
  });
  yield* Effect.never;
}).pipe(Effect.provide(DatabaseLive({ url })), Effect.scoped);

const fiber = Effect.runFork(preview);
const stop = () => Effect.runFork(Fiber.interrupt(fiber));
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
const exit = await Effect.runPromise(Fiber.await(fiber));
if (exit._tag === "Failure" && !Cause.isInterruptedOnly(exit.cause)) throw Cause.squash(exit.cause);
