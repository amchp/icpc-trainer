# Keep judge fetching separate from catalog writes

Judge adapters fetch and normalize remote data. Codeforces joins its contest lists with the problem set before importing, so a regular round is written once. If the problem request fails, the previews still reach Contest Finder and the job reports the failure.

For contest-backed judges, send previews and bulk problems through `importContestCatalog` and individual fetches through `syncContest` in `apps/server/judges/sync/catalogImport.ts`. Both resolve contest IDs before preparing problem rows. Participation and submission sync may look up these IDs but must leave catalog creation to the importer.

`catalogStore.ts` owns database reads and writes for imports. It compares daily batches before sending writes and checks standings fields again at conflict time. Standings own participant counts, stars and solve percentages. The regular Codeforces problem set owns tags and published ratings. QOJ refreshes keep published Cup ratings. A refetch that leaves contest metadata unchanged preserves the contest timestamp, so it does not move the contest up in Upsolving even if individual problems changed.

LeetCode has no contest IDs in the shared catalog. Its adapter verifies the CLIST pages before publishing a single snapshot through the store. Personal solve imports and private problems remain separate from shared catalogs.
