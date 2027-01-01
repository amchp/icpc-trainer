import { expect, it } from "vitest";
import { matchesProblemTags, searchProblemTopics } from "./problemTopics.js";

it("prioritizes specific algorithms and abbreviations over incidental partial matches", () => {
  const tags = ["Dynamic Programming", "Data Structures", "Disjoint Set Union", "Graph Traversal", "Shortest Paths"]
    .map(name => ({ name }));
  for (const [search, expected] of [
    ["lis", "Dynamic Programming"], ["dynamic programing", "Dynamic Programming"],
    ["BFS", "Graph Traversal"], ["0-1 bfs", "Shortest Paths"],
    ["union find", "Disjoint Set Union"], ["segment-tree", "Data Structures"]
  ] as const) {
    expect(searchProblemTopics(tags, search).map(tag => tag.name)).toEqual([expected]);
  }
});

it("expands specific saved tags to their category without conflating unmapped topics", () => {
  expect(matchesProblemTags(["Fenwick Tree"], ["Segment Tree"])).toBe(true);
  expect(matchesProblemTags(["Array"], ["array"])).toBe(true);
  expect(matchesProblemTags(["Database"], ["Array"])).toBe(false);
});
