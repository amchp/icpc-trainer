import type { Analytics } from "@icpc-trainer/api";
import { createHash } from "node:crypto";
import { createClerkClient } from "@clerk/backend";
import { clerkInstrumentHandler, isClerkAuthInfo } from "@clerk/mcp-tools/fetch";
import { schema, type DatabaseService } from "@icpc-trainer/db";
import { JUDGES, USER_TYPES } from "@icpc-trainer/shared";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { and, desc, eq, gt } from "drizzle-orm";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";

import type { ServerConfig } from "./config.js";

const { appUsers, appUserJudgeUsers: roster, users, judgeSubmissionHistory: history } = schema;
const pageSize = 50;
const resultLimit = 10_000;
const filters = z.strictObject({
  judge: z.enum(JUDGES).optional(),
  problem: z.string().min(1).max(100).optional(),
  profile: z.string().min(1).max(100).optional(),
  offset: z.int().min(0).max(resultLimit - pageSize).multipleOf(pageSize).default(0)
});

function reviewTools(database: DatabaseService, clerkUserId: string, analytics?: Analytics) {
  const server = new McpServer({ name: "icpc-trainer", version: "1.0.0" });
  server.registerTool("judge_attempts", {
    description: "Recent finalized submissions synced to your Trainer profiles, newest first. Filter by exact judge, problem ID and handle. Missing records do not prove a problem was never submitted.",
    inputSchema: filters,
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async ({ judge, problem, profile, offset }, extra) => {
    try {
      const rows = await database.db.select({
        judge: users.judge, problem: history.judgeProblemId, name: history.problemName,
        profile: users.username, status: history.status, submittedAt: history.submittedAt
      }).from(appUsers)
        .innerJoin(roster, eq(roster.appUserId, appUsers.id))
        .innerJoin(users, eq(users.id, roster.userId))
        .innerJoin(history, eq(history.userId, users.id))
        .where(and(
          eq(appUsers.clerkUserId, clerkUserId), eq(roster.role, USER_TYPES.Profile),
          eq(history.isPending, false), gt(history.submittedAt, new Date(0)),
          judge && eq(users.judge, judge),
          problem === undefined ? undefined : eq(history.judgeProblemId, problem),
          profile === undefined ? undefined : eq(users.username, profile)
        ))
        .orderBy(desc(history.submittedAt), desc(history.userId), desc(history.judgeId))
        .limit(pageSize + 1).offset(offset);
      const more = rows.length > pageSize;
      const truncated = more && offset + pageSize >= resultLimit;
      const data = {
        items: rows.slice(0, pageSize), truncated,
        nextOffset: more && !truncated ? offset + pageSize : null
      };
      if (analytics && offset === 0) {
        // The JSON-RPC id is client controlled. Keep only a short-lived local replay key.
        const operation = "mcp:" + createHash("sha256").update(String(extra.mcpReq.id)).digest("hex");
        void database.db.select({ id: appUsers.id }).from(appUsers).where(eq(appUsers.clerkUserId, clerkUserId))
          .get().then(owner => {
            if (owner) analytics(owner.id, { event: "mcp_tool_used" }, operation);
          }).catch(() => undefined);
      }
      return { content: [{ type: "text", text: JSON.stringify(data) }] };
    } catch {
      return { isError: true, content: [{ type: "text", text: "Trainer could not load submissions." }] };
    }
  });
  return server;
}

// Sliding windows per API process. Do not trust caller-supplied forwarding headers.
function rateLimit(limit: number) {
  const windows = new Map<string, number[]>();
  return (key: string) => {
    const now = Date.now();
    const cutoff = now - 60_000;
    // Insertion order tracks the last admitted request for each key.
    for (const [id, times] of windows) {
      if (times.at(-1)! > cutoff) break;
      windows.delete(id);
    }
    const times = windows.get(key)?.filter(time => time > cutoff) ?? [];
    if (times.length >= limit) return Math.ceil((times[0]! - cutoff) / 1000);
    if (!times.length && windows.size >= 4096) return 60;
    windows.delete(key);
    windows.set(key, [...times, now]);
    return 0;
  };
}

const metadataPath = "/.well-known/oauth-protected-resource/mcp";
export const isReviewPath = (path: string | undefined) => path === "/mcp" || path === metadataPath;

export function createReviewEndpoint(config: ServerConfig, database: DatabaseService, analytics?: Analytics) {
  const { mcpUrl: resourceUrl, clerk } = config;
  if (!resourceUrl || !clerk.secretKey || !clerk.publishableKey) return undefined;
  const resource = new URL(resourceUrl);
  const origins = new Set([resource.origin, ...clerk.authorizedParties]);
  const byPeer = rateLimit(240);
  const byUser = rateLimit(30);
  const mcp = createMcpHandler(({ authInfo }) => {
    if (!isClerkAuthInfo(authInfo)) throw new Error("Missing verified identity.");
    return reviewTools(database, authInfo.extra.userId, analytics);
  }, { maxSubscriptions: 0 });
  const serve = clerkInstrumentHandler<{ CLERK_PUBLISHABLE_KEY?: string }, undefined>(async (request, { authInfo }) => {
    if (!isClerkAuthInfo(authInfo)) return new Response(null, { status: 401 });
    const retry = byUser(authInfo.extra.userId);
    if (retry) return Response.json({ error: "rate_limited" }, {
      status: 429, headers: { "Retry-After": String(retry) }
    });
    // Disallow batching so one request cannot consume many database queries.
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return new Response(null, { status: 400 });
    return mcp.fetch(request, { authInfo, parsedBody: body });
  }, {
    resourceUrl, requiredScopes: ["practice_read"], discoverable: false, reporting: false,
    clerkClient: createClerkClient({ secretKey: clerk.secretKey, publishableKey: clerk.publishableKey })
  });

  const handle = toNodeHandler({
    fetch: request => serve(request, { CLERK_PUBLISHABLE_KEY: clerk.publishableKey }, undefined)
  }, { maxRequestBodySize: 16 * 1024 });

  return async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.url !== "/mcp" && req.url !== metadataPath) {
      res.writeHead(400).end();
      return;
    }
    if (req.url === "/mcp") {
      const origin = req.headers.origin;
      if (origin !== undefined && !origins.has(origin)) {
        res.writeHead(403).end();
        return;
      }
      if (origin) {
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Expose-Headers", "WWW-Authenticate, Retry-After");
      }
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "Access-Control-Allow-Methods": "POST",
          "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version, MCP-Method, MCP-Name"
        }).end();
        return;
      }
    }
    const retry = byPeer(req.socket.remoteAddress ?? "unknown");
    if (retry) {
      res.writeHead(429, { "Retry-After": String(retry) }).end();
      return;
    }
    if (req.url === "/mcp" && req.method !== "POST") {
      res.writeHead(405, { Allow: "POST, OPTIONS" }).end();
      return;
    }
    await handle(req, res);
  };
}
