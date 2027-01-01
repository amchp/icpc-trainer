import { DatabaseLive, DatabaseServiceTag, schema, type DatabaseService } from "@icpc-trainer/db";
import { JUDGES, SUBMISSION_STATUSES, USER_TYPES } from "@icpc-trainer/shared";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Effect } from "effect";
import { expect, it, vi } from "vitest";
import { startServer } from "../src/server.js";
import { testServerConfig } from "./testServerConfig.js";

const authenticateRequest = vi.hoisted(() => vi.fn());
vi.mock("@clerk/backend", () => ({
  createClerkClient: () => ({ authenticateRequest })
}));

const resource = "https://trainer.example/mcp";
const withServer = (run: (url: string, database: DatabaseService, capture: ReturnType<typeof vi.fn>) => Promise<void>) =>
  Effect.runPromise(Effect.gen(function* () {
    authenticateRequest.mockImplementation(async (request: Request) => {
      const token = request.headers.get("authorization")?.slice(7);
      if (token === "invalid") return { isAuthenticated: false, reason: "invalid_token" };
      return {
        isAuthenticated: true,
        toAuth: () => ({
          isAuthenticated: true, tokenType: "oauth_token", userId: token === "other" ? "other" : "owner",
          id: "oauth_fixture", subject: token === "other" ? "other" : "owner", getToken: async () => token,
          clientId: "test-client", scopes: token === "limited" ? ["profile"] : ["practice_read"]
        })
      };
    });
    const database = yield* DatabaseServiceTag;
    const capture = vi.fn();
    const { url } = yield* startServer({
      ...testServerConfig(), mcpUrl: resource,
      clerk: {
        secretKey: "sk_test_fixture", authorizedParties: [],
        publishableKey: "pk_test_" + Buffer.from("test.clerk.accounts.dev$").toString("base64")
      }
    }, { analytics: capture });
    yield* Effect.promise(() => run(url + "/mcp", database, capture));
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:" })), Effect.scoped));

const post = (url: string, token?: string, body = '{"jsonrpc":"2.0","id":1,"method":"ping"}', headers = {}) =>
  fetch(url, {
    method: "POST", body, headers: {
      accept: "application/json, text/event-stream", "content-type": "application/json",
      ...(token && { authorization: "Bearer " + token }), ...headers
    }
  });

it("advertises the canonical Clerk resource and requires an audience-bound practice grant", () =>
  withServer(async url => {
    const challenge = await post(url);
    expect(challenge.headers.get("cache-control")).toContain("no-store");
    expect(challenge.status).toBe(401);
    expect(challenge.headers.get("www-authenticate")).toContain("https://trainer.example/.well-known/oauth-protected-resource/mcp");
    const metadata = await fetch(new URL("/.well-known/oauth-protected-resource/mcp", url));
    expect(await metadata.json()).toMatchObject({
      resource, scopes_supported: ["practice_read"], authorization_servers: ["https://test.clerk.accounts.dev"]
    });
    expect((await post(url, "invalid")).status).toBe(401);
    expect(authenticateRequest).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      acceptsToken: "oauth_token", audience: resource
    }));
    expect((await post(url, "limited")).status).toBe(403);
    expect((await post(url, "valid", undefined, { origin: "https://untrusted.example" })).status).toBe(403);
    expect((await post(url, "valid", "[]")).status).toBe(400);
    expect((await post(url, "valid", "x".repeat(16385))).status).toBe(413);
  }));

it("queries current profile history on every modern MCP call and excludes friends and pending results", () =>
  withServer(async (url, { db }, capture) => {
    const now = new Date("2026-01-01");
    const times = { createdAt: now, updatedAt: now };
    const owner = await db.insert(schema.appUsers).values({ ...times, clerkUserId: "owner" }).returning().get();
    const other = await db.insert(schema.appUsers).values({ ...times, clerkUserId: "other" }).returning().get();
    const insertUser = (username: string) => db.insert(schema.users).values({
      ...times, judge: JUDGES.Qoj, username
    }).returning().get();
    const profile = await insertUser("mine");
    const friend = await insertUser("friend");
    await db.insert(schema.appUserJudgeUsers).values([
      { ...times, appUserId: owner.id, userId: profile.id, role: USER_TYPES.Profile },
      { ...times, appUserId: owner.id, userId: friend.id, role: USER_TYPES.Friend },
      { ...times, appUserId: other.id, userId: friend.id, role: USER_TYPES.Profile }
    ]);
    const insert = (userId: number, ms: number) => db.insert(schema.judgeSubmissionHistory).values({
      judgeProblemId: "21", problemName: "Pairs", userId, judgeId: String(ms),
      submittedAt: new Date(ms), isPending: ms === 4, status: SUBMISSION_STATUSES.WA
    });
    await insert(profile.id, 0);
    await insert(profile.id, 1);
    await insert(friend.id, 3);
    await insert(profile.id, 4);
    const client = new Client({ name: "review-test", version: "1" }, {
      versionNegotiation: { mode: { pin: "2026-07-28" } }
    });
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(url), {
        requestInit: { headers: { authorization: "Bearer valid" } }
      }));
      expect((await client.listTools()).tools.map(t => t.name)).toEqual(["judge_attempts"]);
      const read = async (judge: string, offset = 0, profile?: string) => {
        const result = await client.callTool({ name: "judge_attempts", arguments: { judge, problem: "21", offset, profile } });
        return JSON.parse((result.content as { text: string }[])[0]!.text);
      };
      expect((await read("codeforces")).items).toEqual([]);
      const row = { judge: "qoj", problem: "21", name: "Pairs", profile: "mine", status: "WA" };
      expect((await read("qoj")).items).toEqual([{ ...row, submittedAt: new Date(1).toISOString() }]);
      await insert(profile.id, 2);
      expect((await read("qoj")).items.map((entry: typeof row & { submittedAt: string }) => entry.submittedAt))
        .toEqual([new Date(2).toISOString(), new Date(1).toISOString()]);
      expect((await read("qoj", 0, "friend")).items).toEqual([]);
      const newer = Array.from({ length: 50 }, (_, i) => ({
        judgeProblemId: "21", problemName: "Pairs", userId: profile.id, judgeId: String(100 + i),
        submittedAt: new Date(100 + i), status: SUBMISSION_STATUSES.AC
      }));
      await db.insert(schema.judgeSubmissionHistory).values(newer);
      const page = await read("qoj");
      expect(page.items).toHaveLength(50);
      expect(page.nextOffset).toBe(50);
      expect((await read("qoj", page.nextOffset)).items).toHaveLength(2);
      const misaligned = await client.callTool({ name: "judge_attempts", arguments: { offset: 9901 } });
      expect(misaligned.isError).toBe(true);
      await vi.waitFor(() => expect(capture).toHaveBeenCalledTimes(5));
      for (const call of capture.mock.calls) {
        expect(call).toEqual([owner.id, { event: "mcp_tool_used" }, expect.stringMatching(/^mcp:[a-f0-9]{64}$/)]);
      }
      await db.delete(schema.appUserJudgeUsers);
      expect((await read("qoj")).items).toEqual([]);
    } finally {
      await client.close();
    }
  }));

it("limits by verified user across tokens and returns a retry time", () =>
  withServer(async url => {
    for (let i = 0; i < 30; i++) expect((await post(url, "token" + i)).status).toBe(200);
    const denied = await post(url, "new-token");
    expect(denied.status).toBe(429);
    expect(Number(denied.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await post(url, "other")).status).toBe(200);
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 61_000);
    try {
      expect((await post(url, "new-token")).status).toBe(200);
    } finally {
      clock.mockRestore();
    }
  }));

it("limits unauthenticated traffic before token verification even when forwarding headers change", () =>
  withServer(async url => {
    authenticateRequest.mockClear();
    for (let i = 0; i < 240; i++) {
      const response = await post(url, "invalid", undefined, { "x-forwarded-for": "192.0.2." + i });
      await response.text();
    }
    const origin = new URL(resource).origin;
    const denied = await post(url, "invalid", undefined, { origin });
    expect(denied.status).toBe(429);
    expect(denied.headers.get("access-control-allow-origin")).toBe(origin);
    expect(denied.headers.get("access-control-expose-headers")).toContain("Retry-After");
    expect((await fetch(url, { method: "OPTIONS", headers: { origin } })).status).toBe(204);
    expect(authenticateRequest).toHaveBeenCalledTimes(240);
  }));
