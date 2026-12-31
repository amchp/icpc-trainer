export const shell = {
  siteHelp: "Site help",
  feedback: {
    label: "Have feedback? Write to",
    subject: "ICPC Trainer feedback"
  },
  home: {
    title: "What would you like to do?",
    noJudgeSubtitle: "Connect a judge to sync your training, or start learning right away.",
    activitiesLabel: "Choose your next activity",
    loading: "Loading your options…",
    connectionError: "We couldn’t check your judge connections. Try again to see all your options. You can still connect a judge or learn.",
    activities: {
      findProblems: { title: "Find problems", description: "Find your next problem by difficulty, judge, or topic." },
      upsolving: { title: "Upsolving", description: "Finish unsolved problems from contests your profiles have simulated." },
      recentlySolved: { title: "Recently solved", description: "Review your latest solves and record what you learned." },
      findContest: { title: "Find contest", description: "Discover contests you haven’t done, using your friends’ participation." },
      learn: { title: "Learn", description: "Follow a learning guide or explore an algorithm visualization." },
      addProfiles: { title: "Add profiles", description: "Add your own judge handles to track solved problems and upsolving progress." },
      addFriends: { title: "Add friends", description: "Add friends’ judge handles to help you discover contests to practice." },
      connectJudge: { title: "Connect a judge", description: "Connect Codeforces or QOJ to sync your profiles and contest history." }
    }
  },
  nav: {
    revisits: "Problems to revisit",
    weakTopics: "Weak topics",
    findProblems: "Problems",
    upsolving: "Upsolving",
    contests: "Contests",
    recap: "Weekly recap",
    contestFinder: "Find a Contest",
    resources: "Guides",
    animations: "Visualizations",
    profiles: "Profiles",
    friends: "Friends",
    judges: "Judges",
    leaderboard: "Leaderboard"
  },
  navDescriptions: {
    revisits: "Recall hard solves from your journal",
    weakTopics: "See where you struggle and practice at your level",
    recap: "Review team submissions and compare weekly progress",
    findProblems: "Discover problems and continue upsolving",
    upsolving: "Finish problems from contests you've done",
    contestFinder: "Find contests you haven't done",
    contests: "Find contests and review your progress",
    resources: "Step-by-step roadmap of core topics",
    animations: "Interactive algorithm walkthroughs",
    profiles: "Manage your judge accounts",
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
    profiles: "Profiles",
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
    closeHint: "to close",
    guideStep: "Guide {{step}} of {{total}}",
    judgesDescription: "Connect Codeforces and QOJ accounts"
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
