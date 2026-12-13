import assert from "node:assert/strict";

const storageKey = "trading-journal:EURUSD:scenarios:v1";

export async function verifyScenarios(page, origin, mobile, screenshot) {
  await page.goto(origin + "/scenarios");
  const root = page.getByRole("button", { name: "Add root", exact: true });
  const actions = page.getByRole("group", { name: "Selected scenario actions" });
  const overlay = page.locator('canvas[aria-hidden="true"]');
  await root.waitFor();
  await actions.waitFor({ state: "hidden" });
  await root.click();
  await actions.waitFor();
  assert.equal(await page.getByRole("spinbutton").count(), 0);
  const toolbar = await actions.boundingBox();
  const viewport = page.viewportSize();
  assert.ok(toolbar.x >= 0 && toolbar.x + toolbar.width <= viewport.width);
  assert.ok(toolbar.y > viewport.height / 2 && toolbar.y + toolbar.height <= viewport.height);

  const readTree = () => page.evaluate((key) => localStorage.getItem(key), storageKey);
  const node = (raw) => JSON.parse(raw).nodes[0];
  const commitAfter = async (raw) => {
    await page.waitForFunction(
      ([key, previous]) => localStorage.getItem(key) !== previous,
      [storageKey, raw],
    );
    return readTree();
  };
  const outline = () =>
    overlay.evaluate((canvas) => {
      const { x, y } = canvas.getBoundingClientRect();
      const { width, height } = canvas;
      const pixels = canvas.getContext("2d").getImageData(0, 0, width, height).data;
      let left = width,
        right = -1,
        top = height,
        bottom = -1;
      for (let row = 0; row < height; row++) {
        for (let col = 0; col < width; col++) {
          const i = (row * width + col) * 4;
          if (
            Math.abs(pixels[i] - 96) > 4 ||
            Math.abs(pixels[i + 1] - 165) > 4 ||
            Math.abs(pixels[i + 2] - 250) > 4 ||
            pixels[i + 3] < 30
          )
            continue;
          left = Math.min(left, col);
          right = Math.max(right, col);
          top = Math.min(top, row);
          bottom = Math.max(bottom, row);
        }
      }
      if (right < left) throw new Error("Scenario rectangle is outside the chart");
      return { x: x + left, y: y + top, w: right - left, h: bottom - top };
    });
  const frame = () =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
  const center = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...points) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map((point, id) => ({ ...point, id })),
    });
  const down = async ({ x, y }) => {
    if (mobile) await touch("touchStart", { x, y });
    else {
      await page.mouse.move(x, y);
      await page.mouse.down();
    }
  };
  const move = ({ x, y }) => (mobile ? touch("touchMove", { x, y }) : page.mouse.move(x, y));
  const up = () => (mobile ? touch("touchEnd") : page.mouse.up());

  await frame();
  const initial = await outline();
  const original = await readTree();
  const pane = await overlay.boundingBox();
  const background = { x: pane.x + pane.width / 2, y: pane.y + 12 };
  await down(background);
  await up();
  await actions.waitFor({ state: "hidden" });
  await down(center(initial));
  await up();
  await actions.waitFor();
  assert.equal(await readTree(), original, "Selection must not save geometry");

  const from = center(initial);
  await down(from);
  if (!mobile) {
    await move({ x: from.x + 16, y: from.y + 10 });
    await frame();
    const halfway = await outline();
    assert.ok(Math.abs(halfway.x - initial.x - 16) <= 3);
    assert.ok(Math.abs(halfway.y - initial.y - 10) <= 3);
  }
  await move({ x: from.x + 36, y: from.y + 26 });
  await frame();
  assert.equal(await readTree(), original, "Drag preview must not persist");
  const preview = await outline();
  assert.ok(preview.x > initial.x + 25, "Drag preview must move rectangle");
  await up();
  const moved = await commitAfter(original);
  assert.ok(node(moved).start > node(original).start);
  assert.ok(node(moved).low < node(original).low);
  assert.ok(
    Math.abs(node(moved).end - node(moved).start - (node(original).end - node(original).start)) <
      1e-5,
  );

  await frame();
  const afterMove = await outline();
  await down({ x: afterMove.x, y: afterMove.y });
  await move({ x: afterMove.x - 24, y: afterMove.y - 25 });
  await frame();
  assert.equal(await readTree(), moved, "Resize preview must not persist");
  const resizePreview = await outline();
  assert.ok(Math.abs(resizePreview.x - afterMove.x + 24) <= 3);
  assert.ok(Math.abs(resizePreview.y - afterMove.y + 25) <= 3);
  assert.ok(Math.abs(resizePreview.x + resizePreview.w - afterMove.x - afterMove.w) <= 3);
  assert.ok(Math.abs(resizePreview.y + resizePreview.h - afterMove.y - afterMove.h) <= 3);
  await up();
  const resized = await commitAfter(moved);
  assert.ok(node(resized).start < node(moved).start);
  assert.ok(node(resized).high > node(moved).high);
  assert.equal(node(resized).end, node(moved).end);
  assert.equal(node(resized).low, node(moved).low);

  await frame();
  const afterResize = await outline();
  const target = center(afterResize);
  await down(target);
  const first = { x: target.x + 23, y: target.y + 17 };
  await move(first);
  await frame();
  if (mobile) {
    // A second contact takes over even after the rectangle preview has moved.
    const second = { x: first.x + 50, y: first.y };
    await touch("touchStart", first, second);
    await touch("touchMove", { x: first.x - 15, y: first.y }, { x: second.x + 15, y: second.y });
    await frame();
    assert.ok((await outline()).w > afterResize.w, "Pinch takeover must zoom");
    await up();
  } else {
    await page.keyboard.press("Escape");
    await up();
    await frame();
    assert.deepEqual(await outline(), afterResize);
  }
  assert.equal(await readTree(), resized, "Interrupted edit must discard preview");

  let committed = resized;
  const settled = await outline();
  const middle = center(settled);
  if (mobile) {
    await down(middle);
    await move({ x: middle.x - 24, y: middle.y + 20 });
    await touch("touchCancel");
    await frame();
    assert.equal(await readTree(), resized, "System cancellation must discard preview");
    assert.deepEqual(await outline(), settled);
  } else {
    const pen = (type, buttons, x) =>
      cdp.send("Input.dispatchMouseEvent", {
        type,
        x,
        y: middle.y,
        button: type === "mouseMoved" ? "none" : "left",
        buttons,
        clickCount: 1,
        pointerType: "pen",
      });
    await pen("mousePressed", 1, middle.x);
    await pen("mouseMoved", 1, middle.x - 26);
    await pen("mouseReleased", 0, middle.x - 26);
    committed = await commitAfter(resized);
    assert.ok(node(committed).start < node(resized).start);
  }

  await frame();
  const beforePan = await outline();
  await down(background);
  for (const dx of [12, 24, 40, 56]) await move({ ...background, x: background.x + dx });
  await up();
  await frame();
  assert.ok((await outline()).x > beforePan.x + 5, "Background drag must pan chart");
  assert.equal(await readTree(), committed);
  await page.screenshot({ path: screenshot });
  await page.reload();
  await root.waitFor();
  await actions.waitFor({ state: "hidden" });
  assert.equal(await readTree(), committed);
  await frame();
  const restored = center(await outline());
  await down(restored);
  await up();
  await actions.getByRole("button", { name: "Edit scenario details" }).click();
  await page.getByRole("textbox", { name: "Label" }).fill("Updated scenario");
  await page.evaluate(() => {
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      if (this.canvas.getAttribute("aria-hidden") === "true" && /^Retest/u.test(text)) {
        this.canvas.dataset.descriptionRendered = text;
      }
      return fillText.call(this, text, ...args);
    };
  });
  const description = "Retest first.\nWatch the close.";
  await page.getByRole("textbox", { name: "Description (optional)" }).fill(description);
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    (key) =>
      JSON.parse(localStorage.getItem(key)).nodes[0].description ===
      "Retest first.\nWatch the close.",
    storageKey,
  );
  assert.equal(node(await commitAfter(committed)).label, "Updated scenario");
  await page.waitForFunction(() =>
    document
      .querySelector('canvas[aria-hidden="true"]')
      .dataset.descriptionRendered?.startsWith("Retest"),
  );
  await page.screenshot({ path: screenshot });
  const renamed = await readTree();
  await actions.getByRole("button", { name: "Add child branch" }).click();
  const withChild = await commitAfter(renamed);
  assert.equal(JSON.parse(withChild).nodes[1].parentId, node(renamed).id);
  page.once("dialog", (dialog) => dialog.accept());
  await actions.getByRole("button", { name: "Delete subtree" }).click();
  assert.equal(await commitAfter(withChild), renamed);
  await actions.waitFor({ state: "hidden" });
  await cdp.detach();
}
