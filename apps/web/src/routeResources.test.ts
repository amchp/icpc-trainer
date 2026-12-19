import { expect, it } from "vitest";

import { i18n } from "./i18n/i18n.js";
import { router } from "./router.js";

it("loads bilingual catalogs with the requested guide and its shared controls", async () => {
  await router.navigate({ to: "/" });
  for (const namespace of ["introduction", "programmingFundamentals", "timeComplexity", "graphTheory", "animations"]) {
    expect(i18n.hasResourceBundle("en", namespace)).toBe(false);
  }

  await router.navigate({ to: "/resources/introduction" });
  for (const locale of ["en", "es"]) {
    expect(i18n.hasResourceBundle(locale, "introduction")).toBe(true);
    expect(i18n.hasResourceBundle(locale, "programmingFundamentals")).toBe(true);
    expect(i18n.hasResourceBundle(locale, "timeComplexity")).toBe(false);
    expect(i18n.hasResourceBundle(locale, "animations")).toBe(false);
  }
});
