import { readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

// Only the public slug and tag names belong in the web asset.
const input = process.argv[2];
assert(input, "Usage: node scripts/import-leetcode-topics.mjs <leetcode-topics.json>");
const questions = JSON.parse(await readFile(input, "utf8"));
assert(Array.isArray(questions) && questions.length > 0, "Expected a list of LeetCode questions");
const topics = new Map();
for (const { titleSlug, topicTags } of questions) {
  assert.match(titleSlug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert(!topics.has(titleSlug), `Repeated slug: ${titleSlug}`);
  assert(Array.isArray(topicTags), `Missing topics for ${titleSlug}`);
  const names = topicTags.map(({ name }) => {
    assert(typeof name === "string" && name.trim() && !name.includes(","), `Invalid topic for ${titleSlug}`);
    return name.trim();
  });
  topics.set(titleSlug, [...new Set(names)].sort());
}

const lines = [...topics.keys()].sort().filter(slug => topics.get(slug).length)
  .map(slug => `  ${JSON.stringify(slug)}: ${JSON.stringify(topics.get(slug))}`);
assert(lines.length, "No tagged questions found");
await writeFile(new URL("../apps/web/src/leetcodeTopics.json", import.meta.url), "{\n" + lines.join(",\n") + "\n}\n");
console.log(`Tagged ${lines.length} of ${topics.size} LeetCode problems.`);
