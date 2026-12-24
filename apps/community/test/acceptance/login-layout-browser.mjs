import assert from "node:assert/strict";

// Hold application modules while the server-rendered controls are already interactive.
async function exerciseEarlySignup(page, login) {
  for (const [label, method] of [["QQ code", "qq"], ["Email code", "email"], ["Google", "google"], ["AWMC", "awmc"]]) {
    const scripts = /\/assets\/[^/]+\.js$/;
    const auth = "**/api/auth/**";
    const requests = [];
    const gate = Promise.withResolvers();
    const pause = async route => { await gate.promise; await route.fallback(); };
    const intercept = route => {
      const request = route.request();
      if (request.method() === "GET") return route.fallback();
      requests.push([new URL(request.url()).pathname, request.postDataJSON().provider]);
      return route.fulfill({ status: 400, json: { code: "invalid_code" } });
    };
    await page.route(scripts, pause);
    await page.route(auth, intercept);
    try {
      await page.goto(login, { waitUntil: "commit" });
      const signup = page.getByRole("region", { name: "Sign up" });
      const button = signup.getByRole("button", { name: label, exact: true });
      await button.waitFor();
      const initial = await button.boundingBox();
      // Changing the choice must cancel the earlier OAuth intent, even with a keyboard activation.
      if (method === "email") {
        await signup.getByRole("button", { name: "Google", exact: true }).click();
        await button.press("Enter");
      } else {
        await button.click();
        await button.click();
      }
      const status = signup.getByRole("status");
      assert.ok((await status.innerText()).includes(label));
      assert.deepEqual(await button.boundingBox(), initial, "feedback does not move the chosen control");
      assert.deepEqual(requests, []);
      gate.resolve();
      await status.waitFor({ state: "hidden" });
      if (method === "qq" || method === "email") {
        await page.locator(`#login-${method} input[name="${method}"]:focus`).waitFor();
        await page.locator(`#login-${method} [data-test-challenge]`).waitFor();
        assert.ok(await page.locator(`#login-${method} button[type=submit]`).isDisabled());
        assert.deepEqual(requests, []);
      } else {
        await signup.getByRole("alert").waitFor();
        assert.deepEqual(requests, [["/api/auth/sign-in/social", method]]);
      }
    } finally {
      gate.resolve();
      await page.unroute(scripts, pause);
      await page.unroute(auth, intercept);
    }
  }
}

export async function exerciseLoginLayout({ page, origin }) {
  const login = new URL("/en/login", origin).href;
  // Emulate only the widget footprint. Do not issue a token, solve a challenge, or submit credentials.
  const challenge = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  const fixtureChallenge = route => route.fulfill({ contentType: "application/javascript", body: `
    const widgets = new Map();
    let sequence = 0;
    window.turnstile = {
      render(parent, { size }) {
        const widget = document.createElement('div');
        widget.dataset.testChallenge = size;
        widget.style.width = size === 'normal' ? '300px' : '150px';
        widget.style.height = size === 'normal' ? '65px' : '140px';
        const id = String(++sequence);
        widgets.set(id, widget);
        parent.append(widget);
        return id;
      },
      remove(id) { widgets.get(id)?.remove(); widgets.delete(id); },
      reset() {},
    };
  ` });
  await page.route(challenge, fixtureChallenge);
  try {
    await page.setViewportSize({ width: 667, height: 375 });
    const response = await page.goto(login, { waitUntil: "domcontentloaded" });
    assert.equal(response?.status(), 200);
    const main = page.getByRole("main");
    const tabs = main.getByRole("tablist", { name: "Sign-in methods" });
    const username = main.getByLabel("Username", { exact: true });
    const password = main.getByRole("tabpanel", { name: "Password", exact: true }).getByLabel("Password", { exact: true });
    const submit = main.getByRole("button", { name: "Sign in", exact: true });
    const widget = main.locator('[data-test-challenge="normal"]');
    await widget.waitFor();
    assert.equal(await page.getByRole("navigation", { name: "Quick navigation", exact: true }).count(), 0, "sign-in has no fixed site navigation");
    const firstScreen = async locator => locator.evaluate(element => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return top >= 0 && bottom <= innerHeight && left >= 0 && right <= innerWidth &&
        element.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
    });
    const signup = main.getByRole("region", { name: "Sign up" });
    for (const [width, height] of [[320, 568], [390, 844], [568, 320], [1280, 800], [667, 375]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.ok(await firstScreen(signup.getByRole("heading")), `signup heading visible at ${width}×${height}`);
      for (const name of ["Google", "AWMC", "QQ code", "Email code"]) {
        const button = signup.getByRole("button", { name, exact: true });
        assert.ok(await firstScreen(button), `${name} visible at ${width}×${height}`);
        assert.ok(await button.evaluate(element => element.getBoundingClientRect().height >= 44));
      }
    }
    for (const label of ["Open settings", "More navigation"]) {
      const trigger = page.getByRole("button", { name: label, exact: true });
      await trigger.click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      // The dialog leaves the accessibility tree before its closing backdrop stops intercepting clicks.
      await page.locator('[data-slot="sheet-backdrop"]').first().waitFor({ state: "hidden" });
      const button = await trigger.elementHandle();
      await page.waitForFunction(element => document.activeElement === element, button);
    }
    const alternatives = main.locator("summary").filter({ hasText: "Other ways to sign in" });
    const google = main.getByRole("button", { name: "Sign in with Google", exact: true });
    assert.equal(await google.count(), 0, "secondary methods are not exposed until opened");
    assert.equal(await submit.isDisabled(), true, "no sign-in without a challenge token");
    for (const [label, target] of [["login methods", tabs], ["username", username], ["password", password], ["verification widget", widget], ["sign in", submit], ["other ways to sign in", alternatives]]) {
      assert.ok(await firstScreen(target), `${label} is visible and unobstructed in the first 667×375 screen`);
    }
    await username.fill("landscape-user");
    await password.focus();
    await page.setViewportSize({ width: 568, height: 320 });
    assert.equal(await username.inputValue(), "landscape-user", "resizing preserves the form");
    assert.ok(await password.evaluate(element => element === document.activeElement), "resizing preserves focus");
    await submit.scrollIntoViewIfNeeded();
    assert.ok(await firstScreen(submit), "sign in can scroll into view at 568×320");
    assert.ok(await submit.evaluate(element => element.getBoundingClientRect().height >= 44), "sign in keeps a 44px touch target");
    await tabs.getByRole("tab", { name: "QQ", exact: true }).click();
    await main.getByRole("tabpanel").waitFor();
    assert.equal(await username.count(), 0, "switching method shows only the active form");
    await alternatives.focus();
    await alternatives.press("Enter");
    await google.click({ trial: true });
    await alternatives.click();
    assert.equal(await google.count(), 0, "closing the disclosure hides secondary controls again");
    await main.getByRole("link", { name: "Privacy notice", exact: true }).click({ trial: true });
    for (const [width, height] of [[390, 844], [844, 390], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no horizontal overflow at ${width}×${height}`);
    }
    await exerciseEarlySignup(page, login);
  } finally {
    await page.unroute(challenge, fixtureChallenge);
  }
}
