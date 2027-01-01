import { expect, test } from "@playwright/test";
import { selectLocale } from "./helpers.js";

test("loads LeetCode topics in the browser and preserves the selected tag on reload", async ({ page }) => {
  const catalog = {
    checkedAt: Date.now(),
    entries: [
      { id: 1, slug: "two-sum", name: "Two Sum", rating: 900 },
      { id: 2, slug: "climbing-stairs", name: "Climbing Stairs", rating: 1100 }
    ]
  };
  await page.route("**/trpc/*findProblems.leetcode*", async route => {
    const response = await route.fetch();
    const batch = await response.json();
    const methods = new URL(route.request().url()).pathname.split("/").at(-1)!.split(",");
    // Strict Mode can request the catalog twice in a single batch.
    methods.forEach((method, index) => {
      if (method === "findProblems.leetcode") batch[index] = { result: { data: catalog } };
    });
    await route.fulfill({ response, json: batch });
  });

  await page.goto("/find-problems?judges=leetcode&status=all");
  await selectLocale(page, "en");
  await expect(page.getByRole("link", { name: "Two Sum" })).toBeVisible();
  await page.getByRole("button", { name: "Filter by tag" }).click();
  await page.getByRole("searchbox", { name: "Search tags" }).fill("dp");
  await expect(page.getByText("Also known as DP")).toBeVisible();
  await page.getByRole("menuitemcheckbox", { name: "Dynamic Programming" }).click();
  await expect(page.getByLabel("1 problem", { exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("tags")).toBe("Dynamic Programming");
  await page.reload();
  await expect(page.getByRole("link", { name: "Climbing Stairs" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Two Sum" })).toHaveCount(0);
});
