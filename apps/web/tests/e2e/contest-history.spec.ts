import { expect, test } from "@playwright/test";
import { selectLocale } from "./helpers.js";

test("opens the localized history icon without a document reload or a second standings query", async ({ page }, testInfo) => {
  const contest = {
    id: 7, judge: "codeforces", judgeId: "42", name: "Practice Round",
    durationSeconds: 7200, link: "https://codeforces.com/contest/42",
    problemCount: 6, solvedCount: 3, averageSolvePercentage: 50, updatedAt: "2026-12-01T00:00:00Z"
  };
  await page.route("**/trpc/*upsolving.contests*", async route => {
    const response = await route.fetch();
    const batch = await response.json();
    const methods = new URL(route.request().url()).pathname.split("/").at(-1)!.split(",");
    batch[methods.indexOf("upsolving.contests")] = { result: { data: { contests: [contest] } } };
    await route.fulfill({ response, json: batch });
  });
  let requests = 0;
  await page.route("**/trpc/contestFinder.detail?*", async route => {
    requests++;
    await route.fulfill({ json: { result: { data: {
      name: contest.name, link: contest.link, timeline: { state: "unofficial" }, catalog: []
    } } } });
  });
  await page.goto("/contests");
  await selectLocale(page, "en");
  const history = page.getByRole("link", { name: "Open history for Practice Round" });
  await expect(page.getByRole("cell").last().getByRole("link")).toHaveAccessibleName("Open history for Practice Round");
  await expect(history).toHaveAttribute("title", "Open history for Practice Round");
  await testInfo.attach("Contest history action", { body: await page.getByRole("table").screenshot(), contentType: "image/png" });
  await selectLocale(page, "es");
  const spanish = page.getByRole("link", { name: "Abrir historial de Practice Round" });
  await expect(spanish).toHaveAttribute("title", "Abrir historial de Practice Round");
  let reloads = 0;
  page.on("request", request => { if (request.resourceType() === "document") reloads++; });
  await spanish.press("Enter");
  await expect(page).toHaveURL(/\/contests\/codeforces\/42$/);
  await expect(page.getByText(/Estos envíos se hicieron fuera/)).toBeVisible();
  await page.goBack();
  await spanish.click();
  await expect(page.getByText(/Estos envíos se hicieron fuera/)).toBeVisible();
  expect(requests).toBe(1);
  expect(reloads).toBe(0);
  await selectLocale(page, "en");
  await expect(page.getByText(/These submissions were made outside/)).toBeVisible();
});
