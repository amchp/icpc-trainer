import { leetcodeSetup as en } from "../locales/en/leetcodeSetup.js";
import { leetcodeSetup as es } from "../locales/es/leetcodeSetup.js";
import { i18n } from "./i18n.js";

i18n.addResourceBundle("en", "training", { leetcode: en }, true);
i18n.addResourceBundle("es", "training", { leetcode: es }, true);
