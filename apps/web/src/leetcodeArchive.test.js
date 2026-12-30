import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { expect, it, vi } from "vitest";
import { solvedSlugs } from "./leetcodeResponse.js";

const html = readFileSync("public/tutorials/leetcode-archive.html", "utf8");

function reader(language = "en", embedded = true) {
  const postMessage = vi.fn();
  const { window } = new JSDOM(html, {
    url: "https://example.test/#" + language,
    runScripts: "dangerously",
    beforeParse(window) {
      window.TextDecoder = TextDecoder;
      if (embedded) window.parent = { postMessage };
    }
  });
  const get = id => window.document.getElementById(id);
  return {
    get, window, postMessage,
    async load(entries) {
      const file = { size: 100, text: async () => JSON.stringify({ log: { entries } }) };
      Object.defineProperty(get("file"), "files", { value: [file], configurable: true });
      await get("file").onchange();
      return postMessage.mock.lastCall[0].json;
    }
  };
}

function entry(body, url = "https://leetcode.com/graphql/") {
  return {
    request: { url, postData: { text: "private request" } },
    response: { status: 200, content: { text: JSON.stringify(body) } }
  };
}
function page(offset) {
  const questions = Array.from({ length: Math.min(50, 415 - offset) }, (_, i) => ({
    titleSlug: "problem-" + (offset + i), questionStatus: "SOLVED", difficulty: "Medium", extra: "private fields"
  }));
  return entry({ data: { problemsetQuestionListV2: { questions, totalLength: 415 } } });
}

it("combines nine solved pages, counts overlap once and copies only import fields", async () => {
  const { get, load } = reader();
  const pages = Array.from({ length: 9 }, (_, i) => page(i * 50));
  await load([pages[0], pages[0]]);
  expect(get("status").textContent).toContain("Missing 365");
  const text = await load([...pages, pages[0], entry({ data: { matchedUser: { username: "private" } } })]);
  const result = solvedSlugs(text);
  expect(result.solves.size).toBe(415);
  expect(result.solves.get("problem-414")).toBe("MEDIUM");
  expect(text).not.toContain("private");
  expect(get("status").textContent).toContain("415 unique solves");
  expect(get("download").hidden).toBe(true);
});

it("reads a dropped file inside the sandbox and forwards only the solved list", async () => {
  const { window, postMessage } = reader();
  const event = new window.Event("drop", { bubbles: true, cancelable: true });
  const har = JSON.stringify({ log: { entries: [page(400)] } });
  Object.defineProperty(event, "dataTransfer", { value: { files: [{ size: har.length, text: async () => har }] } });
  window.document.dispatchEvent(event);
  await vi.waitFor(() => expect(postMessage.mock.lastCall[0].json).not.toBe(""));
  expect(event.defaultPrevented).toBe(true);
  const [message, target] = postMessage.mock.lastCall;
  expect(target).toBe("https://example.test");
  expect(message.type).toBe("leetcode-solves");
  expect(solvedSlugs(message.json).solves.size).toBe(15);
  expect(JSON.stringify(postMessage.mock.calls)).not.toContain("private");
});

it("downloads one cleaned JSON on command and accepts it back into the reader", async () => {
  const { window } = reader("en", false);
  const entries = Array.from({ length: 9 }, (_, i) => page(i * 50));
  const source = { size: 100, text: async () => JSON.stringify({ log: { entries } }) };
  window.showOpenFilePicker = vi.fn().mockResolvedValue([{ getFile: async () => source }]);
  const click = vi.spyOn(window.HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  window.URL.createObjectURL = vi.fn(() => "blob:test");
  window.URL.revokeObjectURL = vi.fn();
  expect(window.showOpenFilePicker).not.toHaveBeenCalled();
  await window.downloadSolves();
  expect(click.mock.instances[0].download).toBe("leetcode-solves.json");
  const blob = window.URL.createObjectURL.mock.calls[0][0];
  const file = new window.FileReader();
  const contents = new Promise(resolve => { file.onload = () => resolve(file.result); });
  file.readAsText(blob);
  const text = await contents;
  expect(text).not.toContain("private");
  const importer = reader();
  importer.window.readExport(text);
  expect(solvedSlugs(importer.postMessage.mock.lastCall[0].json).solves.size).toBe(415);
  window.showOpenFilePicker.mockRejectedValueOnce(new Error("denied"));
  await window.downloadSolves();
  expect(click).toHaveBeenCalledTimes(1);
  expect(window.document.querySelector("#status").textContent).toContain("Choose the file");
});

it("ignores unrelated domains, bad responses, invalid slugs and unsolved rows, including in batches", async () => {
  const { load } = reader();
  const body = { data: { questionList: { total: 5000, questions: [
    { titleSlug: "two-sum", status: "ac", difficulty: "private" },
    { titleSlug: "not-solved", status: "TRIED" },
    { titleSlug: "../invalid", status: "AC" }
  ] } } };
  const batch = entry([body, { data: { matchedUser: {} } }]);
  batch.response.content = { encoding: "base64", text: btoa(batch.response.content.text) };
  const other = JSON.parse(page(0).response.content.text);
  const failed = page(0);
  failed.response.status = 403;
  const text = await load([batch, failed, entry(other, "https://leetcode.com.example.com/graphql/"),
    entry(other, "https://leetcode.com/api/"), entry({ ...other, errors: [{}] }), entry(null)]);
  expect(JSON.parse(text).data.questionList).toEqual({ questions: [{ titleSlug: "two-sum", status: "AC" }] });
});

it("clears previous results on sensitive or empty exports and explains the failure in Spanish", async () => {
  const { get, load } = reader("es");
  await load([page(0)]);
  expect(get("status").textContent).toContain("Faltan 365");
  const sensitive = page(0);
  sensitive.request.headers = [{ name: "Authorization", value: "private" }];
  expect(await load([page(0), sensitive])).toBe("");
  expect(get("status").textContent).toContain("datos privados");
  expect(get("download").hidden).toBe(true);
  expect(await load([entry({ data: { count: 415 } })])).toBe("");
  expect(get("status").textContent).toContain("No hay respuestas");
});

function statusRow(id, level = 1, status = "ac") {
  return {
    stat: { question__title_slug: "problem-" + id, question__title: "private title" },
    difficulty: { level }, status, paid_only: true, extra: "private metadata"
  };
}

it("reads a single account JSON containing 415 accepted solves and unsolved catalog rows", async () => {
  const { window, postMessage } = reader();
  const input = {
    user_name: "private handle", num_solved: 415, num_total: 4200,
    stat_status_pairs: [
      ...Array.from({ length: 415 }, (_, i) => statusRow(i, i % 3 + 1)),
      ...Array.from({ length: 3785 }, (_, i) => statusRow(415 + i, 2, i % 2 ? "notac" : null)),
      statusRow(0)
    ]
  };
  const text = JSON.stringify(input);
  await window.readFile({ size: text.length, text: async () => text });
  const result = solvedSlugs(postMessage.mock.lastCall[0].json);
  expect(result.total).toBe(415);
  expect(result.solves.size).toBe(415);
  expect([...result.solves.values()].slice(0, 3)).toEqual(["EASY", "MEDIUM", "HARD"]);
  expect(result.solves.has("problem-415")).toBe(false);
  expect(JSON.stringify(postMessage.mock.calls)).not.toContain("private");
});

it("flags partial status files, rejects malformed slugs and clears the preview for signed-out files", async () => {
  const { get, window, postMessage } = reader();
  const rows = [statusRow(1, 9, "AC"), statusRow(2, 2, "notac"), statusRow("../bad"), null];
  const load = async pairs => window.readFile({ size: 200, text: async () =>
    JSON.stringify({ stat_status_pairs: pairs, num_solved: 415, num_total: 4200 }) });
  await load(rows);
  const result = solvedSlugs(postMessage.mock.lastCall[0].json);
  expect([...result.solves]).toEqual([["problem-1", null]]);
  expect(get("status").textContent).toContain("Missing 414");
  await load([statusRow(2, 3, null)]);
  expect(get("status").textContent).toContain("Sign in");
  expect(postMessage.mock.lastCall[0].json).toBe("");
});

it.each(["en", "es"])("previews a full plain-text paste locally and rejects HTML in %s", language => {
  const { window, get, postMessage } = reader(language);
  const paste = text => {
    const event = new window.Event("paste", { bubbles: true, cancelable: true });
    const getData = vi.fn(() => text);
    Object.defineProperty(event, "clipboardData", { value: { getData } });
    get("paste").dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(getData).toHaveBeenCalledWith("text/plain");
    expect(get("paste").value).toBe("");
    return postMessage.mock.lastCall[0].json;
  };
  const list = { user_name: "private name", num_solved: 415,
    stat_status_pairs: Array.from({ length: 415 }, (_, i) => statusRow(i)) };
  const json = paste("\uFEFF" + JSON.stringify(list, null, 2) + "\n");
  expect(solvedSlugs(json).solves.size).toBe(415);
  expect(paste("<html><body>private</body></html>")).toBe("");
  expect(get("status").textContent).toContain("HTML");
  expect(paste("{truncated")).toBe("");
  expect(get("status").textContent).toContain("Ctrl+A");
  expect(JSON.stringify(postMessage.mock.calls)).not.toContain("private");
});
