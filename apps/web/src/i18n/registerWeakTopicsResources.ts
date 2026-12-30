import { weak as en } from "../locales/en/weakTopics.js";
import { weak as es } from "../locales/es/weakTopics.js";
import { i18n } from "./i18n.js";

i18n.addResourceBundle("en", "training", { weak: en }, true);
i18n.addResourceBundle("es", "training", { weak: es }, true);
