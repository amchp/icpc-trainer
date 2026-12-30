import { expect, it } from "vitest";
import { parseContestLink, parseProblemLink } from "../src/problemLink.js";

it("matches problem identities across judge URL variants", () => {
  expect(parseProblemLink("https://leetcode.com/problems/two-sum/description/?envType=study-plan"))
    .toEqual({ title: "Two Sum", key: "leetcode/two-sum" });
  expect(parseProblemLink("https://www.leetcode.com/problems/two-sum/solutions/")?.key).toBe("leetcode/two-sum");
  expect(parseProblemLink("https://codeforces.com/contest/4/problem/A"))
    .toEqual(parseProblemLink("https://codeforces.com/problemset/problem/4/a"));
  expect(parseProblemLink("https://qoj.ac/contest/2/problem/510")?.catalog).toEqual({ judge: "qoj", id: "510" });
});

it("preserves query IDs and hash routes on arbitrary judges", () => {
  const first = parseProblemLink("https://arena.example/problem?id=11&utm_campaign=source");
  expect(first?.key).toBe("arena.example/problem?id=11");
  expect(first?.key).not.toBe(parseProblemLink("https://arena.example/problem?id=12")?.key);
  expect(parseProblemLink("https://arena.example/#/problem/river-crossing")?.title).toBe("River Crossing");
  expect(parseProblemLink("https://arena.example/")).toBeUndefined();
});

it("accepts contest links separately from judge-specific problem routes", () => {
  for (const link of ["https://leetcode.com/contest/weekly-contest-10/", "https://codeforces.com/gym/123456",
    "https://other.example/#/rounds/2026", "http://other.example/?contest=2"]) {
    expect(parseContestLink(link)?.href).toEqual(link);
  }
  for (const value of ["javascript:alert(1)", "https://user:pass@site.example/contest", "Weekly contest"]) {
    expect(parseContestLink(value)).toBeUndefined();
  }
});
