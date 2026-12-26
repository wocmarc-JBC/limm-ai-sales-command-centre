import { chromium } from "playwright";
import assert from "node:assert/strict";
const base = "http://127.0.0.1:" + Number(process.env.CC18_TEST_PORT || 3180);
const browser = await chromium.launch({
  executablePath: process.env.CC18_BROWSER || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const p = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
p.setDefaultTimeout(5500);
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
await p.route("**/*", (r) =>
  r
    .request()
    .url()
    .startsWith(base + "/")
    ? r.continue()
    : r.abort(),
);
const go = async (query = "") => {
  await p.goto(base + "/sales-desk" + query, { waitUntil: "networkidle" });
  assert(
    (await p.locator("main").textContent()).includes("Follow-through · Demo"),
    "Use a local QA_E2E_MODE=true server only",
  );
};
const task = (name) => p.locator('[data-task="' + name + '"]');
const role = async (value) =>
  p.context().addCookies([{ name: "qa_e2e_role", value, url: base }]);
const open = async (name) => {
  const c = task(name);
  await c.locator("summary").click();
  return c;
};
const press = async (c, name) => {
  await c.getByRole("button", { name, exact: true }).click();
  await p.waitForURL(/notice=(saved|refresh|denied)/);
  await p.locator("main [role=status]").first().waitFor();
  console.log(
    new URL(p.url()).search,
    await p.locator("main [role=status]").first().textContent(),
  );
};
try {
  await go();
  assert.equal(await p.locator("article[data-task]").count(), 2);
  assert.equal(await task("client_chasing").getByText("Bot paused").count(), 1);
  assert.equal(
    await task("quote_promise").locator('a[href^="/inbox?lead="]').count(),
    1,
  );
  for (let v of [
    "planned",
    "commitments",
    "quality",
    "review",
    "history",
    "all",
  ]) {
    await go("?view=" + v);
    assert((await p.locator("article[data-task]").count()) > 0, v);
  }
  await go("?view=watch");
  assert.equal(await p.getByText("Waiting for floor plan").count(), 1);
  await go("?q=Condo");
  assert.equal(await p.locator("article[data-task]").count(), 1);
  await go();
  let c = await open("client_chasing");
  await c.getByLabel("Task owner").fill("Jess");
  await press(c, "Assign");
  assert.equal(await p.getByText(/Saved and verified/).count(), 1);
  assert.equal(
    await task("client_chasing").getByText("Jess", { exact: true }).count(),
    1,
  );
  await go();
  c = await open("client_chasing");
  await c
    .locator('input[name="revision"]')
    .first()
    .evaluate((el) => (el.value = "456"));
  await c.getByLabel("Task owner").fill("Stale edit");
  await press(c, "Assign");
  assert.equal(await p.getByText(/Could not verify/).count(), 1);
  await go();
  c = await open("client_chasing");
  await c
    .getByLabel("Next check")
    .fill(
      new Date(Date.now() + 86400000 + 28800000).toISOString().slice(0, 16),
    );
  await press(c, "Reschedule");
  await go("?view=planned");
  c = await open("client_chasing");
  await c.getByLabel("Resolve").selectOption("handled");
  await press(c, "Close task");
  await go("?view=closed");
  c = await open("client_chasing");
  await press(c, "Reopen task");
  await go("?view=all");
  assert.equal(await task("client_chasing").count(), 1);
  await role("sales");
  await go("?view=all");
  c = await open("quote_promise");
  assert.equal(await c.getByLabel("Task owner").count(), 0);
  assert.equal(await c.getByLabel("Resolve").count(), 1);
  await role("project");
  await go("?view=all");
  c = await open("quote_promise");
  assert.equal(await c.locator("form").count(), 0);
  await role("boss");
  await go("?view=all");
  await open("quote_promise");
  const details = p.locator("[data-outcomes]");
  await details.locator("summary").click();
  assert.match(await details.textContent(), /Awaiting 30 days/);
  assert.match(await details.textContent(), /No qualifying buyer deliveries/);
  assert.match(await task("quote_promise").textContent(), /estimator/);
  for (let width of [1440, 820, 390, 320]) {
    await p.setViewportSize({ width, height: 930 });
    const overflow = await p.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    assert(overflow <= 1, "Page overflow " + width + "px by " + overflow);
    if (process.env.CC18_SCREEN)
      await p.screenshot({ path: process.env.CC18_SCREEN + width + ".png" });
  }
  await details.getByRole("link").click();
  await p.waitForURL(/view=next/);
  assert(await task("quote_promise").count());
  assert.equal(await task("verify_route").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "PASS filters, search, status, owner, stale edit, deadline, close/reopen, role controls and four screen sizes",
  );
} finally {
  await browser.close();
}
