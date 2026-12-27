import { expect, test, type Locator } from "@playwright/test";
import { signIn } from "./auth";

async function expectContainedScroll(content: Locator, width: number) {
  await expect(content).toBeVisible();
  await expect
    .poll(() =>
      content.evaluate((element) => {
        const scroller = element.parentElement!;
        scroller.scrollLeft = scroller.scrollWidth;
        const scrolls = scroller.scrollLeft > 0;
        scroller.scrollLeft = 0;
        return { width: document.documentElement.scrollWidth, scrolls };
      }),
    )
    .toEqual({ width, scrolls: true });
}

async function expectOptionsFit(select: Locator) {
  expect(
    await select.evaluate((element: HTMLSelectElement) => {
      const style = getComputedStyle(element);
      const canvas = document.createElement("canvas").getContext("2d")!;
      canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const available =
        element.clientWidth -
        parseFloat(style.paddingInlineStart) -
        parseFloat(style.paddingInlineEnd);
      return Math.floor(
        available -
          Math.max(
            ...Array.from(
              element.options,
              (option) => canvas.measureText(option.text).width,
            ),
          ),
      );
    }),
  ).toBeGreaterThanOrEqual(0);
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 412, height: 915 },
]) {
  test(`contains wide views and fits dropdown labels at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await signIn(page);

    await page.goto("/accounts");
    await expectContainedScroll(
      page.getByRole("table", { name: "Accounts" }),
      viewport.width,
    );
    await page.getByRole("link", { name: /^Northstar Health/ }).click();
    await page
      .getByRole("navigation", { name: "Detail sections" })
      .getByRole("link", { name: "Asks" })
      .click();
    await page
      .getByRole("button", { name: "Edit Support audit log export" })
      .click();
    const kind = page
      .getByRole("dialog", { name: "Edit ask" })
      .getByRole("combobox", { name: "Kind", exact: true });
    await kind.selectOption("Integration Promise");
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await expectOptionsFit(kind);

    await page.goto("/deployments");
    await expectContainedScroll(
      page.locator('[aria-label="Deployment stage board"]'),
      viewport.width,
    );
    const stage = page.getByRole("combobox", {
      name: "Stage for Safety escalation evals",
    });
    await expect(stage).toHaveValue("Validation");
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await expectOptionsFit(stage);
  });
}
