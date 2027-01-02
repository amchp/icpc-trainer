1. Explain the feature in one short paragraph.
   - Use the local data and read budget below for every preview.
2. **Frontend** — present 10 interactive designs in a single HTML page using your real account data.
3. **Backend** — present 10 implementation options with their trade-offs.
4. **Database** — compare different approaches and their impact on your existing data.
5. Wait for your feedback so you can select and combine ideas.
6. Implement and test your chosen solution.
7. Launch localhost with the private copy as shown below for you to review and request improvements.
8. Wait for your next instructions.

## Local data and read budget

Use the shared read-only snapshot at `~/.cache/icpc-trainer/preview.sqlite`. Keep the account details, local database and private evidence out of Git. The preview account comes from `git config --local --get icpcTrainer.previewEmail`.

**Use my real local data by default. Spend zero Turso reads or writes on previews, tests and local diagnostics.** A new worktree, missing data, a stale snapshot or a browser reload never triggers a production fetch. Report the latest relevant record and any gaps. For hosted investigations, inspect query plans locally, estimate rows scanned and propose a bounded sample. Stay within the authorized scope and budget. If the cost is unknown or exceeds the budget, get agreement first.

Use a separate writable copy per worktree for localhost, experiments and migrations. From the repo root, create it only if absent. Verify an existing copy belongs to this worktree before reuse. If any check fails, stop before launch. Never overwrite an experiment or fall back to a hosted database.

```sh
(
  set -eu
  umask 077
  test ! -L .local && test ! -L .local/preview.sqlite || exit 1
  git check-ignore -q .local/preview.sqlite
  mkdir -p .local
  if [ ! -e .local/preview.sqlite ]; then
    sqlite3 -readonly "$HOME/.cache/icpc-trainer/preview.sqlite" "VACUUM INTO '.local/preview.sqlite'"
  fi
  test -s .local/preview.sqlite
  test "$(sqlite3 -readonly .local/preview.sqlite '
    SELECT NOT EXISTS (SELECT 1 FROM provider_credentials)
       AND NOT EXISTS (SELECT 1 FROM leetcode_progress WHERE encrypted_key IS NOT NULL)
  ')" = 1
)
```

## Manual local sync and refresh

When I explicitly ask to **sync my judges locally** or **refresh my local data**, sync the named judges once, or all my linked judges if unspecified. Start from the shared snapshot. Never sync from an experiment or write to production. For app-only data such as reviews, fetch only explicitly requested changes under the read budget above.

1. **Identify my account.** Verify the configured email against my Clerk identity and linked profiles. Local and production IDs can differ. Stop on a missing or ambiguous match.
2. **Use my saved judge login.** Prefer an existing secure local credential. Otherwise my manual request authorizes one read-only indexed account lookup by verified Clerk ID and one exact credential lookup per requested judge. Check the plans locally first. Avoid scanning by email. Use the full unique key on `provider_credentials` for Codeforces and QOJ, or the account primary key on `leetcode_progress` for personal CLIST access. Stop if the lookup needs a broader read or access is unavailable.
3. **Sync locally.** Use the app's credential handling in a trusted, isolated process with authorized access to `ICPC_TRAINER_CREDENTIAL_KEY`. Keep secrets in memory only. Never dump environment variables or expose credentials to a branch, browser, logs, chat or Git. Bind all judge clients and writes to a disposable in-memory copy of the snapshot. Run `createJudgeSyncService(...).sync({ appUserId, provider })` for Codeforces or QOJ and `leetcode.sync({ manual: true })` for CLIST. Wait for completion and check errors. These calls contact the judges directly.
4. **Publish a clean snapshot.** Exclude credentials and other accounts before writing a new private file alongside the shared snapshot. Check SQLite integrity, foreign keys, account scope, zero saved credentials, record counts and latest timestamps per judge. On partial results, unexpected losses or a concurrent refresh, keep the previous snapshot. Otherwise make the new file read-only and replace the shared snapshot atomically. Discard transient secrets on every exit.
5. **Show the result.** Use a fresh writable copy for the requesting preview. If a worktree copy already exists, give the new copy a unique filename and update the launch path below. Leave other worktrees alone. Report changes, gaps and any hosted reads, distinguishing estimates from measured usage.

## Local checks and preview

Clear `TURSO_CHECK_URL` and `TURSO_CHECK_AUTH_TOKEN` before tests so the optional hosted parser check stays off. Use `pnpm check:training` for training query budgets and `pnpm perf:check` after a build for startup performance. Compare cold, warm and refresh runs on the same data. Check completeness alongside timing, request counts and rows read where available.

For a UI preview, use two free loopback ports. Change the example pair together if occupied. Run from the repo root with the project's local development environment configured. The default `pnpm dev` pins the API port.

```sh
(
  set -eu
  test ! -L .local
  test ! -L .local/preview.sqlite
  test -s .local/preview.sqlite
  export ICPC_TRAINER_PORT=3775 WEB_PORT=5174
  export ICPC_TRAINER_HOST=127.0.0.1
  export ICPC_TRAINER_DATABASE_URL="file:$PWD/.local/preview.sqlite"
  export ICPC_TRAINER_DATABASE_AUTH_TOKEN=""
  export VITE_API_BASE_URL="http://127.0.0.1:$ICPC_TRAINER_PORT"
  pnpm exec concurrently -k -n api,web 'pnpm dev:server' \
    'pnpm --filter @icpc-trainer/web exec vite --host 127.0.0.1 --port "$WEB_PORT" --strictPort'
)
```

- Check `/health` on the API port directly. Confirm the listening processes belong to this checkout, the server opened the private SQLite copy and the page uses that API. Avoid reusing unrelated processes.

## Full send

When I explicitly say **Full send**, follow [TStack's Full Send workflow](https://github.com/t3dotgg/tstack/blob/main/skills/full-send/SKILL.md) through merge, even if the skill is missing locally.

1. Finish and commit the agreed changes, rebase onto the latest `origin/main`, verify the result, push, and open or update the PR.
2. In T3, watch the PR with `until: "merged"`. Address CI failures and review feedback. Recheck the latest commit after every push.
3. Once the branch is current, `verify` passes, reviews are resolved, and GitHub permits the merge, squash-merge the verified commit without bypassing protections. If blocked, explain why and leave the thread open.
4. Confirm GitHub shows the PR as merged, stop watching, report the PR link, merge commit and checks, and automatically settle this thread with `t3_thread_organize`.
