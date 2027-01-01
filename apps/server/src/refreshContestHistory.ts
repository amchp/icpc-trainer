import { createClient } from "@libsql/client";
import { parseArgs } from "node:util";
import { refreshModes } from "../judges/contestHistoryRefresh.js";

const { values } = parseArgs({ options: {
  after: { type: "string", default: "0" },
  limit: { type: "string", default: "30" },
  apply: { type: "boolean", default: false }
} });
const after = Number(values.after), limit = Number(values.limit);
const url = process.env.ICPC_TRAINER_DATABASE_URL;
if (!url || !Number.isSafeInteger(after) || after < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 300)
  throw Error("Set ICPC_TRAINER_DATABASE_URL, a nonnegative --after and --limit between 1 and 300.");
const db = createClient({ url, authToken: process.env.ICPC_TRAINER_DATABASE_AUTH_TOKEN });
try {
  console.log(await refreshModes(db, { after, limit, apply: values.apply }));
} catch {
  console.error("Refresh stopped. Verify database access and judge availability before resuming after the last completed handle.");
  process.exitCode = 1;
} finally {
  db.close();
}
