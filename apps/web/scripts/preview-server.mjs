import { resolve } from "node:path";
import { createServer } from "vite";

export function createPreviewServer(api) {
  process.env.VITE_API_BASE_URL = api;
  const root = resolve(import.meta.dirname, "..");
  return createServer({
    root,
    server: {
      host: "127.0.0.1",
      port: 5173,
      strictPort: false,
      // Keep the private database outside Vite's workspace file access.
      fs: { allow: [root, resolve(root, "../../packages/shared"), resolve(root, "../../node_modules")] },
      proxy: { "/health": api, "/trpc": { target: api, ws: true } }
    }
  });
}
