import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vitest";
import { prepareDatabase } from "../scripts/preview-database.mjs";

let root;
let snapshot;

function execute(file, sql) {
  const db = new DatabaseSync(file);
  try {
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "trainer-preview-"));
  execFileSync("git", ["init", "-q", root]);
  writeFileSync(join(root, ".gitignore"), ".local/\n");
  snapshot = join(root, "snapshot.sqlite");
  execute(snapshot, "CREATE TABLE provider_credentials (key TEXT)");
  execute(snapshot, "CREATE TABLE leetcode_progress (encrypted_key TEXT)");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

it("keeps worktree changes across restarts and isolates fresh copies from them", () => {
  const file = prepareDatabase(root, { snapshot });
  execute(file, "INSERT INTO leetcode_progress VALUES (NULL)");
  const query = "SELECT * FROM leetcode_progress";
  expect(execute(prepareDatabase(root, { snapshot }), query)).toHaveLength(1);
  expect(execute(prepareDatabase(root, { snapshot, fresh: true }), query)).toHaveLength(0);
  expect(execute(snapshot, query)).toHaveLength(0);
});

it("rejects credentials before copying or reopening a database", () => {
  const file = prepareDatabase(root, { snapshot });
  execute(file, "INSERT INTO provider_credentials VALUES ('test')");
  execute(snapshot, "INSERT INTO leetcode_progress VALUES ('test')");
  expect(() => prepareDatabase(root, { snapshot })).toThrow(/credentials/);
  expect(() => prepareDatabase(root, { snapshot, fresh: true })).toThrow(/credentials/);
});

it("refuses a missing snapshot or a linked worktree directory", () => {
  expect(() => prepareDatabase(root, { snapshot: join(root, "missing") })).toThrow(/Missing/);
  const directory = join(root, ".local");
  expect(existsSync(join(directory, "preview.sqlite"))).toBe(false);
  rmSync(directory, { recursive: true });
  symlinkSync(root, directory, "dir");
  expect(() => prepareDatabase(root, { snapshot })).toThrow(/directory/);
});

it("refuses an unignored path and linked database files", () => {
  writeFileSync(join(root, ".gitignore"), "");
  expect(() => prepareDatabase(root, { snapshot })).toThrow(/check-ignore/);
  writeFileSync(join(root, ".gitignore"), ".local/\n");
  symlinkSync(snapshot, join(root, ".local", "preview.sqlite"));
  expect(() => prepareDatabase(root, { snapshot })).toThrow(/private regular file/);
});
