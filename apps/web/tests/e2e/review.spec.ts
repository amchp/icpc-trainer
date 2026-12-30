import { expect, test } from "@playwright/test";

test("download a review snapshot from Judges", async ({ page }) => {
  await page.goto("/judges");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /Download review JSON|Descargar JSON de revisión/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("icpc-review.json");
  const stream = await file.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  expect(JSON.parse(Buffer.concat(chunks).toString())).toEqual({
    version: 1, exportedAt: expect.any(String), truncated: expect.any(Boolean), attempts: expect.any(Array)
  });
});
