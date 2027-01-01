import { fetchClistSolves } from "./leetcodeCatalog.js";
import { AppUserIdTag, appRouter, refreshUpsolvingComparisons, type ApiContext, type AppUser, type CredentialStatusEvent } from "@icpc-trainer/api";
import { DatabaseServiceTag } from "@icpc-trainer/db";
import { createHTTPHandler, type CreateHTTPHandlerOptions } from "@trpc/server/adapters/standalone";
import { applyWSSHandler } from "@trpc/server/adapters/ws";
import compression from "compression";
import { Effect, Scope } from "effect";
import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";
import type { JudgeProvider } from "@icpc-trainer/shared";

import { cachedTimeline } from "../judges/timelineCache.js";
import { analyzeStandings } from "../judges/contestTimeline.js";
import { getRegularStandings, getCodeforcesStandings, makeCodeforcesJudge } from "../judges/codeforces.js";
import type { Judge } from "../judges/judges.js";
import { makeQojJudge, makeQojPlaygroundClient } from "../judges/qoj.js";
import { createJudgeSyncService } from "../judges/sync/sync.js";
import { CLASS_ADMIN_CLERK_USER_IDS, type ServerConfig } from "./config.js";
import { appUserFromConnectionParams, appUserFromHttpRequest } from "./auth.js";
import { createFriendSubmissionSyncService } from "./friendSubmissionSync.js";
import { runContestFinderCatalogSyncJob } from "./contestFinderCatalogSync.js";
import { createAsyncEventHub } from "./asyncEventHub.js";
import { createJudgeCredentialValidation } from "./judgeCredentialValidation.js";
import { createReviewEndpoint, isReviewPath } from "./reviewMcp.js";
import { startAnalytics } from "./posthog.js";
import type { Analytics } from "@icpc-trainer/api";

type JudgeRegistry = Record<JudgeProvider, Judge>;
const CATALOG_SYNC_TASK_PATHS = new Set(["/internal/tasks/catalog-sync", "/internal/tasks/catalog-sync/"]);

export interface StartedServer {
  readonly server: Server;
  readonly url: string;
}

export interface StartServerOptions {
  readonly analytics?: Analytics;
  readonly judgeRegistry?: JudgeRegistry;
}

const json = (body: unknown): string => JSON.stringify(body);

const writeCorsHeaders = (response: ServerResponse): void => {
  response.setHeader("access-control-allow-origin", "*");
  response.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
  response.setHeader("access-control-allow-headers", "authorization,content-type,trpc-accept");
  response.setHeader("access-control-max-age", "600");
};

const writeJson = (response: ServerResponse, statusCode: number, body: unknown): void => {
  response.writeHead(statusCode, { "content-type": "application/json" });
  response.end(json(body));
};

const bearerToken = (authorization: string | undefined): string | undefined => {
  const prefix = "Bearer ";
  return authorization?.startsWith(prefix) === true
    ? authorization.slice(prefix.length).trim()
    : undefined;
};

const tokenMatches = (expected: string | undefined, actual: string | undefined): boolean => {
  if (expected === undefined || actual === undefined) {
    return false;
  }

  const expectedBytes = Buffer.from(expected);
  const actualBytes = Buffer.from(actual);
  return expectedBytes.byteLength === actualBytes.byteLength && timingSafeEqual(expectedBytes, actualBytes);
};

export const startServer = (
  config: ServerConfig,
  options: StartServerOptions = {},
): Effect.Effect<StartedServer, Error, Scope.Scope | DatabaseServiceTag> =>
  Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    if (config.database.autoMigrate) {
      yield* database.migrate;
    } else {
      yield* database.healthCheck.pipe(
        Effect.mapError((cause) =>
          new Error(
            "Remote database is not migrated or is unavailable. " +
            "Run pnpm --filter @icpc-trainer/server db:migrate:prod.",
            { cause }
          )
        )
      );
    }
    const tracker = options.analytics ? undefined : startAnalytics(database);
    if (tracker) yield* Effect.addFinalizer(() => Effect.promise(tracker.close));
    const analytics = options.analytics ?? tracker?.capture;
    const credentialEvents = createAsyncEventHub<CredentialStatusEvent>();
    const judgeRegistry: JudgeRegistry = options.judgeRegistry ?? {
      codeforces: makeCodeforcesJudge(database),
      qoj: makeQojJudge(database, { credentialEvents })
    };
    const qojClient = makeQojPlaygroundClient({ credentialEvents });
    // Bound optional sync work independently of a user opening a full contest review.
    const timelines = (timeoutMs: number): Required<Pick<ApiContext["judges"], "qojTimeline" | "contestTimeline">> => ({
      qojTimeline: input => Effect.runPromise(qojClient.timeline(input).pipe(
        Effect.provideService(DatabaseServiceTag, database),
        Effect.provideService(AppUserIdTag, input.appUserId),
        Effect.timeout(timeoutMs),
        Effect.catchAll(() => Effect.succeed({ state: "totals" } as const))
      )),
      contestTimeline: ({ appUserId, contestId, profiles, submissions, friendSubmissions }) => Effect.runPromise(
        (friendSubmissions ? getRegularStandings(contestId) : getCodeforcesStandings(contestId)).pipe(
          Effect.provideService(DatabaseServiceTag, database),
          Effect.provideService(AppUserIdTag, appUserId),
          Effect.timeout(timeoutMs),
          Effect.map(standings => analyzeStandings(standings, profiles, { submissions, friendSubmissions })),
          Effect.catchAll(() => Effect.succeed({ state: "unavailable" } as const))
        )
      )
    });
    const interactive = timelines(30_000);
    const judges: ApiContext["judges"] = {
      qojTimeline: cachedTimeline(interactive.qojTimeline),
      contestTimeline: cachedTimeline(interactive.contestTimeline),
      ...createJudgeCredentialValidation(database),
      ...createJudgeSyncService(judgeRegistry, database, options.judgeRegistry ? undefined :
        ({ appUserId, provider }) => refreshUpsolvingComparisons({ database, judges: timelines(6_000) }, appUserId, provider), analytics),
      ...createFriendSubmissionSyncService(database, judgeRegistry)
    };

    const review = createReviewEndpoint(config, database, analytics);
    const apiContextForAppUser = (appUser: AppUser | undefined) => ({
      database,
      fetchClistSolves,
      judges,
      credentialEvents,
      analytics,
      appUser,
      reviewUrl: review ? config.mcpUrl : undefined,
      canManageClass: appUser !== undefined && CLASS_ADMIN_CLERK_USER_IDS.has(appUser.clerkUserId)
    });

    const trpcHandler = createHTTPHandler({
      router: appRouter,
      basePath: "/trpc/",
      middleware: compression({
        level: 1,
        filter: (req, res) => req.method === "GET" && res.statusCode === 200 &&
          compression.filter(req, res)
      }) as CreateHTTPHandlerOptions<typeof appRouter>["middleware"],
      createContext: async ({ req }) =>
        apiContextForAppUser(await appUserFromHttpRequest({ config: config.clerk, database }, req))
    });

    const server = createServer((request, response) => {
      const pathname = URL.parse(request.url ?? "/", "http://localhost")?.pathname;
      if (isReviewPath(pathname)) {
        if (!review) response.writeHead(404).end();
        else void review(request, response).catch(() => {
          if (!response.headersSent) response.writeHead(500);
          response.end();
        });
        return;
      }
      writeCorsHeaders(response);

      if (request.method === "OPTIONS") {
        response.writeHead(204);
        response.end();
        return;
      }

      if (pathname === "/health") {
        Effect.runPromise(database.healthCheck)
          .then((databaseStatus) => {
            writeJson(response, 200, {
              ok: true,
              service: "icpc-trainer",
              database: databaseStatus,
              timestamp: new Date().toISOString()
            });
          })
          .catch((error: unknown) => {
            writeJson(response, 500, { ok: false, error: String(error) });
          });
        return;
      }

      if (pathname !== undefined && CATALOG_SYNC_TASK_PATHS.has(pathname)) {
        if (request.method !== "POST") {
          response.setHeader("allow", "POST");
          writeJson(response, 405, { ok: false, error: "Method not allowed." });
          return;
        }

        if (config.taskToken === undefined) {
          writeJson(response, 503, { ok: false, error: "TASK_TOKEN is not configured." });
          return;
        }

        if (!tokenMatches(config.taskToken, bearerToken(request.headers.authorization))) {
          writeJson(response, 401, { ok: false, error: "Unauthorized." });
          return;
        }

        Effect.runPromise(Effect.promise(() => runContestFinderCatalogSyncJob(database, judgeRegistry, config.clist)))
          .then((result) => {
            writeJson(response, result.ok ? 200 : 500, result);
          })
          .catch((error: unknown) => {
            writeJson(response, 500, { ok: false, error: String(error) });
          });
        return;
      }

      trpcHandler(request, response);
    });
    const wss = new WebSocketServer({ server, path: "/trpc" });
    const wsHandler = applyWSSHandler({
      wss,
      router: appRouter,
      createContext: async ({ info }) => apiContextForAppUser(await appUserFromConnectionParams(
        { config: config.clerk, database },
        info.connectionParams
      ))
    });

    yield* Effect.async<void, Error>((resume) => {
      server.once("error", (error) => resume(Effect.fail(error)));
      server.listen(config.port, config.host, () => resume(Effect.void));
    });

    yield* Effect.addFinalizer(() =>
      Effect.async<void>((resume) => {
        wsHandler.broadcastReconnectNotification();
        wss.close();
        for (const socket of wss.clients) socket.close(1001);
        server.close(() => resume(Effect.void));
      }),
    );

    const address = server.address() as AddressInfo | string | null;
    const serverPort = typeof address === "object" && address !== null ? address.port : config.port;
    return {
      server,
      url: `http://${config.host}:${serverPort}`
    };
  });
