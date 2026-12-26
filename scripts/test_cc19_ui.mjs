import { chromium } from "playwright";
import assert from "node:assert/strict";
const base = "http://127.0.0.1:" + Number(process.env.CC19_TEST_PORT || 3190);
const browser = await chromium.launch({
  executablePath: process.env.CC19_BROWSER || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const p = await browser.newPage();
const faults = [];
p.on("pageerror", (e) => faults.push(e.message));
p.setDefaultTimeout(7000);
await p.route("**/*", (r) =>
  r
    .request()
    .url()
    .startsWith(base + "/")
    ? r.continue()
    : r.abort(),
);
const open = async (query = "") => {
  await p.goto(base + "/conversion" + query, { waitUntil: "networkidle" });
  const main = p.locator("main");
  assert.match(await main.textContent(), /Phase 19 · Demo/, "Local demo only");
  return main;
};
const card = async (lane) => {
  await p
    .locator('[data-case="' + lane + '"]')
    .first()
    .click();
  await p.waitForURL(/conversion\?lead=/);
  await p.waitForLoadState("networkidle");
};
const role = (value) =>
  p.context().addCookies([{ name: "qa_e2e_role", value, url: base }]);
const save = async (value) => {
  await p.locator("select[name=reason]").selectOption(value);
  await p.locator("input[name=verified]").check();
  await p.getByRole("button", { name: "Save outcome" }).click();
  await p.waitForURL(
    value === "reopened" && p.url().includes("notice=done")
      ? /notice=check/
      : /notice=done/,
  );
  await p.locator("main [role=status]").first().waitFor();
  return p.locator("main [role=status]").first().textContent();
};
try {
  for (const width of [1440, 820, 390, 320]) {
    await p.setViewportSize({ width, height: 940 });
    await open();
    assert.equal(await p.locator("main [data-case]").count(), 4);
    assert.equal(
      await p.locator("main").getByText("Verify company").count(),
      0,
    );
    async function check() {
      const over = await p.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      assert(over <= 1, "horizontal overflow " + over + " at width " + width);
      assert.equal(
        await p
          .locator("main")
          .getByRole("button", { name: /send|book now/i })
          .count(),
        0,
      );
    }
    await check();
    if (process.env.CC19_SCREENSHOTS)
      await p.screenshot({ path: "../cc19-" + width + ".png" });
    await card("quote");
    assert.match(await p.locator("main").textContent(), /Walkway partition/);
    assert.equal(await p.locator("main a[href*='conversion=']").count(), 1);
    await check();
    await open();
    await card("staff");
    assert.equal(await p.locator("[data-compare-review]").count(), 1);
    assert.match(
      await p.locator("main").textContent(),
      /Estimator sign-off required/,
    );
    assert.match(await p.locator("main").textContent(), /Comparison T5/);
    assert.match(await p.locator("main").textContent(), /Reference only/);
    assert.equal(await p.locator("main a[href*='conversion=']").count(), 0);
    await check();
    await open("?view=visits");
    await card("visit");
    assert.equal(
      await p.locator("main input[name=after]").inputValue(),
      "15:30",
    );
    await p.getByText("Check options").first().click();
    await p.waitForURL(/after=/);
    await check();
    console.log("layout", width, "PASS");
  }
  // An edited link must never expose the regular quotation form or a different client.
  await p.goto(base + "/leads/lead-001?conversion=" + "b".repeat(32), {
    waitUntil: "networkidle",
  });
  assert.match(
    await p.locator("main").textContent(),
    /Quotation review unavailable/,
  );
  assert.equal(await p.locator("input[name=quotation_amount]").count(), 0);
  await open("?view=alerts");
  assert.match(await p.locator("main").textContent(), /Primary failed/);
  await open("?view=all");
  await card("hold");
  assert.equal(await p.locator("select[name=reason]").count(), 0);
  await role("project");
  await open();
  await card("quote");
  assert.equal(await p.locator("select[name=reason]").count(), 0);
  await role("boss");
  await open();
  await card("quote");
  assert.match(await save("no_reply"), /Saved and verified/);
  assert.match(await p.locator("main").textContent(), /On hold or closed/);
  await p.locator("input[name=revision]").evaluate((x) => (x.value = "0"));
  assert.match(await save("reopened"), /Evidence changed/);
  await open();
  assert.equal(await p.locator("main [data-case=quote]").count(), 0);
  await open("?view=all");
  await card("closed");
  assert.match(await save("reopened"), /Saved and verified/);
  await open();
  assert.equal(await p.locator("main [data-case=quote]").count(), 1);
  assert.equal(
    (await p.request.get(base + "/api/operations/conversion-review")).status(),
    401,
  );
  assert.deepEqual(faults, []);
  console.log(
    "CC19 UI PASS • navigation, permissions, proposals, appointments, read-back, reopen, stale form, no contact",
  );
} finally {
  await browser.close();
}
