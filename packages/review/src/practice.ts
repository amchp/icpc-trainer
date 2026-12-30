import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const source = /\.(?:cpp|cc|cxx|c|java|kt|py|rs|go)$/i;
const historyIndex = z.object({
  resource: z.string(),
  entries: z.array(z.object({
    id: z.string(),
    timestamp: z.int().positive().max(8_640_000_000_000_000)
  }))
});

export function readText(path: string, limit: number) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > limit || realpathSync(path) !== path) {
    throw new Error("Expected a small regular file without symlinks.");
  }
  return readFileSync(path, "utf8");
}

type Save = { id: string; time: string; path: string };
type Solution = { file: string; path: string; saves: Save[] };

// VS Code serializes Windows drive letters in lowercase. Keep all other casing exact.
const resourceKey = (path: string) => path.replace(/^[A-Z]:\\/, drive => drive.toLowerCase());

export function indexPractice(directory: string, history?: string) {
  const solutions = new Map<string, Solution>();
  const warnings = new Set<string>();
  const inventory = () => ({ solutions, warnings: [...warnings] });
  const resources = new Map<string, Solution>();
  const openedRoot = resolve(directory);
  let root: string;
  try {
    root = realpathSync(directory);
    visit(root);
  } catch {
    warnings.add("Cannot read --practice. Check the folder and permissions, then refresh.");
    return inventory();
  }
  function visit(folder: string) {
    for (const item of readdirSync(folder, { withFileTypes: true })) {
      if (item.name.startsWith(".") || item.name === "node_modules") continue;
      const path = join(folder, item.name);
      if (item.isDirectory()) {
        try {
          visit(path);
        } catch {
          warnings.add("Some practice subfolders could not be read.");
        }
      }
      if (item.isFile() && source.test(item.name)) {
        const file = relative(root, path);
        const solution: Solution = { file, path, saves: [] };
        solutions.set(file, solution);
        if (history) {
          resources.set(resourceKey(path), solution);
          resources.set(resourceKey(join(openedRoot, file)), solution);
        }
      }
    }
  }
  if (!history) return inventory();

  let archive: string;
  let folders;
  try {
    archive = realpathSync(history);
    folders = readdirSync(archive, { withFileTypes: true });
  } catch {
    warnings.add("Cannot read --history. Check the folder and permissions, then refresh. Current drafts are still available.");
    return inventory();
  }
  for (const folder of folders) {
    if (!folder.isDirectory()) continue;
    const dir = join(archive, folder.name);
    try {
      // Resolve only exact resources already found under the chosen practice root.
      const data = historyIndex.parse(JSON.parse(readText(join(dir, "entries.json"), 1024 * 1024)));
      const path = fileURLToPath(data.resource);
      const solution = resources.get(resourceKey(path));
      if (!solution) continue;
      for (const entry of data.entries) {
        if (!/^[\w-]+\.\w+$/.test(entry.id) || extname(entry.id) !== extname(path)) continue;
        const snapshot = join(dir, entry.id);
        if (!lstatSync(snapshot, { throwIfNoEntry: false })?.isFile()) continue;
        solution.saves.push({
          id: folder.name + "/" + entry.id,
          time: new Date(entry.timestamp).toISOString(),
          path: snapshot
        });
      }
    } catch {
      // VS Code can leave stale indexes or record non-file resources.
      continue;
    }
  }
  for (const solution of solutions.values()) {
    solution.saves.sort((a, b) => a.time.localeCompare(b.time));
  }
  return inventory();
}

export function revision(solution: Solution, id: string) {
  const path = id === "current" ? solution.path : solution.saves.find(save => save.id === id)?.path;
  if (!path) throw new Error("Unknown revision for this file.");
  return readText(path, 128 * 1024);
}
