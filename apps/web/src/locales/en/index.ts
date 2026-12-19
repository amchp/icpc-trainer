import { en as core } from "./core.js";
import { animations } from "./animations.js";
import { dataStructures } from "./dataStructures.js";
import { introduction } from "./introduction.js";
import { programmingFundamentals } from "./programmingFundamentals.js";
import { timeComplexity } from "./timeComplexity.js";

export const en = { ...core, animations, dataStructures, introduction, programmingFundamentals, timeComplexity } as const;
