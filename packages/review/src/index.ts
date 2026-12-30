import { parseArgs } from "node:util";
import { serveReview } from "./server.js";

const { values } = parseArgs({ options: {
  practice: { type: "string" },
  history: { type: "string" }
} });
const { practice, history } = values;
if (!practice) throw new Error("Pass --practice with the path to your solutions folder.");
serveReview({ practice, history });
