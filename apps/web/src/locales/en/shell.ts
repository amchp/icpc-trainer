export const shell = {
  nav: {
    findProblems: "Find Problems",
    upsolving: "Upsolving",
    contests: "Contest History",
    contestFinder: "Find a Contest",
    resources: "Guides",
    animations: "Visualizations",
    playground: "Playground",
    team: "Team",
    friends: "Friends",
    judges: "Judges",
    leaderboard: "Leaderboard"
  },
  navDescriptions: {
    findProblems: "Problems matched to your team's level",
    upsolving: "Finish problems from contests you've done",
    contestFinder: "Contests your friends haven't spoiled",
    contests: "Every contest your team has simulated",
    resources: "Step-by-step roadmap of core topics",
    animations: "Interactive algorithm walkthroughs",
    playground: "Run code against a judge",
    team: "Manage your team roster",
    friends: "People whose contests guide your picks",
    leaderboard: "Rankings by problems solved"
  },
  groups: {
    practice: "Practice",
    learn: "Learn",
    community: "Community",
    me: "Me"
  },
  sections: {
    contestsLabel: "Contest tools",
    peopleLabel: "People",
    contestFinder: "Find a Contest",
    contests: "Contest History",
    team: "Team",
    friends: "Friends"
  },
  signIn: "Sign in",
  signInProgress: "Sign in to save your progress",
  sync: "Sync",
  primaryNavigation: "Primary",
  mobileNavigation: "Main",
  userMenu: {
    judges: "Judges",
    switchLanguage: "Cambiar a español"
  },
  palette: {
    open: "Search",
    label: "Search pages and guides",
    placeholder: "Jump to a page or guide…",
    empty: "No matches",
    guidesGroup: "Guides",
    accountGroup: "Account",
    navigateHint: "to navigate",
    selectHint: "to open",
    closeHint: "to close"
  },
  preparingSession: "Preparing your session...",
  loadingAccount: "Loading your account...",
  judgeNotConnectedTitle: "{{judge}} authentication is not connected",
  judgeNotConnectedDescription: "{{judge}} has simulated contests locally. Reconnect it from Judges to sync new data.",
  syncProgress: {
    regularCatalog: "Regular catalog sync",
    contests: "Contest sync",
    submissions: "User submission sync",
    step_one: "step",
    step_other: "steps",
    contest_one: "contest",
    contest_other: "contests",
    user_one: "user",
    user_other: "users",
    sync_one: "sync",
    sync_other: "syncs",
    left: "{{count}} {{unit}} left",
    error: "Could not sync {{judge}}",
    complete: "{{judge}} sync complete",
    completion: {
      contest_one: "{{value}} new/updated contest",
      contest_other: "{{value}} new/updated contests",
      problem_one: "{{value}} imported problem",
      problem_other: "{{value}} imported problems",
      inserted_one: "{{value}} new submission",
      inserted_other: "{{value}} new submissions",
      updated_one: "{{value}} updated submission",
      updated_other: "{{value}} updated submissions",
      contests: "Contests: {{value}}",
      problems: "Problems: {{value}}",
      submissions: "Submissions: {{inserted}}, {{updated}}",
      description: "{{contests}}. {{problems}}. {{submissions}}."
    }
  }
} as const;
