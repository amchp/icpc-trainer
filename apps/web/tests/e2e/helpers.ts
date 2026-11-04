import { clerk } from "@clerk/testing/playwright";
import { expect, type Page } from "@playwright/test";

export const selectLocale = async (page: Page, locale: "en" | "es"): Promise<void> => {
  await clerk.loaded({ page });
  const language = page.getByRole("combobox", { name: /^(Choose language|Elegir idioma)$/ });
  const userMenu = page.getByRole("button", { name: "Open user menu", exact: true });
  await expect(language.or(userMenu)).toBeVisible();
  if (await language.isVisible()) {
    await language.selectOption(locale);
  } else if (await page.locator("html").getAttribute("lang") !== locale) {
    const switchLanguage = page.getByRole("menuitem", { name: /^(Switch to English|Cambiar a español)$/ });
    // Clerk can finish mounting its popover after the header first appears.
    await expect(async () => {
      if (!(await switchLanguage.isVisible())) await userMenu.click();
      await expect(switchLanguage).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 5_000 });
    await page.getByRole("menuitem", { name: locale === "en" ? "Switch to English" : "Cambiar a español", exact: true }).click();
  }
  await expect(page.locator("html")).toHaveAttribute("lang", locale);
};

export const waitForVisibleHeading = async (
  page: Page,
  name: string,
  timeout = 5_000
): Promise<boolean> => {
  try {
    await page.getByRole("heading", { name, exact: true }).waitFor({ state: "visible", timeout });
    return true;
  } catch {
    return false;
  }
};

export const clearConnectedJudgesIfPresent = async (page: Page): Promise<void> => {
  await page.goto("/judges");
  await selectLocale(page, "en");

  if (!(await waitForVisibleHeading(page, "Judges", 10_000))) {
    await expect(page.getByRole("heading", { name: "Connect Judges" })).toBeVisible();
    return;
  }

  const clearButton = page.getByRole("button", { name: "Clear all connected judges" });
  if (await clearButton.isEnabled()) {
    await clearButton.click();
    await expect(clearButton).toBeDisabled({ timeout: 15_000 });
  }
};
