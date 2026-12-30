import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { afterAll, afterEach, expect, it, onTestFinished } from "vitest";
import { serveReview } from "../src/server.js";

const temp = mkdtempSync(join(tmpdir(), "icpc-review-"));
const root = join(temp, "practice");
const history = join(temp, "history");
const trainer = join(temp, "review.json");
const file = "A pairs.cpp";

async function connect({ withTrainer = false, legacy = false } = {}) {
  const client = new Client({ name: "test", version: "1" }, {
    versionNegotiation: { mode: legacy ? "legacy" : { pin: "2026-07-28" } }
  });
  const [agent, server] = InMemoryTransport.createLinkedPair();
  const handle = serveReview({ practice: root, history, trainer: withTrainer ? trainer : undefined }, { transport: server });
  onTestFinished(async () => {
    await client.close();
    await handle.close();
  });
  await client.connect(agent);
  expect(client.getNegotiatedProtocolVersion()).toBe(legacy ? "2025-11-25" : "2026-07-28");
  return async (name: string, args = {}) => {
    const reply = await client.callTool({ name, arguments: args });
    if (reply.isError) return "error";
    return JSON.parse((reply.content as { text: string }[])[0]!.text);
  };
}

function saveIndex(folder: string, path: string, ids: string[]) {
  const dir = join(history, folder);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "entries.json"), JSON.stringify({
    resource: pathToFileURL(path).href,
    entries: ids.map((id, index) => ({ id, timestamp: index + 1 }))
  }));
  return dir;
}

afterEach(() => {
  for (const path of [root, history, trainer]) rmSync(path, { recursive: true, force: true });
});
afterAll(() => rmSync(temp, { recursive: true, force: true }));

it("serves clients that still open with initialize", async () => {
  mkdirSync(root, { recursive: true });
  mkdirSync(history);
  const call = await connect({ legacy: true });
  expect((await call("list_solutions")).items).toEqual([]);
});

it("compares real edits before any submission and keeps current-only drafts visible", async () => {
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, file), "return i < n;\n");
  writeFileSync(join(root, "draft.py"), "print(1)");
  const dir = saveIndex("a", join(root, file), ["old.cpp", "new.cpp"]);
  writeFileSync(join(dir, "old.cpp"), "return i <= n;\n");
  writeFileSync(join(dir, "new.cpp"), "return i != n;\n");
  const call = await connect();
  expect((await call("list_solutions")).items).toMatchObject([{ file, saves: 2 }, { file: "draft.py", saves: 0 }]);
  expect((await call("list_revisions", { file })).items[0].id).toBe("a/new.cpp");
  expect((await call("compare_revisions", { file, before: "a/old.cpp", after: "a/new.cpp" })).patch)
    .toContain("-return i <= n;\n+return i != n;");
  expect((await call("compare_revisions", { file, before: "a/new.cpp" })).patch).toContain("+return i < n;");
  expect((await call("read_solution", { file: "draft.py" })).source).toBe("print(1)");
  expect(await call("judge_attempts")).toEqual({ configured: false });
});

it("rejects paths outside the inventory, cross-file saves, symlinks and unsafe history IDs", async () => {
  mkdirSync(root, { recursive: true });
  const outside = join(temp, file);
  writeFileSync(outside, "private");
  writeFileSync(join(root, file), "draft");
  symlinkSync(outside, join(root, "link.cpp"));
  const dir = saveIndex("a", join(root, file), ["link.cpp", "../../A pairs.cpp"]);
  symlinkSync(outside, join(dir, "link.cpp"));
  writeFileSync(join(saveIndex("b", outside, ["test.cpp"]), "test.cpp"), "unrelated");
  const call = await connect();
  expect((await call("list_solutions")).items).toEqual([{ file, saves: 0 }]);
  expect(await call("read_solution", { file: "../" + file })).toBe("error");
  expect(await call("read_solution", { file, id: "b/test.cpp" })).toBe("error");
  rmSync(join(root, file));
  symlinkSync(outside, join(root, file));
  expect(await call("read_solution", { file })).toBe("error");
});

it("keeps identical judge IDs separate and reports incomplete snapshots", async () => {
  mkdirSync(root, { recursive: true });
  mkdirSync(history);
  const time = new Date().toISOString();
  writeFileSync(join(root, file), "draft");
  mkdirSync(join(root, ".cph"));
  const tests = [{ input: "1", output: "2" }];
  writeFileSync(join(root, ".cph", "." + file + "_" + "a".repeat(32) + ".prob"), JSON.stringify({
    tests, srcPath: "/previous/private/path", url: "https://qoj.ac/contest/1/problem/21"
  }));
  const row = { profile: "test", problem: "21", name: "Pairs", status: "WA", submittedAt: time };
  writeFileSync(trainer, JSON.stringify({
    version: 1, exportedAt: time, truncated: true,
    attempts: [{ ...row, judge: "qoj" }, { ...row, judge: "codeforces" }]
  }));
  writeFileSync(join(root, ".cph", "." + file + "_" + "b".repeat(32) + ".prob"), JSON.stringify({
    tests, url: "https://codeforces.com/problemset/problem/21/B2"
  }));
  const call = await connect({ withTrainer: true });
  const local = await call("local_examples", { file });
  expect(local).toEqual(expect.arrayContaining([
    { match: { judge: "qoj", problem: "21" }, tests },
    { match: { judge: "codeforces", problem: "21B2" }, tests }
  ]));
  expect(await call("judge_attempts", { judge: "qoj", problem: "21" })).toEqual({
    configured: true, exportedAt: time, truncated: true, items: [{ ...row, judge: "qoj" }], nextOffset: null
  });
});
