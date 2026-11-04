import { createRootRoute, createRoute, createRouter, Outlet, redirect } from "@tanstack/react-router";

import { AccountRoute } from "./AccountRoute.js";
import { appPaths } from "./appNavigation.js";
import { appHistory } from "./appHistory.js";
import { AnimationLayout } from "./animations/AnimationLayout.js";
import { AnimationLibraryRoute } from "./animations/AnimationLibraryPage.js";
import { AnimationWorkspaceRoute } from "./animations/AnimationWorkspacePage.js";
import { validateAnimationSearch } from "./animations/search.js";
import { BinarySearchRoute } from "./BinarySearchRoute.js";
import { BruteForceRoute } from "./BruteForceRoute.js";
import { ConnectJudgeProviderRoute } from "./ConnectJudgeProviderRoute.js";
import { ConnectJudgesRoute } from "./ConnectJudgesRoute.js";
import { ContestsRoute } from "./ContestsRoute.js";
import { DataStructuresRoute } from "./DataStructuresRoute.js";
import { DynamicProgrammingRoute } from "./DynamicProgrammingRoute.js";
import { FindProblemsRoute } from "./FindProblemsRoute.js";
import { FriendsRoute } from "./FriendsRoute.js";
import { GraphTheoryRoute } from "./GraphTheoryRoute.js";
import { GreedyRoute } from "./GreedyRoute.js";
import { IntroductionRoute } from "./IntroductionRoute.js";
import { HomePage } from "./HomePage.js";
import { LeaderboardRoute } from "./LeaderboardRoute.js";
import { ProgrammingFundamentalsRoute } from "./ProgrammingFundamentalsRoute.js";
import { ProtectedLayout } from "./ProtectedLayout.js";
import { QojConnectJudgeTutorialPage } from "./QojConnectJudgeTutorialPage.js";
import { ResourcesRoute } from "./ResourcesRoute.js";
import { ResourcesLayout } from "./ResourcesLayout.js";
import { StandaloneLayout } from "./StandaloneLayout.js";
import { ProfilesRoute } from "./ProfilesRoute.js";
import { TimeComplexityRoute } from "./TimeComplexityRoute.js";
import {
  validateLeaderboardFilterSearch
} from "./urlTableFilters.js";

import { validateProblemSearch, validateContestSearch } from "./trainingFilters.js";

const rootRoute = createRootRoute({
  component: Outlet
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
  component: AnimationLibraryRoute
});

const animationWorkspaceRoute = createRoute({
  getParentRoute: () => animationsAppRoute,
  path: "/animations/$groupId",
  validateSearch: validateAnimationSearch,
  component: AnimationWorkspaceRoute
});

const standaloneRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "standalone",
  component: StandaloneLayout
});

const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.root,
  component: HomePage
});

const connectJudgesRoute = createRoute({
  getParentRoute: () => standaloneRoute,
  path: appPaths.connectJudges,
  component: ConnectJudgesRoute
});

const connectJudgeProviderRoute = createRoute({
  getParentRoute: () => standaloneRoute,
  path: "/connect-judges/$provider",
  component: ConnectJudgeProviderRoute
});

const qojConnectJudgeTutorialRoute = createRoute({
  getParentRoute: () => standaloneRoute,
  path: appPaths.connectQojTutorial,
  component: QojConnectJudgeTutorialPage
});

const upsolvingRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.upsolving,
  validateSearch: validateProblemSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: appPaths.findProblems, search: { ...search, participation: "participated" }, replace: true });
  }
});

const contestsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.contests,
  validateSearch: validateContestSearch,
  component: ContestsRoute
});

const findProblemsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.findProblems,
  validateSearch: validateProblemSearch,
  component: FindProblemsRoute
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
  component: FriendsRoute
});

const leaderboardRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.leaderboard,
  validateSearch: validateLeaderboardFilterSearch,
  component: LeaderboardRoute
});

const resourcesRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.resources,
  component: ResourcesRoute
});

const programmingFundamentalsRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.programmingFundamentals,
  component: ProgrammingFundamentalsRoute
});

const bruteForceRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.bruteForce,
  component: BruteForceRoute
});

const binarySearchRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.binarySearch,
  component: BinarySearchRoute
});

const graphTheoryRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.graphTheory,
  component: GraphTheoryRoute
});

const greedyRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.greedy,
  component: GreedyRoute
});

const introductionRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.introduction,
  component: IntroductionRoute
});

const dataStructuresRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.dataStructures,
  component: DataStructuresRoute
});

const dynamicProgrammingRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.dynamicProgramming,
  component: DynamicProgrammingRoute
});

const resourcesSubpathRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: `${appPaths.resources}/$`,
  component: ResourcesRoute
});

const timeComplexityRoute = createRoute({
  getParentRoute: () => resourcesAppRoute,
  path: appPaths.timeComplexity,
  component: TimeComplexityRoute
});

const profilesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.profiles,
  component: ProfilesRoute
});

const legacyTeamRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/team",
  beforeLoad: () => { throw redirect({ to: appPaths.profiles }); }
});

const judgesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: appPaths.judges,
  component: AccountRoute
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
    findProblemsRoute,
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
    connectJudgeProviderRoute
  ])
]);

export const router = createRouter({ routeTree, history: appHistory });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
