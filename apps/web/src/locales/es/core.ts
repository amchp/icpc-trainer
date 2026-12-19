import { auth } from "./auth.js";
import { common } from "./common.js";
import { contests } from "./contests.js";
import { contestFinder } from "./contestFinder.js";
import { findProblems } from "./findProblems.js";
import { judges } from "./judges.js";
import { leaderboard } from "./leaderboard.js";
import { resources } from "./resources.js";
import { roster } from "./roster.js";
import { shell } from "./shell.js";
import { training } from "./training.js";
import { upsolving } from "./upsolving.js";

export const es = { auth, common, contests, contestFinder, findProblems, judges, leaderboard, resources, roster, shell, training, upsolving } as const;
