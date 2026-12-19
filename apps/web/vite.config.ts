import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { promisify } from "node:util";
import { brotliCompress } from "node:zlib";
import { defineConfig } from "vite";

const compress = promisify(brotliCompress);

function preconnectApi(): import("vite").Plugin {
  let origin: string | undefined;
  return {
    name: "preconnect-api",
    apply: "build",
    configResolved({ env }) {
      const url = URL.parse(env.VITE_API_BASE_URL ?? "");
      if (url?.protocol === "https:") origin = url.origin;
    },
    transformIndexHtml() {
      if (origin) return [{
        tag: "link",
        attrs: { rel: "preconnect", href: origin, crossorigin: "anonymous" },
        injectTo: "head-prepend"
      }];
    }
  };
}

export default defineConfig({
  build: { manifest: true },
  envDir: "../..",
  envPrefix: ["VITE_", "CLERK_PUBLISHABLE_KEY"],
  resolve: {
    alias: {
      "@icpc-trainer/shared": fileURLToPath(new URL("../../packages/shared/src/index.ts", import.meta.url))
    }
  },
  plugins: [
    react(),
    tailwindcss(),
    preconnectApi(),
    {
      name: "production-assets",
      async writeBundle({ dir }, bundle) {
        if (!dir) return;
        // The favicon and header share a logo displayed at up to 36 CSS pixels.
        const { default: sharp } = await import("sharp");
        const logo = resolve(dir, "icpc_trainer.png");
        const icon = await sharp(await readFile(logo))
          .resize({ width: 108 })
          .png({ palette: true, effort: 10 })
          .toBuffer();
        await writeFile(logo, icon);
        await Promise.all(Object.keys(bundle).map(async (file) => {
          if (!/\.(js|css)$/.test(file)) return;
          const path = resolve(dir, file);
          const source = await readFile(path);
          if (source.length >= 1024) await writeFile(path + ".br", await compress(source));
        }));
      },
      async configurePreviewServer({ config, middlewares }) {
        const assets = resolve(config.root, config.build.outDir, config.build.assetsDir);
        const builtFiles = new Set((await readdir(assets)).map((file) => `/${config.build.assetsDir}/${file}`));
        middlewares.use((req, res, next) => {
          const path = req.url?.split("?")[0] ?? "";
          if (builtFiles.has(path) && /-[\w-]{8}\.(js|css)$/.test(path)) {
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
            res.setHeader("Vary", "Accept-Encoding");
            // Use precompressed files for ordinary browser requests. Vite handles other encodings.
            if (!req.headers.range && builtFiles.has(path + ".br") &&
              req.headers["accept-encoding"]?.split(",").some((encoding) => encoding.trim() === "br")) {
              req.url = path + ".br";
            }
          }
          next();
        });
      }
    }
  ],
  preview: {
    allowedHosts: ["icpc-trainer.site"]
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/trpc": "http://127.0.0.1:3773",
      "/health": "http://127.0.0.1:3773"
    }
  }
});
