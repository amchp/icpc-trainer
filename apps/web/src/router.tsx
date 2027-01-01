import { useFeatureView, type Feature } from "./usage.js";
import { createRootRoute, createRoute, createRouter, lazyRouteComponent, Outlet, redirect, useLocation } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { appPaths } from "./appNavigation.js";
import { appHistory } from "./appHistory.js";
import { AnimationLayout } from "./animations/AnimationLayout.js";
import { validateAnimationSearch } from "./animations/searchParams.js";
import { ProtectedLayout } from "./ProtectedLayout.js";
import { ResourcesLayout } from "./ResourcesLayout.js";
import { StandaloneLayout } from "./StandaloneLayout.js";
import {
  validateLeaderboardFilterSearch
} from "./urlTableFilters.js";

import { validateProblemSearch, validateContestSearch } from "./trainingFilters.js";

const surfaces = new Map<string, Feature>([
  [appPaths.contests, "contests"], [appPaths.recap, "recap"], [appPaths.resources, "roadmap"],
  [appPaths.leaderboard, "leaderboard"], [appPaths.revisits, "revisit"], [appPaths.weakTopics, "weak_topics"],
  [appPaths.friends, "friends"], [appPaths.profiles, "profiles"], [appPaths.connectJudges, "judges"],
  [appPaths.judges, "judges"], [appPaths.account, "account"], [appPaths.animations, "animations"]
] as const);

function Root() {
  const path = useLocation({ select: location => location.pathname });
  const surface = path.startsWith("/resources/") ? "guides" : path.startsWith("/animations/") ? "animations" :
    surfaces.get(path) ?? null;
  useFeatureView(surface, path);
  return <Outlet />;
}

const rootRoute = createRootRoute({
  component: Root
});

const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "app",
  component: ProtectedLayout
});

const resourcesAppRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "resources-app",
  component: ResourcesLayout
});

const animationsAppRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "animations-app",
  component: AnimationLayout
});

const animationLibraryRoute = createRoute({
  getParentRoute: () => animationsAppRoute,
  path: appPaths.animations,
  validateSearch: validateAnimationSearch,
  component: lazyRouteComponent(() => import("./animations/AnimationLibraryPage.js"), "AnimationLibraryRoute")
});

const animationWorkspaceRoute = createRoute({
  getParentRoute: () => animationsAppRoute,
  path: "/animations/$groupId",
  validateSearch: validateAnimationSearch,
  component: lazyRouteComponent(() => import("./animations/AnimationWorkspacePage.js"), "AnimationWorkspaceRoute")
});

const standaloneRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "standalone",
  component: StandaloneLayout
});

const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.root,
  component: lazyRouteComponent(() => import("./HomePage.js"), "HomePage")
});

const connectJudgesRoute = createRoute({
  getParentRoute: () => standaloneRoute,
  path: appPaths.connectJudges,
  component: lazyRouteComponent(() => import("./ConnectJudgesRoute.js"), "ConnectJudgesRoute")
});

const connectJudgeProviderRoute = createRoute({
  getParentRoute: () => standaloneRoute,
  path: "/connect-judges/$provider",
  beforeLoad: ({ location, params }) => {
    if (params.provider === "leetcode" && location.hash === "import") {
      throw redirect({ to: appPaths.leetcodeImport, replace: true });
    }
  },
  component: lazyRouteComponent(() => import("./ConnectJudgeProviderRoute.js"), "ConnectJudgeProviderRoute")
});

const codeforcesTutorialRoute = createRoute({
  getParentRoute: () => standaloneRoute,
  path: appPaths.connectCodeforcesTutorial,
  component: lazyRouteComponent(() => import("./JudgeTutorialPage.js"), "CodeforcesTutorialPage")
});

const leetcodeTutorialRoute = createRoute({
  getParentRoute: () => standaloneRoute,
  path: appPaths.connectLeetcodeTutorial,
  component: lazyRouteComponent(() => import("./JudgeTutorialPage.js"), "LeetcodeTutorialPage")
});

const leetcodeImportRoute = createRoute({
  getParentRoute: () => standaloneRoute,
  path: appPaths.leetcodeImport,
  component: lazyRouteComponent(() => import("./LeetcodeProgressImport.js"), "LeetcodeProgressImport")
});

const leetcodeImportGuideRoute = createRoute({
  getParentRoute: () => standaloneRoute,
  path: appPaths.leetcodeImportGuide,
  component: lazyRouteComponent(() => import("./JudgeTutorialPage.js"), "LeetcodeImportGuidePage")
});

const qojConnectJudgeTutorialRoute = createRoute({
  getParentRoute: () => standaloneRoute,
  path: appPaths.connectQojTutorial,
  component: lazyRouteComponent(() => import("./JudgeTutorialPage.js"), "QojConnectJudgeTutorialPage")
});

const upsolvingRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.upsolving,
  validateSearch: validateProblemSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: appPaths.findProblems, search: { ...search, participation: "participated" }, replace: true });
  }
});

const recapRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.recap,
  component: lazyRouteComponent(() => import("./WeeklyRecapPage.js"), "WeeklyRecapPage")
});

const oldDailyRecapRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/daily-recap",
  beforeLoad: () => { throw redirect({ to: appPaths.recap, replace: true }); }
});

const oldPlannerRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/training-plan",
  beforeLoad: () => { throw redirect({ to: appPaths.recap, replace: true }); }
});

const contestsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.contests,
  validateSearch: validateContestSearch,
  component: lazyRouteComponent(() => import("./ContestsRoute.js"), "ContestsRoute")
});

const contestDetailRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/contests/$judge/$judgeId",
  component: lazyRouteComponent(() => import("./ContestDetailPage.js"), "ContestDetailPage")
});

const revisitRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.revisits,
  component: lazyRouteComponent(() => import("./RevisitPage.js"), "RevisitPage")
});

const weakTopicsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.weakTopics,
  component: lazyRouteComponent(() => import("./WeakTopicsPage.js"), "WeakTopicsPage")
});

const findProblemsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.findProblems,
  validateSearch: validateProblemSearch,
  component: lazyRouteComponent(() => import("./FindProblemsRoute.js"), "FindProblemsRoute")
});

const contestFinderRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.contestFinder,
  validateSearch: validateContestSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: appPaths.contests, search: { ...search, participation: "not-participated" }, replace: true });
  }
});

const friendsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.friends,
  component: lazyRouteComponent(() => import("./FriendsRoute.js"), "FriendsRoute")
});

const leaderboardRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.leaderboard,
  validateSearch: validateLeaderboardFilterSearch,
  component: lazyRouteComponent(() => import("./LeaderboardRoute.js"), "LeaderboardRoute")
});

const resourcesRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.resources,
  component: lazyRouteComponent(() => import("./ResourcesRoute.js"), "ResourcesRoute")
});

const programmingFundamentalsRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.programmingFundamentals,
  component: lazyRouteComponent(() => import("./ProgrammingFundamentalsPage.js"), "ProgrammingFundamentalsPage")
});

const bruteForceRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.bruteForce,
  component: lazyRouteComponent(() => import("./BruteForcePage.js"), "BruteForcePage")
});

const binarySearchRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.binarySearch,
  component: lazyRouteComponent(() => import("./BinarySearchPage.js"), "BinarySearchPage")
});

const graphTheoryRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.graphTheory,
  component: lazyRouteComponent(() => import("./GraphTheoryPage.js"), "GraphTheoryPage")
});

const greedyRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.greedy,
  component: lazyRouteComponent(() => import("./GreedyPage.js"), "GreedyPage")
});

const introductionRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.introduction,
  component: lazyRouteComponent(() => import("./IntroductionPage.js"), "IntroductionPage")
});

const dataStructuresRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.dataStructures,
  component: lazyRouteComponent(() => import("./DataStructuresPage.js"), "DataStructuresPage")
});

const dynamicProgrammingRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.dynamicProgramming,
  component: lazyRouteComponent(() => import("./DynamicProgrammingPage.js"), "DynamicProgrammingPage")
});

const resourcesSubpathRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: `${appPaths.resources}/$`,
  component: lazyRouteComponent(() => import("./ResourcesRoute.js"), "ResourcesRoute")
});

const timeComplexityRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.timeComplexity,
  component: lazyRouteComponent(() => import("./TimeComplexityPage.js"), "TimeComplexityPage")
});

const profilesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.profiles,
  component: lazyRouteComponent(() => import("./ProfilesRoute.js"), "ProfilesRoute")
});

const legacyTeamRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/team",
  beforeLoad: () => { throw redirect({ to: appPaths.profiles }); }
});

const judgesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.judges,
  component: lazyRouteComponent(() => import("./AccountRoute.js"), "AccountRoute")
});

const accountRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.account,
  beforeLoad: () => {
    throw redirect({ to: appPaths.judges });
  }
});

const routeTree = rootRoute.addChildren([
  animationsAppRoute.addChildren([animationLibraryRoute, animationWorkspaceRoute]),
  appRoute.addChildren([
    indexRoute,
    accountRoute,
    judgesRoute,
    contestFinderRoute,
    contestsRoute,
    recapRoute,
    oldDailyRecapRoute,
    oldPlannerRoute,
    contestDetailRoute,
    findProblemsRoute,
    revisitRoute,
    weakTopicsRoute,
    friendsRoute,
    leaderboardRoute,
    profilesRoute,
    legacyTeamRoute,
    upsolvingRoute
  ]),
  resourcesAppRoute.addChildren([
    resourcesRoute,
    binarySearchRoute,
    bruteForceRoute,
    graphTheoryRoute,
    greedyRoute,
    introductionRoute,
    programmingFundamentalsRoute,
    timeComplexityRoute,
    dynamicProgrammingRoute,
    dataStructuresRoute,
    resourcesSubpathRoute
  ]),
  standaloneRoute.addChildren([
    connectJudgesRoute,
    qojConnectJudgeTutorialRoute,
    codeforcesTutorialRoute,
    leetcodeTutorialRoute,
    leetcodeImportGuideRoute,
    leetcodeImportRoute,
    connectJudgeProviderRoute
  ])
]);

function RoutePending(): React.JSX.Element {
  const { t } = useTranslation("common");
  return <main className="mx-auto max-w-5xl px-5 py-16 text-sm text-zinc-500 sm:px-8">{t("loading")}</main>;
}

export const router = createRouter({
  routeTree,
  history: appHistory,
  defaultPendingComponent: RoutePending,
  defaultPendingMs: 150,
  defaultPendingMinMs: 0,
  defaultPreload: "intent"
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
