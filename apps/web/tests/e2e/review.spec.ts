import { expect, test } from "@playwright/test";

test("Judges shows the configured MCP endpoint or an explicit disabled state", async ({ page }) => {
  await page.goto("/judges");
  await page.getByRole("button", { name: /Show MCP connection|Ver conexión MCP/ }).click();
  const endpoint = process.env.ICPC_TRAINER_MCP_URL;
  if (!endpoint) {
    await expect(page.getByText(/MCP access is disabled|El acceso MCP está desactivado/)).toBeVisible();
    return;
  }
  await expect(page.getByText(endpoint, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Copy URL|Copiar URL/ })).toBeVisible();
});
