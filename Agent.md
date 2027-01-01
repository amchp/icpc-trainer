1. Explain the feature in one short paragraph.
   - Reuse the shared, read-only training snapshot at `~/.cache/icpc-trainer/preview.sqlite` across worktrees. It covers the account's profiles and submissions. Fetch only missing or stale data for the email from `git config --local --get icpcTrainer.previewEmail`. Exclude credentials and other accounts. Validate updates before replacing the snapshot atomically.
   - Use a separate writable copy for experiments, migrations, and localhost. Create it once per worktree from the repo root.

     ```sh
     (umask 077; mkdir -p .local && sqlite3 -readonly "$HOME/.cache/icpc-trainer/preview.sqlite" "VACUUM INTO '.local/preview.sqlite'")
     ```
2. **Frontend** — present 10 interactive designs in a single HTML page using your real account data.
3. **Backend** — present 10 implementation options with their trade-offs.
4. **Database** — compare different approaches and their impact on your existing data.
5. Wait for your feedback so you can select and combine ideas.
6. Implement and test your chosen solution.
7. Launch localhost with `ICPC_TRAINER_DATABASE_URL="file:$PWD/.local/preview.sqlite" pnpm dev` for you to review and request improvements.
8. Wait for your next instructions.

## Full send

When I explicitly say **Full send**, follow [TStack's Full Send workflow](https://github.com/t3dotgg/tstack/blob/main/skills/full-send/SKILL.md) through merge, even if the skill is missing locally.

1. Finish and commit the agreed changes, rebase onto the latest `origin/main`, verify the result, push, and open or update the PR.
2. In T3, watch the PR with `until: "merged"`. Address CI failures and review feedback. Recheck the latest commit after every push.
3. Once the branch is current, `verify` passes, reviews are resolved, and GitHub permits the merge, squash-merge the verified commit without bypassing protections. If blocked, explain why and leave the thread open.
4. Confirm GitHub shows the PR as merged, stop watching, report the PR link, merge commit and checks, and automatically settle this thread with `t3_thread_organize`.
