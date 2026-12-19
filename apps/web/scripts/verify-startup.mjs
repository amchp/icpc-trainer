import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { get } from "node:http";
import { fileURLToPath } from "node:url";
import { brotliDecompressSync } from "node:zlib";
import { preview } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = new URL("../dist/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL(".vite/manifest.json", dist), "utf8"));
// [manifest entry, maximum JS/CSS requests, maximum transferred KiB].
// Include the common shell in each cold route. Follow static imports only.
const budgets = [
  ["index.html", 4, 230],
  ["src/HomePage.tsx", 6, 230],
  ["src/FindProblemsRoute.tsx", 11, 245],
  ["src/ContestsRoute.tsx", 10, 245],
  ["src/LeaderboardRoute.tsx", 10, 245],
  ["src/ResourcesRoute.tsx", 9, 235],
  ["src/IntroductionPage.tsx", 16, 335],
  ["src/animations/AnimationLibraryPage.tsx", 7, 250],
];

function assetsFor(entry) {
  const seen = new Set();
  const assets = new Set();
  function visit(key) {
    if (seen.has(key)) return;
    seen.add(key);
    const chunk = manifest[key];
    assert.ok(chunk, `Missing Vite manifest entry for ${key}`);
    assets.add(chunk.file);
    for (const css of chunk.css ?? []) assets.add(css);
    for (const dependency of chunk.imports ?? []) visit(dependency);
  }
  visit("index.html");
  visit(entry);
  return assets;
}

function request(url) {
  return new Promise((resolve, reject) => {
    get(url, { headers: { "accept-encoding": "br" } }, (res) => {
      const parts = [];
      res.on("data", (chunk) => parts.push(chunk));
      res.on("error", reject);
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
    }).on("error", reject);
  });
}

const server = await preview({ root, preview: { host: "127.0.0.1", port: 0 } });
try {
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const page = await request(origin + "/resources");
  assert.equal(page.status, 200);
  assert.match(page.body.toString(), /id="root"/);
  assert.doesNotMatch(page.headers["cache-control"] ?? "", /immutable/);
  const iconPath = page.body.toString().match(/<link rel="icon"[^>]*href="([^"]+)"/)?.[1];
  assert.ok(iconPath, "Missing application icon");
  const icon = await request(new URL(iconPath, origin));
  assert.equal(icon.status, 200);
  assert.equal(icon.headers["content-type"], "image/png");
  assert.ok(icon.body.length <= 12 * 1024, `Shell logo exceeds 12 KiB: ${icon.body.length} bytes`);
  assert.ok(icon.body.readUInt32BE(16) >= 108, "Logo must support the 36px header at 3x");
  console.log(`${iconPath}: ${icon.body.length}/12288 bytes`);
  const sizes = new Map();
  for (const [entry, maxRequests, maxKiB] of budgets) {
    const assets = assetsFor(entry);
    let bytes = 0;
    for (const file of assets) {
      if (!sizes.has(file)) {
        const response = await request(origin + "/" + file);
        assert.equal(response.status, 200, file);
        assert.match(response.headers["cache-control"] ?? "", /immutable/, file);
        assert.match(response.headers.vary ?? "", /accept-encoding/i, file);
        const source = await readFile(new URL(file, dist));
        if (source.length >= 1024) {
          assert.equal(response.headers["content-encoding"], "br", file);
          assert.ok(brotliDecompressSync(response.body).equals(source), `Stale compressed file: ${file}`);
        }
        sizes.set(file, response.body.length);
      }
      bytes += sizes.get(file);
    }
    const summary = `${entry}: ${assets.size}/${maxRequests} requests, ${bytes}/${maxKiB * 1024} bytes`;
    console.log(summary);
    assert.ok(assets.size <= maxRequests && bytes <= maxKiB * 1024,
      `${summary} exceeds the cold load budget. Check eager imports:
${[...assets].join("\n")}`);
  }
} finally {
  await server.close();
}
