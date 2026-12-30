import { lstatSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { z } from "zod";
import { readText } from "./practice.js";

const problem = z.object({
  url: z.string().optional(),
  tests: z.array(z.object({ input: z.string(), output: z.string() }))
});

function identify(url = "") {
  if (!URL.canParse(url)) return null;
  const { hostname, pathname } = new URL(url);
  if (hostname === "codeforces.com" || hostname === "www.codeforces.com") {
    const match = /^\/problemset\/problem\/(\d+)\/([a-z]\d*)\/?$/i.exec(pathname)
      ?? /\/(?:contest|gym)\/(\d+)\/problem\/([a-z]\d*)\/?$/i.exec(pathname);
    if (match) return { judge: "codeforces", problem: match[1]! + match[2]!.toUpperCase() };
  }
  if (hostname === "qoj.ac") {
    const match = /^\/(?:contest\/\d+\/)?problem\/(\d+)\/?$/.exec(pathname);
    if (match) return { judge: "qoj", problem: match[1] };
  }
  return null;
}

export function examples(path: string) {
  const dir = join(dirname(path), ".cph");
  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  // The recorded srcPath may refer to a previous machine. Never follow it.
  const prefix = "." + basename(path) + "_";
  return readdirSync(dir)
    .filter(name => name.startsWith(prefix) && /^[a-f0-9]{32}\.prob$/i.test(name.slice(prefix.length)))
    .slice(0, 3)
    .flatMap(name => {
      try {
        const data = problem.parse(JSON.parse(readText(join(dir, name), 128 * 1024)));
        return [{ match: identify(data.url), tests: data.tests.slice(0, 5) }];
      } catch {
        // A stale, oversized or malformed entry must not hide other examples.
        return [];
      }
    });
}
