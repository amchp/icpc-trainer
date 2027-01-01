import { contestDetail } from "./contestDetail.js";
import { recap } from "./recap.js";
import { judgeSetup } from "./judgeSetup.js";
import { judgeTutorial } from "./judgeTutorial.js";
import { weak } from "./weakTopics.js";
import { leetcodeSetup } from "./leetcodeSetup.js";
import { en as core } from "./core.js";
import { animations } from "./animations.js";
import { dataStructures } from "./dataStructures.js";
import { introduction } from "./introduction.js";
import { programmingFundamentals } from "./programmingFundamentals.js";
import { timeComplexity } from "./timeComplexity.js";

export const en = {
  ...core,
  contests: { ...core.contests, ...contestDetail },
  recap,
  judges: { ...core.judges, ...judgeSetup, ...judgeTutorial },
  training: { ...core.training, weak, leetcode: { ...core.training.leetcode, ...leetcodeSetup } },
  animations, dataStructures, introduction, programmingFundamentals, timeComplexity
} as const;
