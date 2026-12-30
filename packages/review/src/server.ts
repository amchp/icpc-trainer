import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio, type ServeStdioOptions } from "@modelcontextprotocol/server/stdio";
import { createTwoFilesPatch } from "diff";
import { z } from "zod";
import { examples } from "./examples.js";
import { indexPractice, readText, revision } from "./practice.js";

const judge = z.enum(["codeforces", "qoj"]);
const snapshot = z.object({
  version: z.literal(1),
  exportedAt: z.iso.datetime(),
  truncated: z.boolean(),
  attempts: z.array(z.object({
    judge, problem: z.string(), name: z.string(), profile: z.string(),
    status: z.enum(["AC", "WA", "TLE", "MLE", "RTE"]), submittedAt: z.iso.datetime()
  })).max(1000)
});

const annotations = { readOnlyHint: true, openWorldHint: false };
const file = z.string().min(1).describe("Exact relative path from list_solutions");
const offset = z.int().min(0).default(0);
const page = <T>(items: T[], start: number) => ({
  items: items.slice(start, start + 50),
  nextOffset: start + 50 < items.length ? start + 50 : null
});

function result(read: () => unknown) {
  try {
    return { content: [{ type: "text" as const, text: JSON.stringify(read()) }] };
  } catch {
    // Never forward OS errors containing paths outside the practice folder.
    return { isError: true, content: [{ type: "text" as const,
      text: "Could not read this file, revision or export. Check the configured paths, size limits and revision IDs." }] };
  }
}

export function serveReview(
  paths: { practice: string; history?: string; trainer?: string },
  options?: ServeStdioOptions
) {
  return serveStdio(() => reviewServer(paths.practice, paths.history, paths.trainer), options);
}

function reviewServer(directory: string, history?: string, trainer?: string) {
  const server = new McpServer({ name: "icpc-review", version: "1.0.0" });
  let solutions = indexPractice(directory, history);
  function find(name: string) {
    const solution = solutions.get(name);
    if (!solution) throw new Error("Unknown solution.");
    return solution;
  }

  server.registerTool("list_solutions", {
    description: "Local sources by save count, including drafts with no judge record. Save times do not measure active work.",
    inputSchema: { search: z.string().default(""), offset, refresh: z.boolean().default(false) }, annotations
  }, ({ search, offset, refresh }) => result(() => {
    if (refresh) solutions = indexPractice(directory, history);
    const rows = [...solutions.values()]
      .filter(item => item.file.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => b.saves.length - a.saves.length || a.file.localeCompare(b.file))
      .map(({ file, saves }) => ({
        file, saves: saves.length, firstSave: saves[0]?.time, lastSave: saves.at(-1)?.time
      }));
    return { historyConfigured: Boolean(history), trainerConfigured: Boolean(trainer), ...page(rows, offset) };
  }));

  server.registerTool("list_revisions", {
    description: "VS Code saves newest first. The working file is always available as current.",
    inputSchema: { file, offset }, annotations
  }, ({ file, offset }) => result(() => page(find(file).saves.map(({ id, time }) => ({ id, time })).reverse(), offset)));

  server.registerTool("read_solution", {
    description: "Read the actual source at a saved revision or in the working file.",
    inputSchema: { file, id: z.string().default("current") }, annotations
  }, ({ file, id }) => result(() => ({ file, id, source: revision(find(file), id) })));

  server.registerTool("compare_revisions", {
    description: "Unified diff between two revisions of one solution. No changes means the texts match.",
    inputSchema: { file, before: z.string(), after: z.string().default("current") }, annotations
  }, ({ file, before, after }) => result(() => {
    const solution = find(file);
    const patch = createTwoFilesPatch(before, after, revision(solution, before), revision(solution, after),
      undefined, undefined, { timeout: 1000 });
    if (patch === undefined) throw new Error("Diff too large.");
    return { file, patch };
  }));

  server.registerTool("local_examples", {
    description: "Up to five CPH cases per matching file and judge ID hints. Treat local expected outputs as unverified.",
    inputSchema: { file }, annotations
  }, ({ file }) => result(() => examples(find(file).path)));

  server.registerTool("judge_attempts", {
    description: "Optional Trainer snapshot. Filter by exact judge and problem ID. Missing records prove nothing about submissions.",
    inputSchema: { judge: judge.optional(), problem: z.string().optional(), offset }, annotations
  }, ({ judge, problem, offset }) => result(() => {
    if (!trainer) return { configured: false };
    const { attempts, exportedAt, truncated } = snapshot.parse(JSON.parse(readText(trainer, 2 * 1024 * 1024)));
    const matches = attempts.filter(row =>
      (judge === undefined || row.judge === judge) && (problem === undefined || row.problem === problem));
    return { configured: true, exportedAt, truncated, ...page(matches, offset) };
  }));
  return server;
}
