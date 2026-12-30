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
const alias = join(temp, "alias");
const file = "A pairs.cpp";

async function connect({ legacy = false, practice = root } = {}) {
  const client = new Client({ name: "test", version: "1" }, {
    versionNegotiation: { mode: legacy ? "legacy" : { pin: "2026-07-28" } }
  });
  const [agent, server] = InMemoryTransport.createLinkedPair();
  const handle = serveReview({ practice, history }, { transport: server });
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
  for (const path of [alias, root, history]) rmSync(path, { recursive: true, force: true });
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
});

it("finds saves recorded under the opened folder and its real path after history becomes available", async () => {
  mkdirSync(root, { recursive: true });
  symlinkSync(root, alias, "dir");
  writeFileSync(join(root, file), "draft");
  const call = await connect({ practice: alias });
  expect((await call("list_solutions")).warnings[0]).toContain("--history");
  expect((await call("read_solution", { file })).source).toBe("draft");
  for (const [folder, path] of [["linked", alias], ["direct", root], ["outside", temp]]) {
    writeFileSync(join(saveIndex(folder, join(path, file), ["a.cpp"]), "a.cpp"), folder);
  }
  expect(await call("list_solutions", { refresh: true })).toMatchObject({ warnings: [], items: [{ file, saves: 2 }] });
  expect((await call("read_solution", { file, id: "linked/a.cpp" })).source).toBe("linked");
  expect(await call("read_solution", { file, id: "outside/a.cpp" })).toBe("error");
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

it("extracts judge IDs and examples without following old CPH paths", async () => {
  mkdirSync(root, { recursive: true });
  mkdirSync(history);
  writeFileSync(join(root, file), "draft");
  mkdirSync(join(root, ".cph"));
  const tests = [{ input: "1", output: "2" }];
  writeFileSync(join(root, ".cph", "." + file + "_" + "a".repeat(32) + ".prob"), JSON.stringify({
    tests, srcPath: "/previous/private/path", url: "https://qoj.ac/contest/1/problem/21"
  }));
  writeFileSync(join(root, ".cph", "." + file + "_" + "b".repeat(32) + ".prob"), JSON.stringify({
    tests, url: "https://codeforces.com/problemset/problem/21/B2"
  }));
  writeFileSync(join(root, ".cph", "." + file + "_" + "c".repeat(32) + ".prob"), "{broken");
  const call = await connect();
  const local = await call("local_examples", { file });
  expect(local).toEqual(expect.arrayContaining([
    { match: { judge: "qoj", problem: "21" }, tests },
    { match: { judge: "codeforces", problem: "21B2" }, tests }
  ]));
});
