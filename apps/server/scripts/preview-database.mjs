import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

const stat = path => lstatSync(path, { throwIfNoEntry: false });

function checkFile(path) {
  const file = stat(path);
  if (file && (!file.isFile() || file.nlink !== 1 || (process.getuid && file.uid !== process.getuid()))) {
    throw new Error(`Expected a private regular file at ${path}`);
  }
  return file;
}

function inspect(path, destination) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const { unsafe } = db.prepare(`
      SELECT EXISTS (SELECT 1 FROM provider_credentials)
          OR EXISTS (SELECT 1 FROM leetcode_progress WHERE encrypted_key IS NOT NULL) AS unsafe
    `).get();
    if (unsafe) throw new Error("Refusing to preview a database containing saved judge credentials.");
    if (destination) db.prepare("VACUUM INTO ?").run(destination);
  } finally {
    db.close();
  }
}

export function prepareDatabase(root, {
  fresh = false,
  snapshot = join(homedir(), ".cache/icpc-trainer/preview.sqlite")
} = {}) {
  const directory = resolve(root, ".local");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (!stat(directory).isDirectory()) throw new Error("Expected .local to be a directory, not a link.");
  const target = join(fresh ? mkdtempSync(join(directory, "preview-")) : directory, "preview.sqlite");
  execFileSync("git", ["check-ignore", "-q", "--", target], { cwd: root });
  const existing = checkFile(target);
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    if (checkFile(target + suffix) && !existing) throw new Error("Found orphaned SQLite files. Use --fresh.");
  }
  if (!existing) {
    if (!checkFile(snapshot)) throw new Error(`Missing local snapshot at ${snapshot}. No hosted fallback.`);
    inspect(snapshot, target);
  }
  inspect(target);
  return target;
}
