import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import process from "node:process";
import { AppUserIdTag, appRouter, getStoredQojCredentials, type CredentialStatusEvent } from "@icpc-trainer/api";
import { type DatabaseService, DatabaseLive, DatabaseServiceTag, schema } from "@icpc-trainer/db";
import { SUBMISSION_STATUSES } from "@icpc-trainer/shared";
import { Effect } from "effect";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  makeQojJudge,
  makeQojCredentialValidator,
  makeQojPlaygroundClient
} from "../../judges/qoj.js";
import { createTestAppUser, provideTestAppUser } from "../testAppUser.js";

const fixturesDir = join(import.meta.dirname, "../fixtures/qoj");

const fixture = (name: string): string => readFileSync(join(fixturesDir, name), "utf8");
const qojCookieJar = "uoj_username=qoj-user; uojsessid=session";
const originalCredentialKey = process.env.ICPC_TRAINER_CREDENTIAL_KEY;

const routes = new Map<string, string>([
  ["/contests", fixture("contests-page.html")],
  ["/contest/1113", fixture("result-link.html")],
  ["/results/QOJ1113", fixture("result-standings.html")],
  ["/contest/cloudflare", fixture("blocked-cloudflare.html")],
  ["/contest/login", fixture("login-required.html")],
  ["/user/profile/empty", fixture("profile-empty.html")],
  ["/user/profile/juancs", fixture("profile-page.html")],
  ["/user/profile/qoj-user", fixture("profile-page.html")],
  ["/user/profile/cloudflare", fixture("blocked-cloudflare.html")],
  ["/user/profile/cloudflare-http", fixture("blocked-cloudflare.html")],
  ["/user/profile/forbidden", "<title>Access denied</title>"],
  ["/user/profile/redirect", ""],
  ["/user/profile/signed-out", '<ul class="nav nav-pills float-right"><li><a href="//qoj.ac/login">Login</a></li></ul>'],
  ["/user/profile/login-text", "<h2>Login</h2><p>Please log in to continue</p>"],
  ["/user/profile/unauthorized", "<title>Unauthorized</title>"],
  ["/user/profile/cloudflare-js", fixture("blocked-cloudflare-js.html")],
  ["/user/profile/private", fixture("login-required.html")]
]);

const minimalContestHtml = (
  contestId: string,
  problemCount: number,
  name = `Contest ${contestId}`
): string => `
  <!doctype html>
  <html>
    <head><title>${name} - QOJ</title></head>
    <body>
      <a href="/results/QOJ${contestId}">External Standings</a>
      <table>
        <tbody>
          ${Array.from({ length: problemCount }, (_, index) => {
            const letter = String.fromCodePoint("A".codePointAt(0)! + index);

            return `
              <tr>
                <td>${letter}</td>
                <td><a href="/contest/${contestId}/problem/${letter}">Problem ${letter}</a></td>
                <td>0</td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </body>
  </html>
`;

const statuses = new Map<string, number>([
  ["/user/profile/forbidden", 403],
  ["/user/profile/redirect", 302],
  ["/user/profile/unauthorized", 401],
  ["/user/profile/cloudflare-http", 403],
  ["/user/profile/cloudflare-js", 403]
]);

describe("QOJ judge HTML fixtures", () => {
  let server: Server;
  let baseUrl: string;
  let lastCookieHeader: string | undefined;
  let requestedPaths: Array<string>;
  let cookies: Array<string | undefined>;
  const expiredCookies = new Set<string>();

  beforeAll(async () => {
    server = createServer((request, response) => {
      lastCookieHeader = request.headers.cookie;
      cookies.push(request.headers.cookie);
      const path = request.url === undefined ? "/" : new URL(request.url, "http://localhost").pathname;
      requestedPaths.push(path);
      const body = lastCookieHeader && expiredCookies.has(lastCookieHeader)
        ? fixture("login-required.html")
        : routes.get(path);

      if (body === undefined) {
        response.writeHead(404, { "content-type": "text/html; charset=utf-8" });
        response.end("<!doctype html><title>404 Not Found</title><h1>404 Not Found</h1>");
        return;
      }

      if (path === "/user/profile/redirect") response.setHeader("location", "/login?return=profile");
      response.writeHead(statuses.get(path) ?? 200, { "content-type": "text/html; charset=utf-8" });
      response.end(body);
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("Expected test server to listen on a TCP port");
    }

    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });
    if (originalCredentialKey === undefined) {
      delete process.env.ICPC_TRAINER_CREDENTIAL_KEY;
    } else {
      process.env.ICPC_TRAINER_CREDENTIAL_KEY = originalCredentialKey;
    }
  });

  beforeEach(() => {
    expiredCookies.clear();
    requestedPaths = [];
    cookies = [];
    routes.set("/contests", fixture("contests-page.html"));
    statuses.delete("/contests");
    lastCookieHeader = undefined;
    process.env.ICPC_TRAINER_CREDENTIAL_KEY = originalCredentialKey ?? Buffer.alloc(32, 7).toString("base64");
  });

  const runWithQojAuth = async <A>(effect: Effect.Effect<A, unknown, DatabaseServiceTag | AppUserIdTag>): Promise<A> => {
    process.env.ICPC_TRAINER_CREDENTIAL_KEY = Buffer.alloc(32, 7).toString("base64");

    const program = Effect.gen(function* () {
      const database = yield* DatabaseServiceTag;
      yield* database.migrate;
      const appUser = yield* Effect.promise(() => createTestAppUser(database));
      const caller = appRouter.createCaller({
        database,
        appUser,
        judges: {
          validateCredentials: async () => undefined
        }
      });
      yield* Effect.promise(() =>
        caller.credentials.save({
          provider: "qoj",
          providerUserKey: "qoj-user",
          qoj: {
            cookieJar: qojCookieJar
          }
        })
      );

      return yield* provideTestAppUser(effect, appUser);
    });

    return await Effect.runPromise(program.pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
  };

  const saveCatalogSession = async (database: DatabaseService, index: number, allowQojCatalogSync = true) => {
    const appUser = await createTestAppUser(database, `catalog-${index}`);
    const caller = appRouter.createCaller({ database, appUser, judges: { validateCredentials: async () => undefined } });
    await caller.credentials.save({
      provider: "qoj",
      allowQojCatalogSync,
      qoj: { cookieJar: `session=${index}` }
    });
    return { id: appUser.id, credentials: caller.credentials };
  };

  it("uses the saved contest duration without downloading the QOJ catalog for history", async () => {
    routes.set("/contest/1113/standings", "Contest Ended");
    const judge = makeQojPlaygroundClient(baseUrl);
    await runWithQojAuth(judge.timeline({
      contestId: "1113", profiles: ["juancs"], submissions: [], durationSeconds: 18000
    }));
    expect(requestedPaths).toEqual(["/contest/1113/standings", "/user/profile/juancs"]);
  });

  it("parses contest metadata and problems from copied QOJ contest HTML", async () => {
    const judge = makeQojPlaygroundClient(baseUrl);

    const contest = await runWithQojAuth(judge.getContest("https://qoj.ac/contest/1113"));

    expect(fixture("result-link.html")).toContain('/results/QOJ1113');
    expect(requestedPaths).toEqual(["/contest/1113", "/results/QOJ1113"]);
    expect(contest).toMatchObject({
      judgeId: "1113",
      name: "The 2017 ICPC Northern Eurasia Finals",
      participants: 3,
      stars: 4
    });
    expect(contest.problems).toHaveLength(12);
    expect(contest.problems.slice(0, 3)).toEqual([
      {
        judgeId: "11785",
        name: "A. Archery Tournament",
        solves: 71,
        link: "https://qoj.ac/contest/1113/problem/11785"
      },
      {
        judgeId: "11786",
        name: "B. Box",
        solves: 235,
        link: "https://qoj.ac/contest/1113/problem/11786"
      },
      {
        judgeId: "11787",
        name: "C. Connections",
        solves: 128,
        link: "https://qoj.ac/contest/1113/problem/11787"
      }
    ]);
  });

  it("rates QOJ World Finals contests as five stars", async () => {
    routes.set("/contest/2000", minimalContestHtml("2000", 1, "The 2024 ICPC World Finals"));
    const judge = makeQojPlaygroundClient(baseUrl);

    const contest = await runWithQojAuth(judge.getContest("2000"));

    expect(contest).toMatchObject({
      name: "The 2024 ICPC World Finals",
      stars: 5
    });
  });

  it.each([
    ["2001", "Moscow Pre-Finals Workshop 2016"],
    ["2002", "All Ireland Programming Olympiad 2017 National Finals"],
    ["2003", "The 2017 ICPC Northern Eurasia Finals"],
    ["2004", "The 4th Universal Cup. Stage 10"],
    ["2005", "Random Training Contest"]
  ])("rates non-World-Finals QOJ contests as four stars: %s", async (contestId, name) => {
    routes.set(`/contest/${contestId}`, minimalContestHtml(contestId, 1, name));
    const judge = makeQojPlaygroundClient(baseUrl);

    const contest = await runWithQojAuth(judge.getContest(contestId));

    expect(contest).toMatchObject({
      name,
      stars: 4
    });
  });

  it("keeps default QOJ stars when external results are unavailable", async () => {
    routes.set("/contest/2006", minimalContestHtml("2006", 5, "Normal QOJ Contest"));
    const judge = makeQojPlaygroundClient(baseUrl);

    const contest = await runWithQojAuth(judge.getContest("2006"));

    expect(requestedPaths).toEqual(["/contest/2006", "/results/QOJ2006"]);
    expect(contest.stars).toBe(4);
  });

  it("accepts an existing profile fixture", async () => {
    const judge = makeQojPlaygroundClient(baseUrl);

    await expect(runWithQojAuth(judge.getUser("empty"))).resolves.toEqual({ handle: "empty" });
  });

  it("parses QOJ submissions with database-matchable problem ids", async () => {
    const judge = makeQojPlaygroundClient(baseUrl);

    await expect(runWithQojAuth(judge.getSubmissions({ userHandle: " juancs " }))).resolves.toContainEqual(
      {
        judgeId: "profile-ac-11785",
        judgeProblemId: "11785",
        problemName: "11785",
        verdict: SUBMISSION_STATUSES.AC,
        submittedAt: new Date(0)
      }
    );
  });

  it("parses tried QOJ profile problems as non-accepted submissions", async () => {
    const judge = makeQojPlaygroundClient(baseUrl);

    await expect(runWithQojAuth(judge.getSubmissions({ userHandle: "juancs" }))).resolves.toContainEqual(
      {
        judgeId: "profile-tried-3176",
        judgeProblemId: "3176",
        problemName: "3176",
        verdict: SUBMISSION_STATUSES.WA,
        submittedAt: new Date(0)
      }
    );
  });

  it("parses virtual contests from the QOJ profile page", async () => {
    const judge = makeQojPlaygroundClient(baseUrl);

    await expect(runWithQojAuth(judge.getContests({ userHandle: "juancs" }))).resolves.toEqual([
      expect.objectContaining({
        judgeId: "2814",
        name: "The 4th Universal Cup. Stage 10: Grand Prix of Wrocław"
      }),
      expect.objectContaining({
        judgeId: "3384"
      }),
      expect.objectContaining({
        judgeId: "2641"
      }),
      expect.objectContaining({
        judgeId: "1113",
        name: "The 2017 ICPC Northern Eurasia Finals"
      }),
      expect.objectContaining({
        judgeId: "3347"
      }),
      expect.objectContaining({
        judgeId: "1511"
      }),
      expect.objectContaining({
        judgeId: "1893"
      }),
      expect.objectContaining({
        judgeId: "1913"
      }),
      expect.objectContaining({
        judgeId: "1741"
      }),
      expect.objectContaining({
        judgeId: "2828"
      }),
      expect.objectContaining({
        judgeId: "1774"
      }),
      expect.objectContaining({
        judgeId: "1522"
      }),
      expect.objectContaining({
        judgeId: "1123"
      }),
      expect.objectContaining({
        judgeId: "407"
      }),
      expect.objectContaining({
        judgeId: "1450"
      })
    ]);
  });

  it("parses the public QOJ contest catalog when no user handle is provided", async () => {
    const judge = makeQojPlaygroundClient(baseUrl);

    await expect(runWithQojAuth(judge.getContests())).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          judgeId: "3876",
          durationSeconds: 18000,
          name: "The 4th Al-Khwarizmi International Informatics Olympiad (KHIMIO 2026). Day 2"
        }),
        expect.objectContaining({
          judgeId: "116",
          name: "2017-2018 ICPC - North American Invitational Programming Contest 2017"
        })
      ])
    );
  });

  it("makes one anonymous request when nobody authorized shared imports", async () => {
    const result = await runWithQojAuth(Effect.flatMap(DatabaseServiceTag, database =>
      makeQojJudge(database, baseUrl).syncContestFinderCatalog()
    ));
    expect(result.contestsUpserted).toBeGreaterThan(0);
    expect(requestedPaths).toEqual(["/contests"]);
    expect(cookies).toEqual([undefined]);
  });

  it("tries opted-in sessions newest first, disconnects the rejected owner and stops on success", async () => {
    const events: CredentialStatusEvent[] = [];
    await runWithQojAuth(Effect.gen(function* () {
      const database = yield* DatabaseServiceTag;
      const older = yield* Effect.promise(() => saveCatalogSession(database, 1));
      const valid = yield* Effect.promise(() => saveCatalogSession(database, 2));
      const expired = yield* Effect.promise(() => saveCatalogSession(database, 3));
      const privateUser = yield* Effect.promise(() => saveCatalogSession(database, 4, false));
      expiredCookies.add("session=3");
      const judge = makeQojJudge(database, { baseUrl, credentialEvents: { publish: event => events.push(event) } });
      const result = yield* judge.syncContestFinderCatalog();
      expect(result.contestsUpserted).toBeGreaterThan(0);
      expect(cookies).toEqual(["session=3", "session=2"]);
      expect(events).toEqual([expect.objectContaining({ appUserId: expired.id })]);
      const status = yield* Effect.promise(() => expired.credentials.status());
      expect(status.qoj).toMatchObject({ saved: false, expiredAt: expect.any(String) });
      const rows = yield* Effect.promise(() => database.db.select().from(schema.providerCredentials).all());
      expect(rows.find(row => row.appUserId === expired.id)).toMatchObject({
        encryptedPayload: "", allowQojCatalogSync: false, lastValidatedAt: null
      });
      for (const owner of [older, valid, privateUser]) {
        expect((yield* Effect.promise(() => owner.credentials.status())).qoj.saved).toBe(true);
      }
      const reconnected = yield* Effect.promise(() => expired.credentials.save({
        provider: "qoj", qoj: { cookieJar: "session=new" }
      }));
      expect(reconnected.qoj.saved).toBe(true);
      expect(reconnected.qoj.expiredAt).toBeUndefined();
      yield* judge.syncContestFinderCatalog();
      expect(cookies.at(-1)).toBe("session=2");
    }));
  });

  it("caps login rejections at five and leaves the sixth session and existing catalog intact", async () => {
    await runWithQojAuth(Effect.gen(function* () {
      const database = yield* DatabaseServiceTag;
      const judge = makeQojJudge(database, baseUrl);
      const original = yield* judge.syncContestFinderCatalog();
      const sixth = yield* Effect.promise(() => saveCatalogSession(database, 1));
      for (let i = 2; i <= 6; i++) {
        yield* Effect.promise(() => saveCatalogSession(database, i));
        expiredCookies.add(`session=${i}`);
      }
      const error = yield* Effect.flip(judge.syncContestFinderCatalog());
      expect(error._tag).toBe("JudgeAPIError");
      expect(cookies).toEqual([undefined, "session=6", "session=5", "session=4", "session=3", "session=2"]);
      expect((yield* Effect.promise(() => sixth.credentials.status())).qoj.saved).toBe(true);
      const rows = yield* Effect.promise(() => database.db.select().from(schema.contests).all());
      expect(rows).toHaveLength(original.contestsUpserted);
    }));
  }, 12000);

  it.each([403, 200, 429, 503])("stops without expiring or switching users on an upstream HTTP %i failure", async status => {
    statuses.set("/contests", status);
    routes.set("/contests", status === 403 || status === 200 ? fixture("blocked-cloudflare-js.html") : "Unavailable");
    await runWithQojAuth(Effect.gen(function* () {
      const database = yield* DatabaseServiceTag;
      yield* Effect.promise(() => saveCatalogSession(database, 1));
      const owner = yield* Effect.promise(() => saveCatalogSession(database, 2));
      const failure = yield* Effect.flip(makeQojJudge(database, baseUrl).syncContestFinderCatalog());
      expect(failure._tag).toBe("JudgeAPIError");
      expect(cookies).toEqual(["session=2"]);
      expect((yield* Effect.promise(() => owner.credentials.status())).qoj.saved).toBe(true);
    }));
  });

  it("stops a personal sync on expiry without borrowing an opted-in session or removing the profile", async () => {
    expiredCookies.add(qojCookieJar);
    const events: CredentialStatusEvent[] = [];
    await runWithQojAuth(Effect.gen(function* () {
      const database = yield* DatabaseServiceTag;
      const appUserId = yield* AppUserIdTag;
      const other = yield* Effect.promise(() => saveCatalogSession(database, 1));
      const judge = makeQojJudge(database, { baseUrl, credentialEvents: { publish: event => events.push(event) } });
      const results = yield* Effect.promise(() => Array.fromAsync(judge.sync({ appUserId, provider: "qoj" })));
      expect(results.at(-1)).toMatchObject({ summary: { errors: 1 } });
      expect(events).toEqual([expect.objectContaining({
        appUserId, status: expect.objectContaining({ qoj: expect.objectContaining({ saved: false, expiredAt: expect.any(String) }) })
      })]);
      expect(cookies).toEqual([qojCookieJar]);
      expect((yield* Effect.promise(() => other.credentials.status())).qoj.saved).toBe(true);
      expect(yield* Effect.promise(() => database.db.select().from(schema.appUserJudgeUsers).all())).toHaveLength(1);
    }));
  });

  it("rejects login-required profile HTML instead of treating it as a user", async () => {
    const judge = makeQojPlaygroundClient(baseUrl);

    await expect(runWithQojAuth(Effect.flip(judge.getUser("private")))).resolves.toMatchObject({
      _tag: "JudgeCredentialError",
      cause: "QOJ login required. Paste a fresh QOJ cookie set from your browser."
    });
  });

  it("sends QOJ cookie authentication when supplied", async () => {
    const judge = makeQojPlaygroundClient(baseUrl);

    await expect(runWithQojAuth(judge.getUser("empty"))).resolves.toEqual({ handle: "empty" });
    expect(lastCookieHeader).toBe(qojCookieJar);
  });

  it("validates QOJ credentials by loading the submitted profile page", async () => {
    const judge = makeQojCredentialValidator(baseUrl);

    await expect(runWithQojAuth(judge.validateAuthentication({
      provider: "qoj",
      providerUserKey: "juancs",
      qoj: {
        cookieJar: qojCookieJar
      }
    }))).resolves.toBeUndefined();

    expect(requestedPaths.at(-1)).toBe("/user/profile/juancs");
    expect(lastCookieHeader).toBe(qojCookieJar);
  });

  it("rejects QOJ validation when the profile page requires login", async () => {
    const judge = makeQojCredentialValidator(baseUrl);

    await expect(runWithQojAuth(Effect.flip(judge.validateAuthentication({
      provider: "qoj",
      providerUserKey: "private",
      qoj: {
        cookieJar: qojCookieJar
      }
    })))).resolves.toMatchObject({
      _tag: "JudgeCredentialError",
      cause: "QOJ login required. Paste a fresh QOJ cookie set from your browser."
    });
  });

  it.each(["cloudflare", "cloudflare-http", "cloudflare-js", "forbidden"])(
    "keeps a saved connection when the upstream response is %s", async handle => {
      const events: CredentialStatusEvent[] = [];
      const judge = makeQojPlaygroundClient({ baseUrl, credentialEvents: { publish: event => events.push(event) } });
      const result = await runWithQojAuth(Effect.gen(function* () {
        const failure = yield* Effect.flip(judge.getUser(handle));
        const database = yield* DatabaseServiceTag;
        const appUserId = yield* AppUserIdTag;
        const saved = yield* Effect.promise(() => getStoredQojCredentials({ database, appUserId }));
        return { failure, connected: saved.ok };
      }));
      expect(result.failure._tag).toBe("JudgeAPIError");
      expect(result.connected).toBe(true);
      expect(events).toEqual([]);
      expect(requestedPaths).toEqual([`/user/profile/${handle}`]);
    }
  );

  it("keeps the connection when user-authored content mentions login", async () => {
    const judge = makeQojPlaygroundClient(baseUrl);
    await expect(runWithQojAuth(judge.getUser("login-text"))).resolves.toEqual({ handle: "login-text" });
  });

  it.each(["private", "unauthorized", "redirect", "signed-out"])("disconnects only the expired account on %s and notifies its client", async handle => {
    const events: CredentialStatusEvent[] = [];
    const judge = makeQojPlaygroundClient({ baseUrl, credentialEvents: { publish: event => events.push(event) } });
    await runWithQojAuth(Effect.gen(function* () {
      const database = yield* DatabaseServiceTag;
      const appUserId = yield* AppUserIdTag;
      const [appUser] = yield* Effect.promise(() => database.db.select().from(schema.appUsers).all());
      const other = yield* Effect.promise(() => createTestAppUser(database, "other"));
      const judges = { validateCredentials: async () => undefined };
      const owner = appRouter.createCaller({ database, appUser, judges });
      const second = appRouter.createCaller({ database, appUser: other, judges });
      yield* Effect.promise(() => second.credentials.save({ provider: "qoj", qoj: { cookieJar: qojCookieJar } }));
      yield* Effect.promise(() => owner.credentials.save({
        provider: "codeforces", codeforces: { apiKey: "test", apiSecret: "test" }
      }));
      const failure = yield* Effect.flip(judge.getUser(handle));
      expect(failure._tag).toBe("JudgeCredentialError");
      const status = yield* Effect.promise(() => owner.credentials.status());
      expect(status).toMatchObject({ qoj: { saved: false }, codeforces: { saved: true } });
      expect(events).toEqual([{ type: "changed", appUserId, status, occurredAt: expect.any(String) }]);
      expect((yield* Effect.promise(() => second.credentials.status())).qoj.saved).toBe(true);
      expect((yield* Effect.flip(judge.getUser(handle)))._tag).toBe("JudgeCredentialError");
      expect(requestedPaths).toHaveLength(1);
      expect(events).toHaveLength(1);
    }));
  });

  it("does not clear a cookie that was replaced during a request", async () => {
    const events: CredentialStatusEvent[] = [];
    await runWithQojAuth(Effect.gen(function* () {
      const database = yield* DatabaseServiceTag;
      const appUserId = yield* AppUserIdTag;
      const ctx = { database, appUserId };
      const old = yield* Effect.promise(() => getStoredQojCredentials(ctx));
      if (!old.ok) throw new Error("Missing fixture cookie");
      const [appUser] = yield* Effect.promise(() => database.db.select().from(schema.appUsers).all());
      const owner = appRouter.createCaller({ database, appUser, judges: { validateCredentials: async () => undefined } });
      yield* Effect.promise(() => owner.credentials.save({ provider: "qoj", qoj: { cookieJar: "uojsessid=new" } }));
      yield* Effect.promise(() => old.invalidate({ publish: event => events.push(event) }));
      const saved = yield* Effect.promise(() => getStoredQojCredentials(ctx));
      expect(saved.ok && saved.credentials.cookieJar).toBe("uojsessid=new");
      expect(events).toEqual([]);
    }));
  });

  it("returns a credential error for HTTP login-required pages with details", async () => {
    const judge = makeQojPlaygroundClient(baseUrl);

    await expect(runWithQojAuth(Effect.flip(judge.getContest("login")))).resolves.toMatchObject({
      _tag: "JudgeCredentialError",
      cause: "QOJ login required. Paste a fresh QOJ cookie set from your browser."
    });
  });
});
