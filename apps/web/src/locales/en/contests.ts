export const contests = {
  title: "Contest History",
  subtitle: "Review contests from your synced profiles",
  loadError: "Unable to load contests.",
  searchLabel: "Search contests",
  searchPlaceholder: "Search contests",
  contestCount_one: "contest",
  contestCount_other: "contests",
  empty: "No simulated contests yet. Select Sync to update your data.",
  noMatch: "No contests match the current filters.",
  openHistory: "Open history for {{name}}",
  verdict: { AC: "Accepted", WA: "Wrong answer", TLE: "Time limit exceeded", RTE: "Runtime error", MLE: "Memory limit exceeded" },
  columns: { contest: "Contest", actions: "Actions", judge: "Judge", solved: "Solved" }
} as const;
