import { appUserJudgeUsers, providerCredentials, users } from "@icpc-trainer/db";
import type { DatabaseService } from "@icpc-trainer/db";
import { JUDGES, USER_TYPES, judgeFromProvider } from "@icpc-trainer/shared";
import { and, desc, eq, sql } from "drizzle-orm";

import type { JudgeProvider } from "./judgeProvider.js";

const CODEFORCES_CREDENTIAL_TYPE = "api_credentials";
export const QOJ_CREDENTIAL_TYPE = "cookie_jar";
const DEFAULT_PROVIDER_USER_KEY = "default";

export interface CredentialDatabaseContext {
  readonly database: DatabaseService;
  readonly appUserId: number;
}

export interface CredentialStatus {
  readonly codeforces: {
    readonly saved: boolean;
    readonly lastValidatedAt?: string;
  };
  readonly qoj: {
    readonly saved: boolean;
    readonly expiredAt?: string;
    readonly lastValidatedAt?: string;
  };
}

export interface SaveCredentialsInput {
  readonly provider: JudgeProvider;
  readonly providerUserKey?: string;
  readonly allowQojCatalogSync?: boolean;
  readonly codeforces?: {
    readonly apiKey?: string;
    readonly apiSecret?: string;
  };
  readonly qoj?: {
    readonly cookieJar?: string;
  };
}

const credentialTypeFor = (provider: JudgeProvider): string =>
  provider === JUDGES.Codeforces ? CODEFORCES_CREDENTIAL_TYPE : QOJ_CREDENTIAL_TYPE;

const normalizeProviderUserKey = (value: string | undefined): string =>
  value?.trim().toLowerCase() || DEFAULT_PROVIDER_USER_KEY;

const qojUsernameFromCookieJar = (cookieJar: string | undefined): string | null => {
  if (cookieJar === undefined) {
    return null;
  }

  const cookie = cookieJar
    .split(";")
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith("uoj_username="));
  const value = cookie?.slice("uoj_username=".length).trim();
  return value ? decodeURIComponent(value) : null;
};

const trackedProfileUsername = (input: SaveCredentialsInput): string | null => {
  const username = input.provider === JUDGES.Qoj
    ? input.providerUserKey?.trim() || qojUsernameFromCookieJar(input.qoj?.cookieJar)
    : input.providerUserKey?.trim();

  return username && normalizeProviderUserKey(username) !== DEFAULT_PROVIDER_USER_KEY
    ? username
    : null;
};

const attachProfileUser = async (
  ctx: CredentialDatabaseContext,
  username: string,
  judge: JUDGES,
  timestamp: Date
): Promise<void> => {
  await ctx.database.db
    .insert(users)
    .values({
      username,
      judge,
      createdAt: timestamp,
      updatedAt: timestamp
    })
    .onConflictDoNothing()
    .run();

  const user = await ctx.database.db
    .select({ id: users.id })
    .from(users)
    .where(and(
      sql`lower(${users.username}) = ${username.toLowerCase()}`,
      eq(users.judge, judge)
    ))
    .get();

  if (user === undefined) {
    throw new Error(`Judge user ${username} was not found after credential save.`);
  }

  await ctx.database.db
    .update(users)
    .set({ updatedAt: timestamp })
    .where(eq(users.id, user.id))
    .run();

  await ctx.database.db
    .insert(appUserJudgeUsers)
    .values({
      appUserId: ctx.appUserId,
      userId: user.id,
      role: USER_TYPES.Profile,
      createdAt: timestamp,
      updatedAt: timestamp
    })
    .onConflictDoUpdate({
      target: [appUserJudgeUsers.appUserId, appUserJudgeUsers.userId],
      set: {
        role: USER_TYPES.Profile,
        updatedAt: timestamp
      }
    })
    .run();
};

export const getLatestCredential = async (
  ctx: CredentialDatabaseContext,
  provider: JudgeProvider,
): Promise<typeof providerCredentials.$inferSelect | null> => {
  const credential = await ctx.database.db
    .select()
    .from(providerCredentials)
    .where(
      and(
        eq(providerCredentials.appUserId, ctx.appUserId),
        eq(providerCredentials.provider, provider),
        eq(providerCredentials.credentialType, credentialTypeFor(provider))
      )
    )
    .orderBy(desc(providerCredentials.updatedAt))
    .get();

  return credential ?? null;
};

export const getCredentialStatus = async (ctx: CredentialDatabaseContext): Promise<CredentialStatus> => {
  const codeforces = await getLatestCredential(ctx, JUDGES.Codeforces);
  const qoj = await getLatestCredential(ctx, JUDGES.Qoj);

  return {
    codeforces: {
      saved: codeforces !== null,
      lastValidatedAt: codeforces?.lastValidatedAt?.toISOString()
    },
    qoj: {
      saved: qoj !== null && qoj.expiredAt === null,
      expiredAt: qoj?.expiredAt?.toISOString(),
      lastValidatedAt: qoj?.lastValidatedAt?.toISOString()
    }
  };
};

export const saveEncryptedCredential = async (
  ctx: CredentialDatabaseContext,
  input: SaveCredentialsInput,
  encryptedPayload: string,
) => {
  const now = new Date();
  const profileUsername = trackedProfileUsername(input);
  const allowQojCatalogSync = input.provider === JUDGES.Qoj && input.allowQojCatalogSync === true;
  const judge = judgeFromProvider(input.provider);

  const key = {
    appUserId: ctx.appUserId, provider: input.provider, providerUserKey: DEFAULT_PROVIDER_USER_KEY,
    credentialType: credentialTypeFor(input.provider)
  };
  const values = { encryptedPayload, allowQojCatalogSync, expiredAt: null, lastValidatedAt: now, updatedAt: now };
  // Batch atomically so only one concurrent save can claim the initial connection.
  const [existing] = await ctx.database.db.batch([
    ctx.database.db.select({ id: providerCredentials.id }).from(providerCredentials).where(and(
      eq(providerCredentials.appUserId, key.appUserId), eq(providerCredentials.provider, key.provider),
      eq(providerCredentials.providerUserKey, key.providerUserKey), eq(providerCredentials.credentialType, key.credentialType)
    )),
    ctx.database.db.insert(providerCredentials).values({ ...key, ...values, createdAt: now }).onConflictDoUpdate({
      target: [providerCredentials.appUserId, providerCredentials.provider,
        providerCredentials.providerUserKey, providerCredentials.credentialType],
      set: values
    })
  ]);

  if (profileUsername !== null) {
    await attachProfileUser(ctx, profileUsername, judge, now);
  }

  return { status: await getCredentialStatus(ctx), inserted: existing.length === 0 };
};

export const clearCredentials = async (
  ctx: CredentialDatabaseContext,
  provider: JudgeProvider,
) => {
  const removal = await ctx.database.db
    .delete(providerCredentials)
    .where(
      and(
        eq(providerCredentials.appUserId, ctx.appUserId),
        eq(providerCredentials.provider, provider),
        eq(providerCredentials.credentialType, credentialTypeFor(provider))
      )
    )
    .run();

  return { status: await getCredentialStatus(ctx), removed: removal.rowsAffected > 0 };
};
