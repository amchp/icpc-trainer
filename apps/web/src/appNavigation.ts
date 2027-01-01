import { LEARNING_GUIDE_IDS, type LearningGuideId } from "@icpc-trainer/shared";
import type { TFunction } from "i18next";

// External navigation only. The user copies their own status data from a signed-in tab.
export const leetcodeStatusUrl = "https://leetcode.com/api/problems/all/";

export const appPaths = {
  animations: "/animations",
  account: "/account",
  connectJudges: "/connect-judges",
  connectCodeforces: "/connect-judges/codeforces",
  connectQoj: "/connect-judges/qoj",
  connectCodeforcesTutorial: "/connect-judges/codeforces/tutorial",
  leetcodeImport: "/connect-judges/leetcode/import-solves",
  leetcodeImportGuide: "/connect-judges/leetcode/import",
  connectLeetcodeTutorial: "/connect-judges/leetcode/tutorial",
  connectQojTutorial: "/connect-judges/qoj/tutorial",
  contestFinder: "/contest-finder",
  contests: "/contests",
  recap: "/weekly-recap",
  findProblems: "/find-problems",
  revisits: "/revisit",
  friends: "/friends",
  judges: "/judges",
  leaderboard: "/leaderboard",
  binarySearch: "/resources/binary-search",
  bruteForce: "/resources/brute-force",
  dynamicProgramming: "/resources/dynamic-programming",
  graphTheory: "/resources/graph-theory",
  greedy: "/resources/greedy",
  resources: "/resources",
  introduction: "/resources/introduction",
  programmingFundamentals: "/resources/programming-fundamentals",
  timeComplexity: "/resources/time-complexity",
  dataStructures: "/resources/data-structures",
  root: "/",
  profiles: "/profiles",
  weakTopics: "/weak-topics",
  upsolving: "/upsolving"
} as const;

export type NavGroupId = "practice" | "learn" | "community";

// Upsolving shares the Problems page, but has its own menu identity and preset.
export const navDestination = (path: string) => path === appPaths.upsolving
  ? { to: appPaths.findProblems, search: { participation: "participated" as const } }
  : { to: path };

export interface NavItem {
  readonly to: string;
  readonly label: string;
  readonly description: string;
  readonly activePaths: readonly string[];
}

export interface NavGroup {
  readonly id: NavGroupId;
  readonly label: string;
  readonly items: readonly NavItem[];
}

export const isPathActive = (pathname: string, activePaths: readonly string[]): boolean =>
  activePaths.some((path) => pathname === path || pathname.startsWith(`${path}/`));

export const isGroupActive = (pathname: string, group: NavGroup): boolean =>
  group.items.some((item) => isPathActive(pathname, item.activePaths));

const navItem = (
  t: TFunction<"shell">,
  key: "revisits" | "weakTopics" | "findProblems" | "upsolving" | "contestFinder" | "contests" | "recap" | "resources" | "animations" | "profiles" | "friends" | "leaderboard",
  to: string
): NavItem => ({
  to,
  label: t(`nav.${key}`),
  description: t(`navDescriptions.${key}`),
  activePaths: [to]
});

export const protectedNavGroups = (t: TFunction<"shell">): readonly NavGroup[] => [
  {
    id: "practice",
    label: t("groups.practice"),
    items: [
      navItem(t, "findProblems", appPaths.findProblems),
      navItem(t, "upsolving", appPaths.upsolving),
      navItem(t, "contests", appPaths.contests),
      navItem(t, "revisits", appPaths.revisits),
      navItem(t, "weakTopics", appPaths.weakTopics),
      navItem(t, "recap", appPaths.recap)
    ]
  },
  {
    id: "learn",
    label: t("groups.learn"),
    items: [
      // The /resources prefix also covers every guide page beneath it.
      navItem(t, "resources", appPaths.resources),
      navItem(t, "animations", appPaths.animations)
    ]
  },
  {
    id: "community",
    label: t("groups.community"),
    items: [
      navItem(t, "profiles", appPaths.profiles),
      navItem(t, "friends", appPaths.friends),
      navItem(t, "leaderboard", appPaths.leaderboard)
    ]
  }
];

export const publicNavItems = (t: TFunction<"shell">): readonly NavItem[] => [
  navItem(t, "resources", appPaths.resources),
  navItem(t, "animations", appPaths.animations)
];

export type GuideLabelKey =
  | "introduction"
  | "fundamentals"
  | "timeComplexity"
  | "dataStructures"
  | "greedy"
  | "bruteForce"
  | "binarySearch"
  | "graphTheory"
  | "dynamicProgramming";

export interface GuideNavItem {
  readonly id: LearningGuideId;
  readonly to: string;
  readonly labelKey: GuideLabelKey;
}

// Roadmap order, matching the sequence drawn on the Resources page.
export const learningGuides: readonly GuideNavItem[] = [
  { id: LEARNING_GUIDE_IDS.Introduction, to: appPaths.introduction, labelKey: "introduction" },
  { id: LEARNING_GUIDE_IDS.ProgrammingFundamentals, to: appPaths.programmingFundamentals, labelKey: "fundamentals" },
  { id: LEARNING_GUIDE_IDS.TimeComplexity, to: appPaths.timeComplexity, labelKey: "timeComplexity" },
  { id: LEARNING_GUIDE_IDS.DataStructures, to: appPaths.dataStructures, labelKey: "dataStructures" },
  { id: LEARNING_GUIDE_IDS.Greedy, to: appPaths.greedy, labelKey: "greedy" },
  { id: LEARNING_GUIDE_IDS.BruteForce, to: appPaths.bruteForce, labelKey: "bruteForce" },
  { id: LEARNING_GUIDE_IDS.BinarySearch, to: appPaths.binarySearch, labelKey: "binarySearch" },
  { id: LEARNING_GUIDE_IDS.GraphTheory, to: appPaths.graphTheory, labelKey: "graphTheory" },
  { id: LEARNING_GUIDE_IDS.DynamicProgramming, to: appPaths.dynamicProgramming, labelKey: "dynamicProgramming" }
];
