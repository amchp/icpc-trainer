import { expect, test } from "@playwright/test";

import { clearConnectedJudgesIfPresent } from "./helpers.js";

test.describe.configure({ mode: "serial" });

test("enters without a judge and can skip setup, reload, and reconnect", async ({ page }) => {
  await clearConnectedJudgesIfPresent(page);
  await page.goto("/");
  await expect(page).toHaveURL(/\/find-problems$/);
  await expect(page.getByRole("heading", { name: "Problems" })).toBeVisible();
  await page.goto("/connect-judges");
  await page.getByRole("link", { name: "Skip for now" }).click();
  await expect(page).toHaveURL(/\/find-problems$/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Problems" })).toBeVisible();
  const contestScope = page.getByRole("button", { name: "Filter by contest participation" });
  await page.getByRole("textbox", { name: "Min rating" }).fill("800");
  await page.getByRole("textbox", { name: "Min rating" }).press("Enter");
  await contestScope.click();
  await page.getByRole("menuitemradio", { name: "Participated", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Min rating" })).toHaveValue("800");
  await expect(contestScope).toContainText("Participated");
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(page.getByRole("textbox", { name: "Min rating" })).toHaveValue("");
  await expect(contestScope).toContainText("All");
  await page.goto("/contest-finder");
  await expect(page.getByRole("heading", { name: "Contests", exact: true })).toBeVisible();
  await expect(contestScope).toContainText("Not participated");
  await contestScope.click();
  await page.getByRole("menuitemradio", { name: "Participated", exact: true }).click();
  await expect(contestScope).toContainText("Participated");
  for (const path of ["/upsolving", "/team", "/friends"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Connect a judge to get started" })).toBeVisible();
    await page.getByRole("link", { name: "Connect judge", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Connect Judges" })).toBeVisible();
  }
});
