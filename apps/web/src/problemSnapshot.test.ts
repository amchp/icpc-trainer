import { IDBFactory } from "fake-indexeddb";
import { afterEach, expect, it, vi } from "vitest";
import { hasCatalog, readCatalog, saveCatalog } from "./problemCatalogStorage.js";
import { applyReviews, indexProblems, mergeSnapshot, type CompleteSnapshot } from "./problemSnapshot.js";

const snapshot: CompleteSnapshot = {
  versions: { catalog: "v1", statistics: "v2", personal: "private" },
  catalog: {
    contests: { 1: "Round", 2: "Other", 3: "Simulated without mappings" }, tags: ["dp"],
    problems: [
      [10, 1, "A", "Attempt", "/a", [0]], [11, 1, "B", "Sibling", "/b", []],
      [12, 1, "C", "Solved", "/c", []], [13, 2, "D", "Solo solve", "/d", []],
      [14, 3, "E", "Review", "/e", []]
    ]
  },
  statistics: [[900, 60], [900, 60], [900, 60], [900, 60], [900, 60]],
  personal: {
    attempted: btoa(String.fromCharCode(0b101101)), solved: btoa(String.fromCharCode(0b101100)),
    friendCounts: [0, 1, 5, 2, 0, 3], simulated: [1, 3, 4], manual: {},
    extra: { contests: { 4: "QOJ" }, tags: [], problems: [[19, 4, "A", "Same ID", "/extra", []]] },
    extraStatistics: [[1000, 25]]
  }
};

afterEach(() => vi.unstubAllGlobals());

it("persists only shared data and requires fresh personal state after a reload", async () => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  expect(await hasCatalog()).toBe(false);
  await saveCatalog(snapshot);
  expect(await hasCatalog()).toBe(true);
  const cached = await readCatalog();
  expect(cached).toEqual({
    catalog: snapshot.catalog, statistics: snapshot.statistics, versions: { catalog: "v1", statistics: "v2" }
  });
  const { versions, personal } = snapshot;
  expect(() => mergeSnapshot({ versions }, cached)).toThrow();
  expect(mergeSnapshot({ versions, personal }, cached)).toEqual(snapshot);
  expect(() => mergeSnapshot({ versions: { ...versions, catalog: "v3" }, personal }, cached)).toThrow();
  expect(() => mergeSnapshot({ versions: { ...versions, statistics: "v3" }, personal }, cached)).toThrow();
  await saveCatalog({ ...snapshot, statistics: [] });
  expect(await readCatalog()).toBeUndefined();
});

it("treats blocked browser storage as a cold visit", async () => {
  vi.stubGlobal("indexedDB", { open() { throw new Error("blocked"); } });
  await saveCatalog(snapshot);
  expect(await readCatalog()).toBeUndefined();
});

it("combines judge-specific progress and preserves underlying status across edits", () => {
  const index = indexProblems(snapshot);
  const original = applyReviews(index, {});
  expect(original.map(r => [r.judge, r.problemJudgeId, r.status, r.inUpsolving, r.friendSolvedCount])).toEqual([
    ["codeforces", "D", "solved", false, 2],
    ["codeforces", "A", "attempted", true, 0], ["codeforces", "B", "upsolved", true, 1],
    ["codeforces", "E", "new", false, 0],
    ["codeforces", "C", "solved", true, 5],
    ["qoj", "A", "solved", true, 3]
  ]);
  const edited = applyReviews(index, { 10: "in_progress", 12: "review_later", 14: "review_later" });
  expect(edited[1]).toMatchObject({ status: "in_progress", tags: ["dp"] });
  expect(edited[2]).toBe(original[2]);
  expect(edited[3]).toMatchObject({ status: "review_later", inUpsolving: true });
  expect(edited[4]).toBe(original[4]);
  expect(applyReviews(index, {})).toEqual(original);
});

it("scores using the full contest before filters and preserves scores across manual edits", () => {
  const comparison = { total: 4, teams: 24, timed: 14 };
  const personal = { ...snapshot.personal, practice: {
    upsolving: { 10: comparison, 11: comparison, 12: comparison },
    runs: [[1, 0, 12] as [number, number, number]], participants: { 1: 4 }, solves: { 10: 3 }
  } };
  const index = indexProblems({ ...snapshot, personal });
  const rows = applyReviews(index, { 10: "in_progress" });
  const scoreFor = (id: number) => rows.find(row => row.id === id)!.practice!;
  const first = scoreFor(10);
  expect(first.level).toEqual({ rating: 884, seed: 900, contests: 1, source: "contests" });
  expect(first.bonus).toBe(22.5);
  expect(first.upsolving).toBe(10);
  expect(first.score).toBeCloseTo(first.fit + 22.5 + 10);
  expect(scoreFor(11).upsolving).toBe(0);
  expect(scoreFor(12).upsolving).toBe(0);
  expect(scoreFor(11).bonus).toBe(0);
  expect(scoreFor(12).score).toBe(first.fit);
  expect(scoreFor(19).score).toBeGreaterThan(first.fit);
});

it("keeps easy practice siblings searchable and uses participation after review edits", () => {
  const personal = { ...snapshot.personal, practiceCutoffs: { 1: 900 } };
  const index = indexProblems({ ...snapshot, personal });
  const sibling = (manual = {}) => applyReviews(index, manual).find(row => row.id === 11);
  expect(sibling()).toMatchObject({ inCatalog: true, inUpsolving: false, status: "new" });
  expect(sibling({ 11: "in_progress" })).toMatchObject({ inUpsolving: true, status: "in_progress" });
  expect(sibling({ 11: "review_later" })).toMatchObject({ inUpsolving: true, status: "review_later" });
  expect(sibling()?.inUpsolving).toBe(false);
  expect(index.rows.find(row => row.id === 10)).toMatchObject({ inUpsolving: true, status: "attempted" });
  expect(index.rows.find(row => row.id === 12)).toMatchObject({ inUpsolving: true, status: "solved" });
  for (const rating of [0, 901]) {
    const statistics = snapshot.statistics.slice();
    statistics[1] = [rating, 0];
    expect(indexProblems({ ...snapshot, statistics, personal }).rows.find(row => row.id === 11)?.inUpsolving).toBe(true);
  }
});
