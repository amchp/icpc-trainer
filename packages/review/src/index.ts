import { parseArgs } from "node:util";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { reviewServer } from "./server.js";

const { values } = parseArgs({ options: {
  practice: { type: "string" },
  history: { type: "string" },
  trainer: { type: "string" }
} });
if (!values.practice) throw new Error("Pass --practice with the path to your solutions folder.");
await reviewServer(values.practice, values.history, values.trainer).connect(new StdioServerTransport());
