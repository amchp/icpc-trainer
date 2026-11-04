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
    await expect(activities.getByRole("link")).toHaveCount(2);
    await expect(activities.getByRole("link", { name: "Connect a judge", exact: true })).toHaveAttribute("href", "/connect-judges");
    await expect(activities.getByRole("link", { name: "Learn", exact: true })).toHaveAttribute("href", "/resources");

    await page.evaluate(async () => {
      const modulePath = "/src/trpc.ts";
      const { trpc } = await import(/* @vite-ignore */ modulePath);
      const roster = await trpc.profiles.roster.query();
      if (roster.users.length === 0) {
        await trpc.profiles.add.mutate({ username: "home-menu-e2e", judge: "codeforces" });
      }
    });
    await page.reload();
    await expect(activities.getByRole("link")).toHaveCount(2);
    await expect(activities.getByRole("link", { name: "Add profiles", exact: true })).toHaveCount(0);
    await activities.getByRole("link", { name: "Learn", exact: true }).click();
    await expect(page).toHaveURL(/\/resources$/);
    await page.getByRole("link", { name: "Site help", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(activities.getByRole("link")).toHaveCount(2);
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
  await expect(page.getByRole("link", { name: "Learn", exact: true })).toBeVisible();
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
