import { APP_LOCALES, LEARNING_GUIDE_IDS } from "@icpc-trainer/shared";
import { describe, expect, it } from "vitest";

import { i18n } from "./i18n/i18n.js";
import { appPaths, isGroupActive, isPathActive, learningGuides, protectedNavGroups, publicNavItems } from "./appNavigation.js";

describe("protected navigation", () => {
  const t = i18n.getFixedT(APP_LOCALES.English, "shell");

  it("groups destinations by intent in shell order", () => {
    const groups = protectedNavGroups(t);

    expect(groups.map(({ id }) => id)).toEqual(["practice", "learn", "community"]);
    expect(groups.map(({ label }) => label)).toEqual(["Practice", "Learn", "Community"]);
    expect(groups.map((group) => group.items.map(({ to }) => to))).toEqual([
      [appPaths.findProblems, appPaths.upsolving, appPaths.contests, appPaths.revisits, appPaths.weakTopics, appPaths.recap],
      [appPaths.resources, appPaths.animations],
      [appPaths.profiles, appPaths.friends, appPaths.leaderboard]
    ]);
    expect(groups.map((group) => group.items.map(({ label }) => label))).toEqual([
      ["Problems", "Upsolving", "Contests", "Problems to revisit", "Weak topics", "Weekly recap"],
      ["Guides", "Visualizations"],
      ["Profiles", "Friends", "Leaderboard"]
    ]);
    expect(groups.flatMap((group) => group.items).every((item) => item.description.length > 0 && item.description !== item.label)).toBe(true);
  });

  it("matches nested paths by prefix without matching lookalike paths", () => {
    expect(isPathActive("/resources/greedy", [appPaths.resources])).toBe(true);
    expect(isPathActive("/resources", [appPaths.resources])).toBe(true);
    expect(isPathActive("/resourcesx", [appPaths.resources])).toBe(false);

    const learn = protectedNavGroups(t).find((group) => group.id === "learn")!;
    expect(isGroupActive(appPaths.dynamicProgramming, learn)).toBe(true);
    expect(isGroupActive("/animations/sorting", learn)).toBe(true);
    expect(isGroupActive(appPaths.profiles, learn)).toBe(false);
  });

  it("lists guides in roadmap order and keeps the guest links", () => {
    expect(learningGuides.map(({ id }) => id)).toEqual([
      LEARNING_GUIDE_IDS.Introduction,
      LEARNING_GUIDE_IDS.ProgrammingFundamentals,
      LEARNING_GUIDE_IDS.TimeComplexity,
      LEARNING_GUIDE_IDS.DataStructures,
      LEARNING_GUIDE_IDS.Greedy,
      LEARNING_GUIDE_IDS.BruteForce,
      LEARNING_GUIDE_IDS.BinarySearch,
      LEARNING_GUIDE_IDS.GraphTheory,
      LEARNING_GUIDE_IDS.DynamicProgramming
    ]);
    expect(publicNavItems(t).map(({ label }) => label)).toEqual(["Guides", "Visualizations"]);
  });
});
