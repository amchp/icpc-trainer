import { parseQojHistory, virtualStart, contestDurations } from "./qojHistory.js";
import { analyzeQoj } from "./qojTimeline.js";
import type { TimelineSubmission } from "@icpc-trainer/api";
import { AppUserIdTag, type CredentialStatusEventService, getQojCatalogSessions, getStoredQojCredentials } from "@icpc-trainer/api";
import { type DatabaseService, DatabaseServiceTag } from "@icpc-trainer/db";
import {
  FRIEND_SUBMISSION_SYNC_EVENT_TYPES,
  JUDGE_RESOURCES,
  JUDGES,
  JUDGE_REQUEST_ERROR_KINDS,
  type JudgeRequestErrorKind,
  SUBMISSION_STATUSES
} from "@icpc-trainer/shared";
import { Effect } from "effect";
import { Impit } from "impit";

import {
  type GetContestsOptions,
  type GetSubmissionsOptions,
  type Judge,
  type JudgeCredentialValidator,
  type JudgeAuthenticationInput,
  type JudgeContest,
  type JudgeError,
  type JudgePreviewContest,
  type JudgeSubmission,
  JudgeAPIError,
  JudgeCredentialError,
  JudgeNotFoundError,
  type JudgeUser,
  type Problem
} from "./judges.js";
import {
  upsertContestFinderCatalog
} from "./contestFinder/index.js";
import { createQojJudgeSync, syncQojContest } from "./sync/sync_qoj.js";
import { syncUserSubmissions } from "./sync/persistence.js";

const QOJ_BASE_URL = "https://qoj.ac";
const USER_AGENT = "icpc-trainer-v2-qoj-sync/1.0";
const REQUEST_TIMEOUT_MS = 60_000;
const OUTBOUND_INTERVAL_MS = 1_000;
const MAX_RETRY_ATTEMPTS = 3;

type QojRequestParam = string | number | boolean | undefined;

export interface QojPlaygroundClientOptions {
  readonly baseUrl?: string;
  readonly credentialEvents?: Pick<CredentialStatusEventService, "publish">;
}

type QojHttpResponse = {
  readonly status: number;
  readonly ok: boolean;
  readonly html: string;
  readonly challenged: boolean;
  readonly loginRedirect: boolean;
};

type QojContestProblem = {
  readonly id: string;
  readonly letter: string;
  readonly name: string;
  readonly solves: number;
};

type QojResultStats = {
  readonly participants: number;
  readonly solvesByLetter: ReadonlyMap<string, number>;
};

class QojRequestError extends Error {
  constructor(
    message: string,
    readonly kind: JudgeRequestErrorKind,
    readonly retryable = false
  ) {
    super(message);
    this.name = "QojRequestError";
  }
}

const toError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

const buildUrl = (
  path: string,
  params: Record<string, QojRequestParam> = {},
  baseUrl = QOJ_BASE_URL
): string => {
  const url = new URL(path, baseUrl);

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      url.searchParams.set(key, String(value));
    }
  }

  return url.toString();
};

const createQojRequester = (baseUrl: string, events: QojPlaygroundClientOptions["credentialEvents"]) => {
  let requestChain: Promise<void> = Promise.resolve();
  let nextAvailableAt = 0;

  return (path: string, params?: Record<string, QojRequestParam>): Effect.Effect<string, JudgeError, DatabaseServiceTag | AppUserIdTag> =>
    Effect.gen(function* () {
      const database = yield* DatabaseServiceTag;
      const appUserId = yield* AppUserIdTag;
      const run = async (): Promise<string> => {
        const auth = await getStoredQojCredentials({ database, appUserId });
        if (!auth.ok) throw new QojRequestError(auth.cause, JUDGE_REQUEST_ERROR_KINDS.Credential);

        for (let attempt = 0; ; attempt++) {
          const waitMs = nextAvailableAt - Date.now();
          if (waitMs > 0) await delay(waitMs);
          nextAvailableAt = Date.now() + OUTBOUND_INTERVAL_MS;

          try {
            return await fetchQojText(buildUrl(path, params, baseUrl), auth.credentials.cookieJar.trim());
          } catch (error) {
            if (error instanceof QojLoginRequiredError) await auth.invalidate(events);
            const normalized = toQojRequestError(error);
            if (!normalized.retryable || attempt + 1 >= MAX_RETRY_ATTEMPTS) throw normalized;
            nextAvailableAt = Math.max(nextAvailableAt, Date.now() + OUTBOUND_INTERVAL_MS * (attempt + 1));
          }
        }
      };

      return yield* Effect.tryPromise({
        try: () => {
          const scheduled = requestChain.then(run);
          requestChain = scheduled.then(() => undefined, () => undefined);
          return scheduled;
        },
        catch: (error) => toJudgeRequestError(toQojRequestError(error))
      });
    });
};

class QojLoginRequiredError extends QojRequestError {
  constructor() {
    super("QOJ login required. Paste a fresh QOJ cookie set from your browser.", JUDGE_REQUEST_ERROR_KINDS.Credential);
  }
}

const fetchQojText = async (
  url: string,
  cookieJar: string | undefined
): Promise<string> => {
  const response = await requestQojPage(url, cookieJar);
  checkQojLogin(response, cookieJar !== undefined);
  if (!response.ok) throw parseQojHttpError(response.status, response.html);
  return response.html;
};

const checkQojLogin = (response: QojHttpResponse, authenticated: boolean): void => {
  const { html } = response;
  // Browser challenges, permission errors, and temporary outages say nothing
  // about whether the user is still logged in.
  if (response.challenged || /<title>\s*(?:Just a moment|Attention Required! \| Cloudflare)/i.test(html)) {
    throw new QojRequestError(`QOJ returned a browser challenge (HTTP ${response.status}).`, JUDGE_REQUEST_ERROR_KINDS.Api);
  }
  const loginPage = (response.ok || response.status === 403) &&
    (isLoginRequiredPage(html) || (authenticated && hasSignedOutNavigation(html)));
  if (response.status === 401 || loginPage || response.loginRedirect) {
    throw new QojLoginRequiredError();
  }
};

let qojImpit: Impit | undefined;

const getQojImpit = (): Impit => {
  qojImpit ??= new Impit({
    browser: "chrome",
    timeout: REQUEST_TIMEOUT_MS
  });

  return qojImpit;
};

const isLiveQojUrl = (url: string): boolean => new URL(url).origin === QOJ_BASE_URL;

const requestQojPage = async (url: string, cookieJar?: string): Promise<QojHttpResponse> => {
  const headers = { "user-agent": USER_AGENT, ...(cookieJar ? { cookie: cookieJar } : {}) };
  // Never forward a saved session across a redirect.
  const response = isLiveQojUrl(url)
    ? await getQojImpit().fetch(url, { headers, redirect: "manual" })
    : await fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  const location = response.headers.get("location");
  const redirect = response.status >= 300 && response.status < 400 && location ? new URL(location, url) : null;
  return {
    status: response.status,
    ok: response.ok,
    challenged: response.headers.get("cf-mitigated") === "challenge",
    loginRedirect: redirect !== null && redirect.origin === new URL(url).origin && redirect.pathname === "/login",
    html: await response.text()
  };
};

const parseQojHttpError = (status: number, html: string): QojRequestError => {
  const text = cleanHtml(html).slice(0, 500);

  return new QojRequestError(
    text === "" ? `QOJ returned HTTP ${status} with an empty response body.` : `QOJ returned HTTP ${status}: ${text}`,
    JUDGE_REQUEST_ERROR_KINDS.Api,
    status >= 500
  );
};

const toQojRequestError = (error: unknown): QojRequestError => {
  if (error instanceof QojRequestError) {
    return error;
  }

  const normalized = toError(error);
  return new QojRequestError(normalized.message, JUDGE_REQUEST_ERROR_KINDS.Api, shouldRetryQojError(normalized));
};

const toJudgeRequestError = (error: QojRequestError): JudgeError =>
  error.kind === JUDGE_REQUEST_ERROR_KINDS.Credential
    ? new JudgeCredentialError({ judgeId: "qoj", cause: error.message })
    : new JudgeAPIError({ judgeId: "qoj", cause: error.message });

const normalizeContestId = (contestId: string): string =>
  contestId.trim().replace(/^https?:\/\/qoj\.ac\/contest\//i, "").replace(/\/.*$/, "");

const normalizeUserHandle = (handle: string): string => handle.trim();

const userHandleFromCookieJar = (cookieJar: string | undefined): string | undefined => {
  const match = cookieJar?.match(/(?:^|;\s*)uoj_username=([^;]+)/i);
  return match?.[1] === undefined ? undefined : decodeURIComponent(match[1]).trim();
};

const toPreviewContest = (judgeId: string, name: string): JudgePreviewContest => ({
  judgeId,
  name
});

const parseContestLinks = (html: string): ReadonlyArray<JudgePreviewContest> => {
  const contests = new Map<string, JudgePreviewContest>();
  const linkPattern = /<a\b[^>]*href=["'][^"']*\/contest\/(\d+)(?:[?#][^"']*)?["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;

  while ((match = linkPattern.exec(html)) !== null) {
    const [, judgeId, rawName] = match;
    const name = cleanHtml(rawName ?? "");

    if (judgeId !== undefined && name !== "" && !contests.has(judgeId)) {
      contests.set(judgeId, toPreviewContest(judgeId, name));
    }
  }

  return [...contests.values()];
};

const parseProfileContestList = (html: string): ReadonlyArray<JudgePreviewContest> => {
  const virtualSection = matchFirst(
    html,
    /Virtual Participations[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/i
  );

  return parseContestLinks(virtualSection === "" ? html : virtualSection);
};

const fetchContestCatalog = async (url: string, cookie?: string): Promise<ReadonlyArray<JudgePreviewContest>> => {
  const html = await fetchQojText(url, cookie);
  if (!/<title>\s*Contests\s*-\s*QOJ(?:\.ac)?\s*<\/title>/i.test(html) || !/<\/html>/i.test(html)) {
    throw new Error("Expected a complete QOJ contests page");
  }
  const tables = html.match(/<tbody\b[^>]*>[\s\S]*?<\/tbody>/gi) ?? [];
  const catalog = tables.join("\n");
  const contests = parseContestLinks(catalog);
  if (contests.length === 0) throw new Error("No QOJ contests found");
  const durations = contestDurations(catalog);
  return contests.map(contest => ({ ...contest, durationSeconds: durations.get(contest.judgeId) }));
};

const loadContestCatalog = (
  url: string,
  database: DatabaseService | undefined,
  events: QojPlaygroundClientOptions["credentialEvents"]
) => Effect.tryPromise({
  try: async () => {
    if (!database) return fetchContestCatalog(url);

    let rejected = 0;
    for await (const session of getQojCatalogSessions(database)) {
      try {
        return await fetchContestCatalog(url, session.credentials.cookieJar);
      } catch (error) {
        if (!(error instanceof QojLoginRequiredError)) throw error;
        await session.invalidate(events);
        rejected++;
        await delay(OUTBOUND_INTERVAL_MS);
      }
    }
    if (rejected) throw new Error("All attempted QOJ catalog sessions expired. Reconnect with fresh cookies.");
    return fetchContestCatalog(url);
  },
  catch: (error) => new JudgeAPIError({ judgeId: "qoj", cause: toError(error).message })
});

const parseContestName = (html: string): string => {
  const titleHeading = matchFirst(html, /<h1\b[^>]*>\s*<a\b[^>]*>([\s\S]*?)<\/a>\s*<\/h1>/i);
  if (titleHeading !== "") {
    return cleanHtml(titleHeading);
  }

  const title = matchFirst(html, /<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return cleanHtml(title)
    .replace(/\s*-\s*(?:Dashboard|Standings|Submissions)\s*-\s*Contest\s*-\s*QOJ(?:\.ac)?\s*$/i, "")
    .replace(/\s*[-|]\s*QOJ(?:\.ac)?\s*$/i, "")
    .trim();
};

const parseContestProblemRows = (html: string): ReadonlyArray<QojContestProblem> => {
  const problems = new Map<string, QojContestProblem>();
  const rows = html.match(/<tr\b[\s\S]*?<\/tr>/gi) ?? [];

  for (const [index, row] of rows.entries()) {
    const problemHref = matchFirst(row, /href=["'][^"']*\/problem\/(\d+)["']/i);
    const contestProblemHref = matchFirst(
      row,
      /href=["'][^"']*\/contest\/\d+\/problem\/([^"'#?]+)["']/i
    );
    const id = decodeURIComponent(contestProblemHref || problemHref).trim();

    if (id === "") {
      continue;
    }

    const linkText = matchFirst(
      row,
      /<a\b[^>]*href=["'][^"']*(?:\/contest\/\d+\/problem\/[^"']+|\/problem\/\d+)["'][^>]*>([\s\S]*?)<\/a>/i
    );
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) =>
      cleanHtml(cell[1] ?? "")
    );
    const letter = normalizeProblemLetter(cells[0] ?? "", index);
    const name = cleanHtml(
      linkText || cells.find((cell) => /\S/.test(cell) && !/^\d+$/.test(cell)) || id
    );
    const solves = parseInteger(cells.find((cell) => /^\d+\s*$/.test(cell)) ?? "0");

    problems.set(id, { id, letter, name, solves });
  }

  return [...problems.values()];
};

const toProblem = (
  contestId: string,
  problem: QojContestProblem,
  resultStats?: QojResultStats
): Problem => ({
  judgeId: problem.id,
  name: problem.name.startsWith(`${problem.letter}. `)
    ? problem.name
    : `${problem.letter}. ${problem.name}`,
  solves: resultStats?.solvesByLetter.get(problem.letter) ?? problem.solves,
  link: `${QOJ_BASE_URL}/contest/${encodeURIComponent(contestId)}/problem/${encodeURIComponent(
    problem.id
  )}`
});

const toContest = (
  contestId: string,
  contestHtml: string,
  resultHtml?: string
): JudgeContest => {
  const resultStats = resultHtml === undefined ? undefined : parseResultStats(resultHtml);
  const contestProblems = parseContestProblemRows(contestHtml);
  const name = parseContestName(contestHtml);

  return {
    judgeId: contestId,
    name,
    participants: resultStats?.participants ?? parseParticipants(contestHtml),
    problems: contestProblems.map((problem) =>
      toProblem(contestId, problem, resultStats)
    ),
    stars: estimateStarsFromContestName(name)
  };
};

const parseParticipants = (html: string): number =>
  parseInteger(matchFirst(html, /(\d+)\s+participants?/i));

const normalizeProblemLetter = (value: string, position: number): string => {
  const match = value.match(/[A-Z]{1,3}/i);

  if (match?.[0] !== undefined) {
    return match[0].toUpperCase();
  }

  return String.fromCodePoint("A".codePointAt(0)! + position);
};

const findResultId = (html: string, contestId: string): string => {
  const linkedResultId = matchFirst(html, /href=["'][^"']*\/results\/(QOJ\d+)(?:\/|["'#?])/i);
  return linkedResultId === "" ? `QOJ${contestId}` : linkedResultId.toUpperCase();
};

const parseResultStats = (html: string): QojResultStats => {
  const participantRows = (html.match(/<tr\b[^>]*>\s*<td\b[^>]*>\s*(?:<[^>]+>\s*)*\d+\s*(?:<\/[^>]+>\s*)*<\/td>/gi) ?? [])
    .length;
  const explicitParticipants = parseParticipants(html);
  const solvesByLetter = new Map<string, number>();
  const rows = html.match(/<tr\b[\s\S]*?<\/tr>/gi) ?? [];

  for (const [index, row] of rows.entries()) {
    if (/data-qoj-result-problem-row/i.test(row)) {
      const letter = normalizeProblemLetter(
        matchFirst(row, /data-letter=["']([^"']+)["']/i) || cleanHtml(row),
        index
      );
      const accepted = parseInteger(
        matchFirst(row, /data-accepted=["']([^"']+)["']/i) ||
          matchFirst(row, /class=["'][^"']*\baccepted\b[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i)
      );

      if (accepted > 0) {
        solvesByLetter.set(letter, accepted);
      }
    }

    for (const header of row.match(/<th\b[\s\S]*?<\/th>/gi) ?? []) {
      const parsedHeader = parseStandingsHeader(cleanHtml(header));

      if (parsedHeader !== undefined) {
        solvesByLetter.set(parsedHeader.letter, parsedHeader.accepted);
      }
    }
  }

  return {
    participants: explicitParticipants || participantRows,
    solvesByLetter
  };
};

const estimateStarsFromContestName = (name: string): number =>
  /\bworld\s+finals\b/i.test(name) ? 5 : 4;

const parseStandingsHeader = (
  value: string
): { readonly letter: string; readonly accepted: number } | undefined => {
  const match = value.replace(/\s+/g, "").match(/^([A-Z]{1,3})(\d+)\/\d+$/i);

  if (match?.[1] === undefined || match[2] === undefined) {
    return undefined;
  }

  return {
    letter: match[1].toUpperCase(),
    accepted: Number.parseInt(match[2], 10)
  };
};

const parseProblemLinksInSection = (html: string, headingPattern: RegExp): ReadonlyArray<{
  readonly id: string;
  readonly name: string;
}> => {
  const heading = headingPattern.source;
  const source = matchFirst(
    html,
    new RegExp(`${heading}[\\s\\S]*?<p\\b[^>]*>([\\s\\S]*?)<\\/p>`, "i")
  );
  const problems = new Map<string, { readonly id: string; readonly name: string }>();
  const linkPattern = /<a\b[^>]*href=["'][^"']*\/problem\/(\d+)(?:[?#][^"']*)?["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;

  while ((match = linkPattern.exec(source)) !== null) {
    const [, id, rawName] = match;
    const name = cleanHtml(rawName ?? "");

    if (id !== undefined && !problems.has(id)) {
      problems.set(id, { id, name: name || id });
    }
  }

  return [...problems.values()];
};

const parseProfileSubmissions = (html: string): ReadonlyArray<JudgeSubmission> => {
  const acceptedProblems = parseProblemLinksInSection(html, /Accepted problems/i);
  const triedProblems = parseProblemLinksInSection(html, /Tried problems/i);
  const acceptedProblemIds = new Set(acceptedProblems.map((problem) => problem.id));
  const submissions: JudgeSubmission[] = [];

  for (const problem of acceptedProblems) {
    submissions.push({
      judgeId: `profile-ac-${problem.id}`,
      judgeProblemId: problem.id,
      problemName: problem.name,
      verdict: SUBMISSION_STATUSES.AC,
      submittedAt: new Date(0)
    });
  }

  for (const problem of triedProblems) {
    if (acceptedProblemIds.has(problem.id)) {
      continue;
    }

    submissions.push({
      judgeId: `profile-tried-${problem.id}`,
      judgeProblemId: problem.id,
      problemName: problem.name,
      verdict: SUBMISSION_STATUSES.WA,
      submittedAt: new Date(0)
    });
  }

  return submissions;
};

const shouldRetryQojError = (error: Error): boolean =>
  /HTTP 5\d\d|timed out|fetch failed|network/i.test(error.message);

const matchFirst = (value: string, pattern: RegExp): string => pattern.exec(value)?.[1] ?? "";

const parseInteger = (value: string): number => {
  const parsed = Number.parseInt(value.replace(/[^\d-]/g, ""), 10);
  return Number.isFinite(parsed) ? parsed : 0;
};

const cleanHtml = (value: string): string =>
  decodeHtmlEntities(
    value
      .replace(/<script\b[\s\S]*?<\/script>/gi, "")
      .replace(/<style\b[\s\S]*?<\/style>/gi, "")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();

const decodeHtmlEntities = (value: string): string => {
  const namedEntities: Record<string, string> = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    nbsp: " ",
    quot: '"'
  };

  return value.replace(/&(#x?[\da-f]+|[a-z]+);/gi, (entity, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      return String.fromCodePoint(Number.parseInt(body.slice(2), 16));
    }

    if (body.startsWith("#")) {
      return String.fromCodePoint(Number.parseInt(body.slice(1), 10));
    }

    return namedEntities[body.toLowerCase()] ?? entity;
  });
};

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const qojContestLink = (contestJudgeId: string): string =>
  `${QOJ_BASE_URL}/contest/${encodeURIComponent(contestJudgeId)}`;

const withQojContestLink = (contest: JudgePreviewContest): JudgePreviewContest => ({
  ...contest,
  link: qojContestLink(contest.judgeId)
});

const validateQojAuthentication = (
  input: JudgeAuthenticationInput,
  baseUrl = QOJ_BASE_URL
): Effect.Effect<void, JudgeError> => {
  if (input.provider !== "qoj") {
    return Effect.fail(new JudgeCredentialError({
      judgeId: "qoj",
      cause: "QOJ authentication input is required."
    }));
  }

  const cookieJar = input.qoj.cookieJar.trim();
  const handle = input.providerUserKey?.trim() || userHandleFromCookieJar(cookieJar);

  if (handle === undefined || handle === "") {
    return Effect.fail(new JudgeCredentialError({
      judgeId: "qoj",
      cause: "QOJ profile handle is required."
    }));
  }

  return Effect.tryPromise({
    try: () => fetchQojText(
      buildUrl(`/user/profile/${encodeURIComponent(handle)}`, {}, baseUrl),
      cookieJar === "" ? undefined : cookieJar
    ),
    catch: (error) => toJudgeRequestError(toQojRequestError(error))
  }).pipe(
    Effect.flatMap((html) => {
      if (isMissingPage(html)) {
        return Effect.fail(new JudgeNotFoundError({ resource: JUDGE_RESOURCES.User, judgeId: handle }));
      }

      return Effect.void;
    })
  );
};

export const makeQojPlaygroundClient = (
  baseUrlOrOptions: string | QojPlaygroundClientOptions = QOJ_BASE_URL
) => {
  const options = typeof baseUrlOrOptions === "string" ? { baseUrl: baseUrlOrOptions } : baseUrlOrOptions;
  const baseUrl = options.baseUrl ?? QOJ_BASE_URL;
  const requestQoj = createQojRequester(baseUrl, options.credentialEvents);
  const requestProfile = (
    options?: GetContestsOptions | GetSubmissionsOptions
  ): Effect.Effect<string, JudgeError, DatabaseServiceTag | AppUserIdTag> =>
    Effect.gen(function* () {
      if (options?.userHandle !== undefined && options.userHandle.trim() !== "") {
        return yield* requestQoj(`/user/profile/${encodeURIComponent(normalizeUserHandle(options.userHandle))}`);
      }

      const database = yield* DatabaseServiceTag;
      const appUserId = yield* AppUserIdTag;
      const auth = yield* Effect.promise(() => getStoredQojCredentials({ database, appUserId }));
      const handle = auth.ok ? userHandleFromCookieJar(auth.credentials.cookieJar) : undefined;

      if (handle === undefined || handle === "") {
        return yield* Effect.fail(new JudgeCredentialError({
          judgeId: "qoj",
          cause: "QOJ profile handle is required."
        }));
      }

      return yield* requestQoj(`/user/profile/${encodeURIComponent(handle)}`);
    });
  const getContestCatalog = (database?: DatabaseService): Effect.Effect<ReadonlyArray<JudgePreviewContest>, JudgeError> =>
    loadContestCatalog(buildUrl("/contests", { locale: "en" }, baseUrl), database, options.credentialEvents);

  return {
    getContestCatalog,

    timeline: ({ contestId, profiles, submissions, qojTasks = [] }: {
      contestId: string; profiles: string[]; submissions: TimelineSubmission[];
      qojTasks?: { id: string; name: string; link: string }[];
    }) => Effect.gen(function* () {
      const board = yield* requestQoj(`/contest/${contestId}/standings`, { locale: "en" });
      const catalog = yield* requestQoj("/contests", { locale: "en" });
      const duration = contestDurations(catalog).get(contestId);
      if (!duration) return { state: "totals" } as const;
      const starts = [];
      for (const handle of profiles) {
        const page = yield* requestQoj(`/user/profile/${encodeURIComponent(handle)}`, { locale: "en" });
        starts.push({ handle, start: virtualStart(page, contestId) });
      }
      return analyzeQoj(board, contestId, duration, starts, qojTasks, submissions);
    }),

    history: (handle: string, known: Set<string>) => Effect.gen(function* () {
      const records = new Map<string, JudgeSubmission>();
      const seen = new Set<string>();
      for (let page = 1; ; page++) {
        const html = yield* requestQoj("/submissions", { submitter: handle, page, locale: "en" });
        const batch = yield* Effect.try({
          try: () => parseQojHistory(html, handle, page),
          catch: () => new JudgeAPIError({ judgeId: "qoj", cause: "Unexpected submission history" })
        });
        for (const item of batch.records) records.set(item.judgeId, item);
        if (!batch.more || batch.ids.some(id => known.has(id))) return [...records.values()];
        if (page >= 500 || batch.ids.every(id => seen.has(id))) {
          return yield* Effect.fail(new JudgeAPIError({ judgeId: "qoj", cause: "Incomplete QOJ submission history" }));
        }
        for (const id of batch.ids) seen.add(id);
      }
    }),

    getContests: (options?: GetContestsOptions) =>
      options?.userHandle !== undefined && options.userHandle.trim() !== ""
        ? requestProfile(options).pipe(Effect.map(parseProfileContestList))
        : getContestCatalog(),

    getContest: (contestId: string) => {
      const normalizedContestId = normalizeContestId(contestId);

      return requestQoj(`/contest/${encodeURIComponent(normalizedContestId)}`).pipe(
        Effect.flatMap((contestHtml) => {
          const resultId = findResultId(contestHtml, normalizedContestId);

          return requestQoj(`/results/${encodeURIComponent(resultId)}`).pipe(
            Effect.catchAll(error => error._tag === "JudgeCredentialError" ? Effect.fail(error) : Effect.succeed(undefined)),
            Effect.map((resultHtml) => toContest(normalizedContestId, contestHtml, resultHtml))
          );
        }),
        Effect.flatMap((contest) =>
          contest.name === ""
            ? Effect.fail(new JudgeNotFoundError({ resource: JUDGE_RESOURCES.Contest, judgeId: normalizedContestId }))
            : Effect.succeed(contest)
        )
      );
    },

    getUser: (handle: string) => {
      const normalizedHandle = normalizeUserHandle(handle);

      if (normalizedHandle === "") {
        return Effect.fail(
          new JudgeAPIError({ judgeId: "qoj", cause: "QOJ user handle is empty" })
        ) as Effect.Effect<JudgeUser, JudgeAPIError>;
      }

      return requestQoj(`/user/profile/${encodeURIComponent(normalizedHandle)}`).pipe(
        Effect.flatMap(
          (html): Effect.Effect<JudgeUser, JudgeNotFoundError> => {
            if (isMissingPage(html)) {
              return Effect.fail(
                new JudgeNotFoundError({ resource: JUDGE_RESOURCES.User, judgeId: normalizedHandle })
              );
            }

            return Effect.succeed({ handle: normalizedHandle });
          }
        )
      );
    },

    getSubmissions: (options?: GetSubmissionsOptions) => {
      if (options?.userHandle === undefined || options.userHandle.trim() === "") {
        return Effect.succeed([]);
      }

      return requestProfile(options).pipe(Effect.map(parseProfileSubmissions));
    },
  };
};

type Client = ReturnType<typeof makeQojPlaygroundClient>;
export type QojPlaygroundClient = Omit<Client, "timeline" | "history"> & Partial<Pick<Client, "history">>;

export const makeQojCredentialValidator = (baseUrl = QOJ_BASE_URL): JudgeCredentialValidator => ({
  validateAuthentication: (input) => validateQojAuthentication(input, baseUrl)
});

export const syncQojContestFinderCatalog = (
  database: DatabaseService,
  client: QojPlaygroundClient
): ReturnType<Judge["syncContestFinderCatalog"]> => Effect.gen(function* () {
  const catalog = (yield* client.getContestCatalog(database)).map(withQojContestLink);
  const contestsUpserted = yield* upsertContestFinderCatalog(
    database,
    "qoj",
    JUDGES.Qoj,
    catalog
  ).pipe(
    Effect.mapError((error) => new JudgeAPIError({ judgeId: "qoj", cause: error }))
  );

  return {
    contestsUpserted,
    regularContestsImported: 0,
    regularProblemsImported: 0
  };
});

export const makeQojJudge = (
  database: DatabaseService,
  baseUrlOrOptions: string | QojPlaygroundClientOptions = QOJ_BASE_URL
): Judge => {
  const client = makeQojPlaygroundClient(baseUrlOrOptions);

  return {
    syncFriendSubmissions: (input) => Effect.gen(function* () {
      const emit = input.emit ?? (() => Effect.void);
      const stepsTotal = input.friends.length;
      let stepsDone = 0;

      yield* emit({
        type: FRIEND_SUBMISSION_SYNC_EVENT_TYPES.Started,
        provider: "qoj",
        stepsTotal,
        stepsLeft: stepsTotal
      });
      let friendsProcessed = 0;

      yield* emit({
        type: FRIEND_SUBMISSION_SYNC_EVENT_TYPES.FriendsSyncing,
        provider: "qoj",
        friendsTotal: input.friends.length,
        stepsTotal,
        stepsLeft: stepsTotal - stepsDone
      });
      for (const friend of input.friends) {
        yield* emit({
          type: FRIEND_SUBMISSION_SYNC_EVENT_TYPES.FriendSyncing,
          provider: "qoj",
          userHandle: friend.username,
          friendIndex: friendsProcessed + 1,
          friendsTotal: input.friends.length,
          stepsTotal,
          stepsLeft: stepsTotal - stepsDone
        });
        const submissions = yield* client.getSubmissions({ userHandle: friend.username });
        yield* syncUserSubmissions(database, "qoj", JUDGES.Qoj, friend, {
          queueMissingSubmissions: false,
          userSubmissions: submissions
        }).pipe(
          Effect.mapError((error) => new JudgeAPIError({ judgeId: friend.username, cause: error }))
        );
        friendsProcessed += 1;
        stepsDone += 1;
        yield* emit({
          type: FRIEND_SUBMISSION_SYNC_EVENT_TYPES.FriendSynced,
          provider: "qoj",
          userHandle: friend.username,
          friendIndex: friendsProcessed,
          friendsTotal: input.friends.length,
          friendsProcessed: 1,
          stepsTotal,
          stepsLeft: stepsTotal - stepsDone
        });
      }

      return {
        friendsProcessed
      };
    }),

    syncContestFinderCatalog: () => syncQojContestFinderCatalog(database, client),

    refetchContest: (input) =>
      syncQojContest(database, input.provider, client, input.contestJudgeId).pipe(
        Effect.asVoid
      ),

    sync: (input) => createQojJudgeSync(database, input, client)
  };
};

const isMissingPage = (html: string): boolean =>
  /\b(?:not found|no such user|404)\b/i.test(cleanHtml(html));

const hasSignedOutNavigation = (html: string): boolean => {
  const navigation = html.match(/<ul\b[^>]*class=["'][^"']*\bnav-pills\b[^"']*["'][^>]*>[\s\S]*?<\/ul>/i)?.[0];
  return !!navigation && /href=["'](?:(?:https:)?\/\/qoj\.ac)?\/login(?:[?"'])/i.test(navigation);
};

const isLoginRequiredPage = (html: string): boolean => {
  return (
    /<title>\s*(?:login(?: required)?|sign in)(?:\s*-\s*QOJ(?:\.ac)?)?\s*<\/title>/i.test(html) ||
    /<form\b[^>]*action=["'][^"']*login[^"']*["'][\s\S]*<input\b[^>]*(?:type|name)=["'][^"']*password/i.test(html)
  );
};
