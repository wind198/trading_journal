import assert from "node:assert/strict";

const STORAGE_KEY = "trading-journal:time-tables:v1";

export async function verifyTimeTable(page, origin, compact, screenshot) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const selected = (name) => page.getByRole("heading", { name, exact: true }).waitFor();
  const dialog = page.getByRole("dialog");
  const save = async () => {
    await button("Save").click();
    await dialog.waitFor({ state: "hidden" });
  };
  const createTable = async (name) => {
    await button("New timetable").click();
    await dialog.getByLabel("Name").fill(name);
    await save();
    await selected(name);
  };
  const raw = () => page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);

  await page.goto(origin + "/calculator");
  if (compact) {
    await button("Application menu").click();
    await page.getByRole("menuitem", { name: "Time Table" }).click();
  } else {
    await page
      .getByRole("navigation", { name: "Application" })
      .getByRole("link", { name: "Time Table" })
      .click();
  }
  await page.waitForURL("**/time-table");
  await page.getByText("Create a timetable to start").waitFor();

  const create = button("New timetable");
  await create.focus();
  await page.keyboard.press("Enter");
  await dialog.getByLabel("Name").waitFor();
  await page.keyboard.press("Enter");
  await dialog.getByRole("alert").getByText("Enter a timetable name", { exact: false }).waitFor();
  assert.equal(await raw(), null);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.textContent.includes("New timetable"));

  await createTable("Trading Day");
  await button("Add item").click();
  await dialog.getByLabel("Activity").fill("Market preparation");
  await dialog.getByLabel("Start").fill("06:00");
  await dialog.getByLabel("End").fill("06:00");
  await button("Save").click();
  await dialog.getByRole("alert").getByText("End time must be later", { exact: false }).waitFor();
  await dialog.getByLabel("End").fill("06:30");
  await dialog.getByLabel("Notes").fill("Review higher timeframe structure");
  await page.screenshot({ path: screenshot + "-editor.png" });
  await save();
  await page.getByText("Market preparation", { exact: true }).waitFor();
  await page.screenshot({ path: screenshot + "-schedule.png" });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

  await createTable("Working Day");
  await page.getByText("No activities yet.").waitFor();
  await button("Add item").click();
  await dialog.getByLabel("Activity").fill("Office work");
  await dialog.getByLabel("Day").selectOption("Monday");
  await save();

  const selector = page.getByLabel("Timetable", { exact: true });
  await selector.selectOption({ label: "Trading Day" });
  assert.deepEqual(
    await page.getByRole("list", { name: "Activities" }).getByRole("listitem").count(),
    1,
  );
  await button("Edit Market preparation").click();
  await dialog.getByLabel("Activity").fill("Discarded edit");
  await button("Cancel").click();
  await page.getByText("Market preparation", { exact: true }).waitFor();

  await button("Edit Market preparation").click();
  await dialog.getByLabel("Activity").fill("Market review");
  const snapshot = await raw();
  await page.evaluate((key) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (entry, value) {
      if (entry === key) throw new DOMException("Fixture quota exceeded", "QuotaExceededError");
      original.call(this, entry, value);
    };
    window.restoreTimetableStorage = () => {
      Storage.prototype.setItem = original;
    };
  }, STORAGE_KEY);
  await button("Save").click();
  await dialog.getByRole("alert").getByText("Unable to save", { exact: false }).waitFor();
  assert.equal(await dialog.getByLabel("Activity").inputValue(), "Market review");
  assert.equal(await raw(), snapshot);
  await page.evaluate(() => window.restoreTimetableStorage());
  await save();

  await page.reload();
  await selected("Trading Day");
  await page.getByText("Market review", { exact: true }).waitFor();
  await button("Rename timetable").click();
  await dialog.getByLabel("Name").fill("Trading Routine");
  await save();
  await selected("Trading Routine");

  await page.goto(origin + "/calculator");
  await page.goBack();
  await selected("Trading Routine");
  await button("Delete timetable").click();
  await dialog.getByText("and all its activities?", { exact: false }).waitFor();
  await button("Cancel").click();
  await selected("Trading Routine");
  await button("Delete timetable").click();
  await button("Delete").click();
  await selected("Working Day");
  await page.getByText("Office work", { exact: true }).waitFor();

  await button("Delete Office work").click();
  await button("Delete").click();
  await page.getByText("No activities yet.").waitFor();
  await button("Delete timetable").click();
  await button("Delete").click();
  await page.getByText("Create a timetable to start").waitFor();

  await page.evaluate((key) => localStorage.setItem(key, "{"), STORAGE_KEY);
  await page.reload();
  await page
    .getByRole("alert")
    .getByText("Unable to load saved timetables", { exact: false })
    .waitFor();
  assert.equal(await create.isDisabled(), true);
  assert.equal(await raw(), "{");
  await page.evaluate((key) => localStorage.removeItem(key), STORAGE_KEY);
}
