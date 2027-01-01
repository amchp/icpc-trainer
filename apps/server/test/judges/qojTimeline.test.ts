import { expect, it } from "vitest";
import { parseQojHistory, contestDurations, virtualStart } from "../../judges/qojHistory.js";
import { analyzeQoj } from "../../judges/qojTimeline.js";

const feed = (result: string) => `<input name="submitter" value="solo"><tr>
<td><a href="/submission/51">#51</a></td>
<td><a href="/contest/7/problem/101">#101. Lake</a></td>
<td><span class="uoj-username">solo</span></td><td><a>${result}</a></td>
<td><time datetime="2026-02-01T08:01:02+08:00"></time></td></tr>
<a href="/submissions?submitter=solo&amp;page=2">2</a>`;

it("imports only the requested account's absolute submission times and supported verdicts", () => {
  for (const [raw, verdict] of [["AC ✓","AC"],["WA","WA"],["RE","RTE"],["TL","TLE"],["ML","MLE"]]) {
    expect(parseQojHistory(feed(raw!), "Solo", 1)).toMatchObject({ more: true, records: [{
      judgeId: "51", judgeProblemId: "101", judgeContestId: "7", verdict, submittedAt: new Date("2026-02-01T00:01:02Z")
    }] });
  }
  expect(parseQojHistory(feed("Compile Error"), "solo", 2)).toMatchObject({ more: false, records: [] });
  expect(parseQojHistory(feed("WA").replace("+08:00", ""), "solo", 1).records).toEqual([]);
  expect(() => parseQojHistory(feed("AC").replace(">solo<", ">other<"), "solo", 1)).toThrow();
});

const board = `Contest Ended
standings_version=2;
contest_id=7;
contest_type="ICPC";
icpc_partial_scores=false;
external=0;
problems=[101,202];
problems_id=["A","B"];
banned_users=["removed"];
withheld_users=[];
untrusted_users=[];
standings=[[100,0,["solo",0,2]],[100,0,["peer",0,2]],[0,0,["miss",0,2]],[0,0,["ghost",0,3]],[0,0,["official",0,0]],[0,0,["removed",0,2]]];
score={"solo":{"0":[100,62,51,0,100,0,[]]},"peer":{"0":[100,30,1,0,100]},"miss":[],"ghost":[],"official":[],"removed":[]};`;

it("aligns a completed virtual run with real virtual peers and excludes later practice", () => {
  const start = virtualStart('Virtual Participations<tr><td><a href="/contest/7">Cup</a></td><td><time datetime="2026-02-01T08:00:00+08:00"></time></td></tr></table>', "7")!;
  const duration = contestDurations('<tr><td><a href="/contest/7">Cup</a></td><td></td><td>2 hours 30 minutes</td></tr>').get("7")!;
  expect(duration).toBe(9000);
  const attempt = { handle: "solo", id: "51", problemId: "101", submittedAt: new Date("2026-02-01T00:01:02Z"), verdict: "AC" as const };
  const result = analyzeQoj(board, "7", duration, [{ handle: "Solo", start }], [], [
    attempt, { ...attempt, id: "52", submittedAt: new Date((start + duration) * 1000), verdict: "WA" }
  ]);
  expect(result).toMatchObject({ state: "ready", runs: [{ comparison: "qoj", peers: 2, problems: [
    { index: "A", elapsed: 62, known: 2, solves: 1, median: 30, attempts: [{ elapsed: 62, verdict: "AC" }],
      link: "https://qoj.ac/contest/7/problem/101" },
    { index: "B", judgeId: "202", elapsed: null, solved: false, median: null }
  ] }] });
  expect(analyzeQoj(board, "7", duration, [{ handle: "solo" }], [], []).state).toBe("unmatched");
  expect(analyzeQoj(board, "7", duration, [{ handle: "solo", start }], [], [], start+1).state).toBe("unfinished");
  expect(analyzeQoj(board.replace("scores=false", "scores=true"), "7", duration, [], [], []).state).toBe("unsupported");
  expect(analyzeQoj(board, "8", duration, [], [], []).state).toBe("unavailable");
});

it("separates original teams and accepts starred solves only when confirmed by the ICPC total", () => {
  const page = board.replace('[100,30,1,0,100]', '[97,30,1,0,100]')
    .replace('[0,0,["ghost",0,3]]', '[100,0,["ghost",0,3]],[100,0,["GHOST",0,3]]')
    .replace('"ghost":[]', '"ghost":{"1":[100,120,1,0,100]},"GHOST":{"1":[100,120,1,0,100]}');
  const read = (html: string) => analyzeQoj(html, "7", 9000, [{ handle: "solo", start: 1 }], [], []);
  const timeline = read(page);
  expect(timeline).toMatchObject({ state: "ready", runs: [{
    peers: 2, bySolved: [{ total: 0, peers: 1 }, { total: 1, peers: 1, stats: { A: { times: [30] } } }],
    qojOriginal: [{ total: 0, peers: 1 }, { total: 1, peers: 1, stats: { B: { times: [120] } } }]
  }] });
  expect(JSON.stringify(timeline)).not.toMatch(/ghost|official|removed/i);
  expect(read(page.replace('[100,0,["peer"', '[0,0,["peer"'))).toMatchObject({ runs: [{ peers: 1 }] });
});
