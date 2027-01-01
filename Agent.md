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
