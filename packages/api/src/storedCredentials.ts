import { type DatabaseService, providerCredentials } from "@icpc-trainer/db";
import { JUDGES } from "@icpc-trainer/shared";
import { and, desc, eq } from "drizzle-orm";

import { decryptCredential } from "./credentialCrypto.js";
import {
  clearCredentials,
  getCredentialStatus,
  getLatestCredential,
  QOJ_CREDENTIAL_TYPE,
  type CredentialDatabaseContext
} from "./credentialRepository.js";
import type { CredentialStatusEventService } from "./index.js";
import type { JudgeProvider } from "./judgeProvider.js";

export interface StoredCodeforcesCredentials {
  readonly apiKey: string;
  readonly apiSecret: string;
}

export interface StoredQojCredentials {
  readonly cookieJar: string;
}

export type StoredCredentialResult<T> =
  | {
      readonly ok: true;
      readonly credentials: T;
    }
  | {
      readonly ok: false;
      readonly cause: string;
    };

export const getStoredCodeforcesCredentials = async (
  ctx: CredentialDatabaseContext,
): Promise<StoredCredentialResult<StoredCodeforcesCredentials>> => {
  const stored = await getLatestCredential(ctx, JUDGES.Codeforces);

  if (!stored) {
    return {
      ok: false,
      cause: "Connect Codeforces before syncing."
    };
  }

  const parsed = JSON.parse(decryptCredential(stored.encryptedPayload)) as Partial<StoredCodeforcesCredentials>;
  if (typeof parsed.apiKey !== "string" || typeof parsed.apiSecret !== "string") {
    return {
      ok: false,
      cause: "Saved Codeforces credentials are invalid."
    };
  }

  return {
    ok: true,
    credentials: {
      apiKey: parsed.apiKey,
      apiSecret: parsed.apiSecret
    }
  };
};

// A reconnect updates a row in place. Remove only the encrypted version that
// actually got the login rejection, even if two requests fail concurrently.
const invalidateQojSession = async (
  ctx: CredentialDatabaseContext,
  stored: typeof providerCredentials.$inferSelect,
  events?: Pick<CredentialStatusEventService, "publish">
) => {
  const now = new Date();
  const result = await ctx.database.db.update(providerCredentials).set({
    encryptedPayload: "",
    allowQojCatalogSync: false,
    expiredAt: now,
    lastValidatedAt: null,
    updatedAt: now
  }).where(and(
    eq(providerCredentials.id, stored.id),
    eq(providerCredentials.appUserId, ctx.appUserId),
    eq(providerCredentials.provider, JUDGES.Qoj),
    eq(providerCredentials.credentialType, QOJ_CREDENTIAL_TYPE),
    eq(providerCredentials.encryptedPayload, stored.encryptedPayload)
  )).run();
  if (result.rowsAffected && events) {
    events.publish({
      type: "changed",
      appUserId: ctx.appUserId,
      status: await getCredentialStatus(ctx),
      occurredAt: new Date().toISOString()
    });
  }
};

const readQojSession = (
  ctx: CredentialDatabaseContext,
  stored: typeof providerCredentials.$inferSelect | null
) => {
  if (!stored) return { ok: false, cause: "Connect QOJ before syncing." } as const;

  if (stored.expiredAt) return { ok: false, cause: "QOJ session expired. Reconnect with fresh cookies." } as const;

  const parsed = JSON.parse(decryptCredential(stored.encryptedPayload)) as Partial<StoredQojCredentials>;
  if (typeof parsed.cookieJar !== "string" || !parsed.cookieJar.trim()) {
    return { ok: false, cause: "Saved QOJ credentials are invalid." } as const;
  }

  return {
    ok: true,
    credentials: { cookieJar: parsed.cookieJar },
    invalidate: (events?: Pick<CredentialStatusEventService, "publish">) =>
      invalidateQojSession(ctx, stored, events)
  } as const;
};

export const getStoredQojCredentials = async (ctx: CredentialDatabaseContext) =>
  readQojSession(ctx, await getLatestCredential(ctx, JUDGES.Qoj));

// Only the shared catalog job may request these sessions. Check permission
// again just before use in case the owner disconnected while the job ran.
export async function* getQojCatalogSessions(database: DatabaseService) {
  const eligible = and(
    eq(providerCredentials.provider, JUDGES.Qoj),
    eq(providerCredentials.credentialType, QOJ_CREDENTIAL_TYPE),
    eq(providerCredentials.allowQojCatalogSync, true)
  );
  const candidates = await database.db.select({ id: providerCredentials.id })
    .from(providerCredentials)
    .where(eligible)
    .orderBy(desc(providerCredentials.updatedAt), desc(providerCredentials.id))
    .limit(5)
    .all();

  for (const { id } of candidates) {
    const stored = await database.db.select().from(providerCredentials)
      .where(and(eligible, eq(providerCredentials.id, id))).get();
    if (!stored) continue;
    const session = readQojSession({ database, appUserId: stored.appUserId }, stored);
    if (session.ok) yield session;
  }
}

export const clearStoredCredentials = async (
  ctx: CredentialDatabaseContext,
  provider: JudgeProvider,
): Promise<void> => {
  await clearCredentials(ctx, provider);
};
