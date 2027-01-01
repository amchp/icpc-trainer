import { expect, test } from "@playwright/test";

import { clearConnectedJudgesIfPresent } from "./helpers.js";

test.describe.configure({ mode: "serial" });

test("home offers connection setup and learning without a judge, even with saved profiles", async ({ page }) => {
  await clearConnectedJudgesIfPresent(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "What would you like to do?" })).toBeVisible();
  const originalProfiles = await page.evaluate(async () => {
    const modulePath = "/src/trpc.ts";
    const { trpc } = await import(/* @vite-ignore */ modulePath);
    const roster = await trpc.profiles.roster.query();
    return roster.users.map(({ username, judge }: { username: string; judge: string }) => ({ username, judge }));
  });

  try {
    await page.reload();
    const activities = page.getByRole("navigation", { name: "Choose your next activity" });
    await expect(page.getByRole("link", { name: "Connect a judge", exact: true })).toHaveAttribute("href", "/connect-judges");
    await expect(activities.getByRole("link", { name: "Guides", exact: true })).toHaveAttribute("href", "/resources");

    await page.evaluate(async () => {
      const modulePath = "/src/trpc.ts";
      const { trpc } = await import(/* @vite-ignore */ modulePath);
      const roster = await trpc.profiles.roster.query();
      if (roster.users.length === 0) {
        await trpc.profiles.add.mutate({ username: "home-menu-e2e", judge: "codeforces" });
      }
    });
    await page.reload();
    await expect(activities.getByRole("link", { name: "Profiles", exact: true })).toHaveAttribute("href", "/profiles");
    await activities.getByRole("link", { name: "Guides", exact: true }).click();
    await expect(page).toHaveURL(/\/resources$/);
    await page.getByRole("link", { name: "Site help", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(activities.getByRole("link", { name: "Connect a judge" })).toBeVisible();
    const help = page.getByRole("link", { name: "Site help", exact: true });
    await expect(help).toHaveText("?");
    await expect(help).not.toHaveAttribute("aria-haspopup");
  } finally {
    await page.evaluate(async (users) => {
      const modulePath = "/src/trpc.ts";
      const { trpc } = await import(/* @vite-ignore */ modulePath);
      await trpc.profiles.replace.mutate({ users });
    }, originalProfiles);
  }
});

test("enters without a judge and can skip setup, reload, and reconnect", async ({ page }) => {
  await clearConnectedJudgesIfPresent(page);
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { name: "What would you like to do?" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Connect a judge", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Guides", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Connect a judge", exact: true }).click();
  await expect(page).toHaveURL(/\/connect-judges$/);
  await page.getByRole("link", { name: "Skip for now" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "What would you like to do?" })).toBeVisible();
  await page.goto("/find-problems");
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
  for (const path of ["/upsolving", "/profiles", "/friends"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Connect a judge to get started" })).toBeVisible();
    await page.getByRole("link", { name: "Connect judge", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Connect Judges" })).toBeVisible();
  }
});

test("Practice fits its items and Home search opens the parent page for an integration", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("button", { name: "Practice" }).click();
  const menu = page.getByRole("menu", { name: "Practice" });
  await expect(menu.getByRole("menuitem", { name: /^Upsolving/ })).toHaveAttribute("href", "/find-problems?participation=participated");
  expect(await menu.evaluate(node => node.scrollHeight <= node.clientHeight)).toBe(true);
  await page.keyboard.press("Escape");

  const search = page.getByRole("searchbox", { name: "Search pages and guides" });
  await search.press("Enter");
  await expect(search).toBeFocused();
  await search.fill("LeetCode");
  const results = page.getByRole("navigation", { name: "Choose your next activity" });
  await expect(results.getByRole("link")).toHaveCount(1);
  await expect(results.getByRole("link", { name: "Judges" })).toHaveAttribute("href", "/judges");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/judges$/);
});

test("Home menu entries open participated problems and the MCP setup section", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto("/");
  await page.getByRole("link", { name: "Upsolving", exact: true }).click();
  await expect(page).toHaveURL(/\/find-problems\?participation=participated$/);
  await expect(page.getByRole("button", { name: "Filter by contest participation" })).toContainText("Participated");
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Practice" }).click();
  const sheet = page.getByRole("dialog", { name: "Practice" });
  await expect(sheet.locator('[aria-current="page"]')).toHaveAttribute("href", "/find-problems?participation=participated");
  await page.keyboard.press("Escape");
  await page.goBack();
  await page.getByRole("link", { name: "MCP connection" }).click();
  await expect(page).toHaveURL(/\/judges#mcp$/);
  await expect(page.locator("#mcp")).toBeFocused();
  await expect(page.getByRole("button", { name: "Show MCP connection" })).toBeInViewport();
});
