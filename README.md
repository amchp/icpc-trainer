# ICPC Trainer

Local-first ICPC training app for tracking judge accounts, credentials, contests, problems, submissions, contest participation, contest discovery, and upsolving work.

The repository contains:

- React + Vite web app with Clerk authentication
- TanStack Router, Query, and Table
- Tailwind CSS 4 and shadcn-style UI primitives
- tRPC typed HTTP API
- Effect-backed backend services
- Drizzle ORM with libSQL/Turso
- Clerk-owned app users mapped to judge users marked as your profiles or friends

The **Animations** page (`/animations`) is a searchable library of 44 existing algorithm tools in 31 lesson groups. Resources, Learning Guides, and Animations are public: no sign-in or connected judge is required. Sign in only to save learning progress. Search in English or Spanish, open related tools together, or use presentation mode while teaching. Shared workspace links open each tool at its starting state. Full problem solutions remain in the Learning Guides.

## Open Source

ICPC Trainer is open source under the [MIT License](LICENSE). Contributions are accepted under the same license; see [CONTRIBUTING.md](CONTRIBUTING.md) for the development workflow and [SECURITY.md](SECURITY.md) for private vulnerability reporting.

The npm `private` flags in the workspace manifests are publish guards for the monorepo apps and internal packages. They do not restrict source-code use under the MIT License.

This project is not affiliated with ICPC, Codeforces, QOJ, or Clerk.

## Requirements

- Node `>=24 <26`
- pnpm `10.33.4`
- A Clerk development or test instance for local auth and e2e tests

## Setup

```bash
pnpm install
cp .env.example .env.local
```

Fill `.env.local` with Clerk test or development keys, `ICPC_TRAINER_CREDENTIAL_KEY`, and `TASK_TOKEN`. Do not commit real `.env` files.

`VITE_CLERK_PUBLISHABLE_KEY` and `CLERK_PUBLISHABLE_KEY` are both accepted for the public Clerk key; the value is intentionally available to the Vite frontend. `CLERK_SECRET_KEY` is a backend secret and is also required by the Playwright setup so it can create or reuse the e2e test user through Clerk's Backend API.

## Review practice code with an agent

Use the [ICPC review skill](.agents/skills/icpc-review/SKILL.md) to compare drafts, trace a bug and check your synced judge history. Both servers support [MCP 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning) and clients that still open with `initialize`. You can use either server independently.

### Connect to Trainer

Open **Judges → Show MCP connection**. Copy the URL into your MCP client's Streamable HTTP settings. Follow the browser sign-in and approve `practice_read` for a client you trust. Let the client manage its OAuth tokens. Never paste tokens or judge credentials into chat.

The hosted `judge_attempts` tool queries your current Trainer profiles each time. It returns handles, problem IDs and titles, verdicts and timestamps. Use `judge`, `profile` and `problem` to narrow the results, then follow `nextOffset` for more. Offsets must be multiples of 50. Results are ordered newest first, with up to 50 per page and 10,000 per filter. If `truncated` is true, narrow the filters. Results reflect the last judge sync. Pending attempts, undated summaries, friends, journal entries and credentials are excluded. This tool cannot submit solutions or trigger sync.

### Add local code and editor history

After `pnpm install`, run `pnpm --filter @icpc-trainer/review build`. Add the `.agents/skills/icpc-review` directory to your agent's skills if it cannot discover this checkout. Configure the local stdio server with a dedicated solutions directory. To compare VS Code saves, include the optional `--history` path. Pass the practice folder as opened in VS Code, including any symlink in its path. The server matches that path and the resolved root. Moved files and discarded saves may be missing. Check the warnings from `list_solutions` for unreadable folders.

Example configuration for a client that accepts `mcpServers`. Replace the URL and absolute paths with your own.

```json
{
  "mcpServers": {
    "icpc-trainer": {
      "type": "http",
      "url": "https://api.example.com/mcp"
    },
    "icpc-review": {
      "command": "node",
      "args": [
        "/path/to/icpc-trainer/packages/review/dist/index.js",
        "--practice", "/path/to/Practice",
        "--history", "/path/to/Code/User/History"
      ]
    }
  }
}
```

Try “Use $icpc-review to compare my latest saves for Pairs.cpp and show me the smallest input that exposes the bug.” A local review works without a submission or Trainer account.

The local server reads C, C++, Go, Java, Kotlin, Python and Rust files up to 128 KiB. It skips symlinks, hidden source paths and `node_modules`. It reads up to five tests from each of up to three matching Competitive Programming Helper files (128 KiB each). It never runs solutions or uploads files to Trainer. Your MCP client may send tool results to its model provider. Choose a local model for fully offline analysis.

### Enable the hosted server

The API serves the endpoint only when `ICPC_TRAINER_MCP_URL` and the Clerk secret and publishable keys are configured. Set the URL to the canonical public HTTPS API origin followed by `/mcp`. Local development can use `http://127.0.0.1:3774/mcp` with `pnpm dev`. Route `/mcp` and `/.well-known/oauth-protected-resource/mcp` to the API. Keep the public URL stable because it is the required token audience.

In [Clerk OAuth settings](https://clerk.com/docs/guides/ai/mcp/build-mcp-server), enable **Include Audience**. Create a custom scope named `practice_read` for reading synced submissions. Allow that scope for the intended OAuth applications. For clients that register themselves, enable the appropriate Clerk client registration method and include the scope in **Allowed scopes for dynamic clients**. Require user consent. The client must support OAuth with PKCE and send the exact MCP URL as the resource. To disconnect, remove the connection in the client and revoke its grant in Clerk. An issued JWT may remain valid until expiry.

The API accepts only OAuth access tokens for this resource and scope. Browser requests with an Origin must come from the API origin or a trusted origin in `CLERK_ALLOWED_ORIGINS`. Each API process allows 30 requests per signed-in user and 240 per immediate network peer in a rolling minute. A 429 response includes `Retry-After` in seconds. Request bodies are capped at 16 KiB and batches are rejected. Forwarded IP headers are ignored. Reverse proxies share the peer budget. For multiple replicas or shared ingress, enforce a deployment-wide limit at the gateway as well.

## Commands

```bash
pnpm typecheck
pnpm test
pnpm build
pnpm perf:check
pnpm dev
pnpm preview:local
pnpm dev:reset
pnpm catalog:sync
pnpm catalog:sync:task
pnpm test:e2e
```

`pnpm dev` starts the server on `http://127.0.0.1:3774` and the web app on Vite's local dev URL. The backend default is `http://127.0.0.1:3773` when run directly.

For an isolated preview, configure the local environment above and provide a sanitized read-only SQLite snapshot at `~/.cache/icpc-trainer/preview.sqlite`. Run `pnpm preview:local` in each worktree. It builds the server, creates or reuses the worktree's ignored `.local/preview.sqlite`, and prints the web and API URLs after checking both servers. It ignores hosted database settings and refuses saved judge credentials. If you have no snapshot, use the regular local development setup above.

Use `pnpm preview:local --fresh` for a new copy in a unique directory under `.local`. This preserves earlier experiments. Vite reloads web changes. Press Ctrl+C to stop both servers and rerun the command after server changes.

`pnpm catalog:sync` refreshes the shared Contest Finder catalog for all judges and imports regular Codeforces contest/problem rows. Run it from cron or your scheduler once per day so user-triggered friend submission syncs only update friend participation. Schedulers can also call `POST /internal/tasks/catalog-sync` with `Authorization: Bearer $TASK_TOKEN`.

For local historical re-syncs and offline rating comparisons, see [Contest standings replay](docs/standings-replay.md).

The daily QOJ import uses [QOJ’s contest list](https://qoj.ac/contests). Users can opt in to shared catalog imports when connecting QOJ. The job tries up to five opted-in sessions, newest first, and stops at the first successful import. With no eligible sessions it makes one anonymous request. A browser challenge, rate limit, or outage stops the import and preserves the previous catalog.

Personal syncs use only the current user's QOJ session. When QOJ explicitly rejects a saved login during a sync or catalog import, the app erases that session, disconnects QOJ, and asks its owner to reconnect with fresh cookies. Profiles and training history are preserved. Reconnecting requires a new opt-in for shared imports.

### LeetCode via CLIST

To include LeetCode in **Problems → Judge**, apply migrations through `0016_leetcode_judge` and set both `CLIST_USERNAME` and `CLIST_API_KEY` on the service running the catalog import. For the HTTP task these belong on the API server. Use a dedicated [CLIST v4 API](https://clist.by/api/v4/doc/) credential and follow [CLIST’s terms](https://clist.by/terms/). Omit both settings to skip the import. Keep one scheduled importer per key.

The first run and weekly reconciliations read the full catalog. At about 4,200 problems, allow at least four minutes for 42 pages spaced 6.1 seconds apart. Use `pnpm catalog:sync` directly if the HTTP timeout is too short. Daily runs check the newest IDs and expand to a full scan if the count doesn’t match. A failed import leaves the previous snapshot available. The Problems table combines LeetCode with Codeforces and QOJ. Use `/find-problems?judges=leetcode&status=all` for LeetCode alone. For LeetCode, **Solve %** shows the share of contest participants who solved the problem. Hover over a percentage to see both counts. A dash means CLIST has no usable contest counts. LeetCode uses the same review, progress and reset actions as the other judges. Solved problems take precedence and disable those controls.

Use **Find Problems → Tags** to search 37 shared Codeforces and LeetCode categories. The menu shows categories available for the selected judges. Searching for `dp` or `knapsack` finds **Dynamic Programming**. Selecting it includes the whole category across judges. Older links with recognized tags open their broader category. Multiple selections match any selected tag. For example, open `/find-problems?judges=leetcode&status=all&tags=Dynamic%20Programming`. Problems without a mapped topic still appear when the tag filter is clear.

The web app matches problems by slug against a public [LeetCode problem set](https://leetcode.com/problemset/) snapshot from January 1, 2027. CLIST refreshes leave this index intact. To refresh topics, run `node scripts/import-leetcode-topics.mjs <export.json>` with a complete array of LeetCode questions containing `titleSlug` and `topicTags[].name`. Review the generated [topic index](apps/web/src/leetcodeTopics.json) and deploy the updated web app. Only the slug and topic names are stored.

For automatic progress, first link LeetCode on CLIST. Then in **Judges → Connect judge → LeetCode · CLIST**, enter your personal CLIST username and API key and select **Connect and sync**. Trainer encrypts the key using `ICPC_TRAINER_CREDENTIAL_KEY` and reads the CLIST v4 problem list filtered to `resource=leetcode.com&system_solved=true`. It checks on connection, about every ten minutes while the signed-in app is visible, and on return when due. **Sync** allows a manual check after one minute. The server never requests LeetCode cookies or scrapes a progress page. No personal polling runs when Trainer is closed.

Connecting loads the complete CLIST solve list once. Each subsequent personal check makes at most one CLIST request for up to 100 problems. Trainer reuses the saved older entries when they account for the remaining total. Otherwise the next check resumes from the next page and Judges shows how many records remain. The last complete result stays visible. CLIST orders by problem ID, so changes deep in the list that cancel each other out in the total may go undetected.

Compare the synced list with [LeetCode Progress](https://leetcode.com/progress/). If it matches, choose **Looks good, finish setup**. Trainer saves the review for the current connection and opens **Find Problems**. You can reopen **Judges → Review solves** at any time. Reconnecting resets the review.

If CLIST misses problems, choose **Fix missing solves**. This opens the [manual import page](#import-solved-leetcode-problems-manually) with a link to the step-by-step guide. If the list contains someone else's solves, check the linked handle on CLIST first. Imports and CLIST solves appear once under LeetCode in Problems. Legacy user-created copies remain accessible under User Problems.

The [setup guides](apps/web/src/JudgeTutorialPage.tsx) for Codeforces, QOJ and LeetCode use [screenshots stored with the app](apps/web/public/tutorials/). Keep these images free of account details and credentials when updating the guides.

CLIST can be late or incomplete. If a solve is missing, refresh the linked LeetCode account on CLIST, then use **Sync**. Judges shows the last successful check and the number CLIST returned. The Completed filter includes both detected solves and manual completions. Neither creates dated submissions or leaderboard credit. A failed check retains prior results. A rejected key (HTTP 401) is erased. Disconnecting deletes the key and CLIST results while preserving manual imports and review statuses.

### Import solved LeetCode problems manually

You can do this with or without a CLIST account. Trainer records LeetCode progress for your account. Your solution code stays on LeetCode, and your leaderboard score stays the same.

Open the [import guide](http://127.0.0.1:5173/connect-judges/leetcode/import) or select **Fix missing solves** after connecting CLIST.

1. While signed in to LeetCode, open the [problem status JSON](https://leetcode.com/api/problems/all/) and click inside the text. Select all with Ctrl+A and copy with Ctrl+C. On Mac, use ⌘ instead of Ctrl. Keep the JSON private because it may contain account details.
2. Click the blue field in the [importer](http://127.0.0.1:5173/connect-judges/leetcode/import-solves) and paste with Ctrl+V or ⌘V. Trainer reads it locally and separates new solves from previous completions.
3. Compare the unique count with [LeetCode Progress](https://leetcode.com/progress/). If the list matches, select **Mark completed**. If solves are missing, check the account and copy the entire JSON again. LeetCode does not document this format, so availability and coverage may change.

Trainer sends confirmed problem identifiers in batches of up to 100, along with difficulty labels needed for default ratings. **Find Problems** opens once all batches are saved. If saving stops partway through, review the remaining matches and retry.

Trainer preserves saved ratings and uses the CLIST rating where available. If a problem has no rating, the import uses 400 for Easy, 1200 for Medium or unknown difficulty, and 2000 for Hard. A new CLIST rating supersedes the fallback on the next catalog refresh.

### How the Problems page loads

The authenticated `findProblems.snapshot` query accepts the last versions of the Codeforces catalog, its ratings and solve percentages, and the viewer’s progress. It returns only changed sections. Catalog order defines the positions in the statistics array and the personal bitsets. Changing the catalog invalidates both. The browser keeps one shared catalog and statistics record in IndexedDB. Private reviews, simulated contests, scoped QOJ rows and aggregate friend counts stay in the signed-in session. Cold visits can display bounded previews while the full snapshot loads.

Mapped submissions remain authoritative. Migration `0007_problem_progress` adds triggers that advance a handle’s revision on submission changes and invalidate versions on catalog, simulation and review changes. Sync caches the first attempt and first acceptance per mapped problem for changed handles. The API still sends attempted and solved bitsets to the browser. The first read upgrades older bitset caches from mapped submissions, and long histories are compressed. The API repairs missing or stale rows on demand, including after an interrupted sync or the initial migration. The revision check prevents an older rebuild from overwriting newer progress. This trades extra database writes during imports for fewer reads on visits. Date-filtered leaderboards still use submission history.

On **Problems**, select **Score** to rank rated problems for practice. Select a number to see the calculation. The private estimate replays the earliest qualifying Profile run per simulated contest using current problem ratings, with a five-hour window from the first mapped submission. Two different problems must have been attempted within the window. Official start times and solo or team participation are unavailable, so the estimate is provisional. Until a run qualifies, it uses the median rating of solved problems or 1200 for a new account. This does not update the Leaderboard or any stored rating.

Difficulty fit peaks 100 above the estimate. A Friends bonus rewards solves in the same problem’s contest, using each Friend’s own window. At least three Friends must qualify. Only aggregate counts and the viewer’s own runs enter the private snapshot. The Friends column still counts all Friends who solved the problem. Scores on completed problems use the current estimate. They can change as results sync.

**Upsolving** opens **Problems** with **Participated** selected and sorts by highest Score first. An unsolved problem with a recorded contest attempt can earn an extra `20 × timed solves / (teams + 4)` points. The comparison requires at least eight other teams in the same mode with the same final solve count. Skipped problems keep their usual Score. When multiple Profiles qualify, the largest matching group counts once. Regular Codeforces rounds only have a Friends comparison, so they do not earn this bonus.

Migration `0014_upsolving_comparisons` caches aggregate counts per account and contest. Opening a Codeforces Gym or QOJ contest review refreshes the counts. Each judge sync checks up to two eligible contests, prioritizing new or changed runs. A failed standings request keeps the previous counts. Loading Problems never fetches standings.

Deploy the migration and API before the web client. The previous overview queries remain available for older clients. Roll back the web client first if the API must be reverted. Keep the additive tables and triggers in place.

### Refreshing live contest history

The contest detail API checks the viewer's simulated Profiles on each request. It uses mapped submissions plus missing Codeforces feed entries. Regular standings omit virtual entries, so their clocks come from Codeforces submission authors. Gym uses signed standings. QOJ uses the viewer's session, saved contest duration, virtual start and timestamped submission feed. Profile snapshots supply progress only. The API reuses successful interactive timelines for up to 15 minutes per server, viewer and judge when their inputs still match.

Migration `0020_contest_submission_modes` adds supplemental evidence for older regular Codeforces attempts. After building the workspace, explicitly set `ICPC_TRAINER_DATABASE_URL` and, for a remote database, `ICPC_TRAINER_DATABASE_AUTH_TOKEN`. Start with a read-only preview.

```sh
pnpm --filter @icpc-trainer/server history:refresh --limit 10
pnpm --filter @icpc-trainer/server history:refresh --apply --limit 30
```

Both commands read public Codeforces submission pages, spaced at least 2.1 seconds apart. The default budget is 30 requests. Resume with `--after N` using the last completed handle's numeric `after` value from the **apply** run. A partially fetched handle restarts from page one. Increase the limit if a single handle exceeds it. Stop on a rate limit or outage and resume later. `remaining` counts unprocessed candidates and `unmatched` counts attempts without verified evidence among processed handles.

Only attempts already mapped to simulated Profile contests and relevant Friends are eligible. The job rechecks missing or 30-day-old evidence against the handle, submission, contest, problem and timestamp. Each handle's writes are atomic. Practice and out-of-competition submissions contribute to progress without adding official or virtual attempts. Conflicts, pending verdicts and unverifiable rows keep their previous data. The job does not change authenticated sync cursors, submissions, catalog rows or ratings. Use personal sync for Gym and QOJ. The separate [standings replay](docs/standings-replay.md) command is local only and does not populate live histories.

### Keeping Turso reads within budget

Check `turso plan show` for the organization's current limits and reset date. Use `turso db inspect icpc-trainer --queries` to identify high-read SQL. Check both before and after a large import. Treat the counters as diagnostics, since different tools can cover different time periods.

Migration `0019_history_read_budget` adds cache invalidation triggers. Use `INSERT ... ON CONFLICT DO UPDATE` for imports so both the old and new handle are invalidated when a row changes ownership. After significant data growth, recheck query plans on representative data. Hosted libSQL may reject `ANALYZE`, so do not rely on fresh planner statistics.

For a custom backfill, check `EXPLAIN QUERY PLAN` first. Start with the small input batch, for example `FROM json_each(?) j CROSS JOIN judge_submission_history h ON h.user_id = json_extract(j.value, '$.u') AND h.judge_id = json_extract(j.value, '$.id')`. Keep the judge, contest, timestamp and pending-verdict checks. A plan that loops over stored submissions before scanning the input can multiply reads by the batch size. Run the first batch on a local copy and verify the row count before increasing the batch size.

Each API process caches Codeforces pagination IDs and mapping status for up to 100,000 submission rows across handles. A repeated sync checks the handle's database token. Changes to history, submissions and contest state invalidate it even when written by another process. A cold or invalidated handle reloads its history. Pending verdicts and incomplete mappings still require work. This reduces repeat reads but cannot cap usage from other queries or external scripts.

### Before pushing training query changes

Run `pnpm check:training` to build the API, check the generated SQL and verify preview and full responses through the local HTTP server. These tests also run in CI via `pnpm test`. Hosted Turso rejects `ORDER BY` inside `json_group_array()` even when local libSQL accepts it. Sort the decoded arrays in the API.

For a hosted parser check, export `TURSO_CHECK_URL` and `TURSO_CHECK_AUTH_TOKEN` for a migrated Turso test database with a read-only token before running the same command. The test sends only `EXPLAIN QUERY PLAN` statements in a read-only batch. All setup and fixture writes stay in memory.

### Performance regression checks

`pnpm test` exercises the real local HTTP handler against a seeded in-memory database with 1,200 problems and a stubbed identity. It checks cold, cached and unchanged snapshots, preview and full row counts, compressed and decoded bytes, and libSQL calls and batch sizes. A separate 8,000-problem test counts rebuilt search rows after single-row edits. These tests need no production data or credentials.

The [snapshot performance test](packages/api/test/problemSnapshot.perf.test.ts) seeds 10,000 problems and 27,000 submissions in memory. It rejects submission history queries on repeat reads. After one warmup per path, the median of five progress refreshes must take less than 10% of the time for both full overview queries on the same runner. Unchanged version checks must take less than 2%. These budgets cover the API and local database only. To print the timings, run `pnpm --filter @icpc-trainer/api exec vitest run test/problemSnapshot.perf.test.ts --reporter verbose`.

After `pnpm build`, run `pnpm perf:check` to check the shell and seven routes. It follows each Vite entry’s static imports, counts shared assets once per cold route and measures JS and CSS served by the local preview server with Brotli requested. The limits exclude API responses, third-party scripts and assets loaded later by interactions. CI runs both checks. If a limit fails, compare the listed chunks or the offending response with the previous build before changing its budget.

### Railway deployment

For a Railway scheduled task service, use `pnpm catalog:sync:task`. Set `ICPC_TRAINER_API_URL` to the deployed API service URL and set `TASK_TOKEN` to the same secret configured on the API service. A 404 usually means `ICPC_TRAINER_API_URL` points at the web service, an old API deployment, or a URL that is not serving this backend.

On Railway, the API service reads Railway's `PORT` automatically and binds to `0.0.0.0`. Do not set `ICPC_TRAINER_HOST` or `ICPC_TRAINER_PORT` on Railway unless you intentionally want to override that behavior.

Run the compiled services directly from the repository root on Railway to avoid keeping package managers in memory. The API uses a smaller V8 young generation while leaving room for large catalog imports. Railway injects the runtime variables for both services.

| Service | Build command | Start command |
| --- | --- | --- |
| Server | `pnpm --filter @icpc-trainer/server build` | `node --max-semi-space-size=4 apps/server/dist/src/main.js` |
| Web | `pnpm --filter @icpc-trainer/web build` | `sh -c 'cd apps/web && exec node node_modules/vite/bin/vite.js preview --host 0.0.0.0 --port "$PORT" --strictPort'` |

### Optional product analytics

Signed-in users can opt in or out under **Judges → Optional usage analytics**. See the [PostHog setup and dashboard guide](posthog-setup-report.md) for deployment, privacy controls and feature adoption metrics.

### Railway database migrations

Remote Turso migrations run as an API-service pre-deploy command before Railway activates a new release. Set the API service's custom config path to `/apps/server/railway.json`. Do not use that config for the web or scheduled-task services.

The versioned pre-deploy command is:

```bash
pnpm --filter @icpc-trainer/server db:migrate:prod
```

The command applies every bundled Drizzle migration and then verifies the migration journal. Server startup and `GET /health` also reject a remote database whose latest applied migration is older than the release, preventing a schema-behind deployment from serving traffic. A database ahead of the application remains accepted so an additive release can be rolled back safely.

If an emergency manual migration is required, run the same command from a built checkout with the production `ICPC_TRAINER_DATABASE_URL` and `ICPC_TRAINER_DATABASE_AUTH_TOKEN` configured. The production command rejects missing credentials and local database URLs so it cannot silently migrate an ephemeral fallback database. Keep migrations backward-compatible with the immediately preceding application release. Never remove migration `0003_milky_gabe_jones` or drop `class_members` during an application rollback.

Migration `0006_profiles_and_incremental_submissions` adds submission history and converts roster roles from `team` to `profile`. Coordinate the API, web, and scheduled-task releases: older servers only recognize `team`, so they cannot read the converted profile memberships. This release requires a data rollback plan before reverting to an older server; accepting a newer schema alone does not make that rollback compatible.

For this migration, stop the previous API and scheduled-task writers before applying the migration, then activate the matching API, web, and task builds. If reverting, stop the new writers, run `UPDATE app_user_judge_users SET role = 'team' WHERE role = 'profile';`, and restore the previous builds together. Retain the additive submission-history table and migration journal. Before deploying the new builds again after that rollback, stop the old writers and explicitly run `UPDATE app_user_judge_users SET role = 'profile' WHERE role = 'team';`: the recorded migration will not run again automatically.

## Environment

```bash
ICPC_TRAINER_HOST=127.0.0.1
ICPC_TRAINER_PORT=3773
ICPC_TRAINER_DATABASE_URL=file:.local/icpc-trainer.sqlite
# ICPC_TRAINER_DATABASE_AUTH_TOKEN=
ICPC_TRAINER_CREDENTIAL_KEY=...
TASK_TOKEN=...
VITE_API_BASE_URL=http://127.0.0.1:3773

# ICPC_TRAINER_API_URL=https://your-api.up.railway.app

VITE_CLERK_PUBLISHABLE_KEY=pk_test_...
# or CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...
# CLERK_JWT_KEY=
# CLERK_ALLOWED_ORIGINS=http://127.0.0.1:5173

E2E_CLERK_USER_EMAIL=icpc-trainer-e2e+clerk_test@example.com
E2E_CLERK_USER_PASSWORD=ICPC-Trainer-E2E-Password-424242!

E2E_CODEFORCES_HANDLE=drew138
# E2E_CODEFORCES_API_KEY=
# E2E_CODEFORCES_API_SECRET=
```

`ICPC_TRAINER_DATABASE_URL` accepts local libSQL URLs such as `file:.local/icpc-trainer.sqlite` and `:memory:`, or remote Turso/libSQL URLs such as `libsql://...`. Local `file:` and `:memory:` databases auto-migrate on server startup. Remote Turso databases migrate through the Railway API service's pre-deploy command; direct server startup verifies readiness but does not alter a remote schema.

`ICPC_TRAINER_CREDENTIAL_KEY` is required for credential encryption and must come from `.env`; generate it with `openssl rand -base64 32`. `TASK_TOKEN` protects internal task endpoints and should be a separate high-entropy secret.

To use Turso Cloud:

```bash
export ICPC_TRAINER_DATABASE_URL=libsql://your-database.turso.io
export ICPC_TRAINER_DATABASE_AUTH_TOKEN=...
export ICPC_TRAINER_CREDENTIAL_KEY=...
export TASK_TOKEN=...
pnpm --filter @icpc-trainer/server... build
pnpm --filter @icpc-trainer/server db:migrate:prod
pnpm --filter @icpc-trainer/server dev
```

## Local Database Reset

If local database state is stale after schema changes, stop the dev server and run:

```bash
pnpm dev:reset
```

This deletes `apps/server/.local/icpc-trainer.sqlite`. Local app data and saved judge credentials will be removed.

## E2E Tests

`pnpm test:e2e` runs Playwright against a real Clerk instance. It loads root env files in this order when present: `.env.e2e.local`, `.env.e2e`, `.env.local`, `.env`.

Required for e2e:

- `CLERK_SECRET_KEY`
- `ICPC_TRAINER_CREDENTIAL_KEY`
- `VITE_CLERK_PUBLISHABLE_KEY` or `CLERK_PUBLISHABLE_KEY`

Optional:

- `E2E_CLERK_USER_EMAIL`
- `E2E_CLERK_USER_PASSWORD`
- `E2E_CODEFORCES_HANDLE` (defaults to `drew138`)
- `E2E_CODEFORCES_API_KEY`
- `E2E_CODEFORCES_API_SECRET`

The default e2e email uses the `+clerk_test` subaddress. The global setup creates the user if it does not already exist, signs in with Clerk's testing helpers, and stores auth state under `apps/web/playwright/.clerk/`.

The Codeforces sync e2e test is skipped unless `E2E_CODEFORCES_API_KEY` and `E2E_CODEFORCES_API_SECRET` are set. When enabled, it computes the expected live Codeforces totals for `E2E_CODEFORCES_HANDLE`, syncs that user, and checks that the Contests and Upsolving table counts match.

CI must provide the same Clerk and credential encryption secrets as protected secrets. The Playwright config starts the API on `127.0.0.1:43773` with an in-memory libSQL database and the web app on `127.0.0.1:5173`.

### Updating Gym and QOJ estimates

Contest sync computes the Wider estimate from raw solves, participants and stars. Four-star QOJ
uses the fixed calibration from nine matched contests. Three- and four-star training sets with
at least 50 participants can exceed the previous ceilings by up to 400 points. These are
estimates. Regular Codeforces catalog ratings and raw solve percentages remain independent.

For a one-time backfill, build the server and use the target database environment. Run
`node apps/server/scripts/trainingRatings.mjs preview` first. Replace `preview` with
`prepare .local/ratings.json` to save a new private before/after plan, then
`apply .local/ratings.json` to validate and write it in one transaction. Keep that file
outside version control. To undo this release, revert the estimator and use
`rollback .local/ratings.json` with the same script and original file. Stale plans fail
closed. A later import may require a fresh review. No scheduled task is required.
