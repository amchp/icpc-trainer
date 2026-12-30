export interface ProblemLink {
  key: string;
  title: string;
  catalog?: { judge: "codeforces" | "qoj"; id: string };
}

const words = (slug: string) => slug.replace(/[-_]+/g, " ").trim()
  .replace(/(^|\s)\p{L}/gu, c => c.toUpperCase());

// Shared by the form and the API. No network requests, redirects or page scraping.
function parseWebLink(input: string): URL | undefined {
  const value = input.trim();
  if (!/^https?:\/\/[^/\s]/i.test(value) || /[\s\\\x00-\x1f]/.test(value) || value.length > 2048) return;
  let url: URL;
  try { url = new URL(value); } catch { return; }
  if (url.username || url.password || !url.hostname.includes(".") || url.hostname.split(".").some(part => !part)) return;
  return url;
}

export function parseContestLink(input: string): URL | undefined {
  const url = parseWebLink(input);
  if (!url || (url.pathname === "/" && !url.search && !url.hash)) return;
  return url;
}

export function parseProblemLink(input: string): ProblemLink | undefined {
  const url = parseWebLink(input);
  if (!url) return;
  const host = url.hostname.replace(/^www\./, "");
  const path = url.pathname.replace(/\/+$/, "");
  if (host === "leetcode.com" || host === "leetcode.cn") {
    const slug = path.match(/^\/(?:contest\/[^/]+\/)?problems\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\/.*)?$/i)?.[1]?.toLowerCase();
    if (!slug) return;
    return { key: "leetcode/" + slug, title: words(slug) };
  }
  if (host === "codeforces.com") {
    const match = path.match(/^\/problemset\/problem\/(\d+)\/([a-z]\d*)$/i)
      ?? path.match(/^\/(?:contest|gym)\/(\d+)\/problem\/([a-z]\d*)$/i);
    if (!match) return;
    const id = match[1]! + match[2]!.toUpperCase();
    return { key: "cf/" + id, title: id, catalog: { judge: "codeforces", id } };
  }
  const qoj = host === "qoj.ac" && path.match(/\/problem\/(\d+)$/)?.[1];
  if (qoj) return { key: "qoj/" + qoj, title: "Problem " + qoj, catalog: { judge: "qoj", id: qoj } };
  const atcoder = host === "atcoder.jp" && path.match(/\/tasks\/([\w-]+)$/)?.[1];
  if (atcoder) return { key: "atcoder/" + atcoder, title: words(atcoder).toUpperCase() };
  const cses = host === "cses.fi" && path.match(/\/task\/(\d+)$/)?.[1];
  if (cses) return { key: "cses/" + cses, title: "Task " + cses };

  // Arbitrary judges can identify a problem by path, query or a client-side route.
  for (const param of [...url.searchParams.keys()]) {
    if (/^(utm_.*|fbclid|gclid)$/i.test(param)) url.searchParams.delete(param);
  }
  url.searchParams.sort();
  const route = /^#(?:!|\/)/.test(url.hash) ? url.hash : "";
  if (!path && !url.search && !route) return;
  const slug = route.split("/").pop() || url.searchParams.get("id") || path.split("/").pop() || url.searchParams.values().next().value;
  try {
    return {
      key: url.host.replace(/^www\./, "") + path + url.search + route,
      title: words(decodeURIComponent(slug || "Problem")).slice(0, 200) || "Problem"
    };
  } catch { return; }
}
