import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { extname, join, relative } from "node:path";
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

export function indexPractice(directory: string, history?: string) {
  const root = realpathSync(directory);
  const solutions = new Map<string, Solution>();
  function visit(folder: string) {
    for (const item of readdirSync(folder, { withFileTypes: true })) {
      if (item.name.startsWith(".") || item.name === "node_modules") continue;
      const path = join(folder, item.name);
      if (item.isDirectory()) visit(path);
      if (item.isFile() && source.test(item.name)) {
        const file = relative(root, path);
        solutions.set(file, { file, path, saves: [] });
      }
    }
  }
  visit(root);
  if (!history) return solutions;

  const archive = realpathSync(history);
  for (const folder of readdirSync(archive, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue;
    const dir = join(archive, folder.name);
    try {
      // Resolve only exact resources already found under the chosen practice root.
      const data = historyIndex.parse(JSON.parse(readText(join(dir, "entries.json"), 1024 * 1024)));
      const path = fileURLToPath(data.resource);
      const solution = solutions.get(relative(root, path));
      if (!solution || solution.path !== path) continue;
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
  return solutions;
}

export function revision(solution: Solution, id: string) {
  const path = id === "current" ? solution.path : solution.saves.find(save => save.id === id)?.path;
  if (!path) throw new Error("Unknown revision for this file.");
  return readText(path, 128 * 1024);
}
