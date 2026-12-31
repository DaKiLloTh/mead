// Drives the built website demo (frontend/dist-demo) in Chromium and checks what a visitor sees:
// the tour runs and the pointer lands on the right controls, pause and play from the parent page work,
// reduced motion shows one still frame, ?interactive=1 turns the tour off, nothing is logged as an error
// and nothing is requested from outside the demo's own files.
//
//   cd frontend && npm run build:demo && node ../scripts/demo/check.mjs [--shots <dir>]
//
// It serves the folder itself. The page is loaded the way the site loads it: in an iframe with
// sandbox="allow-scripts" (an opaque origin, no storage), and also on its own.
import { createReadStream, existsSync, mkdirSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../frontend/dist-demo");
const requireFrom = createRequire(path.resolve(here, "../../frontend/") + "/");
const { chromium } = requireFrom("playwright");

const shotsDir = process.argv.includes("--shots")
  ? process.argv[process.argv.indexOf("--shots") + 1]
  : "";
if (shotsDir) mkdirSync(shotsDir, { recursive: true });

if (!existsSync(path.join(root, "index.html"))) {
  console.error(`No demo build in ${root}. Run npm run build:demo first.`);
  process.exit(2);
}

const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
};
const harness = (
  src,
  w,
  h,
) => `<!doctype html><body style="margin:0;background:#222">
<div style="height:600px"></div>
<input id="mine" placeholder="the visitor's own field">
<iframe id="demo" src="${src}" sandbox="allow-scripts" style="border:0;width:${w}px;height:${h}px"></iframe>
<div style="height:1500px"></div></body>`;

const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/harness.html") {
    const [w, h] = (url.searchParams.get("size") || "640x400").split("x");
    res.setHeader("content-type", "text/html");
    return res.end(
      harness("/index.html" + (url.searchParams.get("q") || ""), w, h),
    );
  }
  const file = path.join(
    root,
    url.pathname === "/" ? "index.html" : url.pathname,
  );
  if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
    res.statusCode = 404;
    return res.end("not found");
  }
  // A sandboxed page has an opaque origin, so its module scripts are fetched with CORS. A static host answers that.
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader(
    "content-type",
    types[path.extname(file)] || "application/octet-stream",
  );
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

let failed = 0;
const check = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(fn, what, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {
      // The page may be between states.
    }
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(100);
  }
}

const browser = await chromium.launch();

/** A page with everything it logs and requests recorded. */
async function open(
  url,
  {
    reducedMotion = "no-preference",
    viewport = { width: 1280, height: 800 },
  } = {},
) {
  const context = await browser.newContext({ viewport, reducedMotion });
  const seen = { errors: [], outside: [], requests: 0 };
  // Anything not served by this server is refused and counted.
  await context.route("**/*", (route) => {
    const u = route.request().url();
    seen.requests++;
    if (u.startsWith(origin) || u.startsWith("data:") || u.startsWith("blob:"))
      return route.continue();
    seen.outside.push(u);
    return route.abort();
  });
  const page = await context.newPage();
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning")
      seen.errors.push(`${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => seen.errors.push(`pageerror: ${e.message}`));
  await page.goto(url);
  return { page, context, seen };
}

/** The frame the app runs in: index.html holds it in an iframe, scaled. */
const demoFrame = (page) =>
  page.frames().find((f) => f.url().includes("/app.html")) ?? page.mainFrame();

const state = (f) =>
  f.evaluate(() => ({ ...document.documentElement.dataset }));
const chatText = (f) =>
  f.evaluate(() => document.querySelector("#assistant-panel")?.innerText ?? "");

/** Whether the ring is on the control with this guide id, and what the tip says. */
// The page records each time the ring lands on its target ("id|tip;"), so a short step can't be missed.
async function landed(f, id) {
  const rec = await f.evaluate(
    () => document.documentElement.dataset.demoLanded ?? "",
  );
  const hit = rec.split(";").find((e) => e.startsWith(id + "|"));
  if (!hit) return null;
  const seen = await f.evaluate(
    (i) => window.__demoLanded?.[i] ?? { chat: "", page: "" },
    id,
  );
  return {
    on: [id],
    tip: hit.slice(id.length + 1),
    chat: seen.chat,
    page: seen.page,
  };
}

async function pointer(f) {
  return f.evaluate(() => {
    const ring = document
      .querySelector('[data-testid="guide-ring"]')
      ?.getBoundingClientRect();
    const tip =
      document.querySelector('[data-testid="guide-tip"]')?.textContent ?? "";
    const on = [...document.querySelectorAll("[data-guide]")]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return (
          ring &&
          r.width > 0 &&
          r.left >= ring.left - 1 &&
          r.right <= ring.right + 1 &&
          r.top >= ring.top - 1 &&
          r.bottom <= ring.bottom + 1
        );
      })
      .map((el) => el.getAttribute("data-guide"));
    return ring ? { on, tip } : null;
  });
}

async function shot(page, name) {
  if (shotsDir)
    await page.screenshot({ path: path.join(shotsDir, `${name}.png`) });
}

try {
  // 1. The tour, on its own page at the window's own size.
  {
    console.log("\nThe tour");
    const { page, seen, context } = await open(origin + "/index.html");
    const f = await until(
      () => demoFrame(page).url().includes("app.html") && demoFrame(page),
      "the app frame",
    );
    await until(
      async () => (await state(f)).demoState === "running",
      "the tour to start",
    );
    check((await state(f)).demo === "tour", "it starts in tour mode");

    const first = await until(
      () => landed(f, "updates-upgrade-all"),
      "the pointer on Upgrade all",
      60000,
    );
    check(true, `the pointer lands on updates-upgrade-all, tip "${first.tip}"`);
    const text1 = first.chat;
    check(
      text1.includes("How do I update everything?") &&
        text1.includes("Upgrade all"),
      "Meadow was asked and answered about updating",
    );
    await shot(page, "tour-1-updates");

    const second = await until(
      () => landed(f, "security-row-upgrade"),
      "the pointer on the vulnerable rows",
      60000,
    );
    check(
      true,
      `the pointer lands on security-row-upgrade, tip "${second.tip}"`,
    );
    const text2 = second.chat;
    check(
      text2.includes("Is anything I have vulnerable?") &&
        text2.includes("openssl@3"),
      "Meadow was asked and answered about vulnerabilities",
    );
    check(
      second.page.includes("CVE-2026-31337"),
      "the Security view shows the vulnerability rows",
    );
    await shot(page, "tour-2-security");

    await until(
      async () => Number((await state(f)).demoLoops) >= 1,
      "the loop to go round",
      15000,
    );
    const again = await until(async () => {
      const t = await chatText(f);
      return !t.includes("openssl@3") ? t : null;
    }, "the reset");
    check(!!again, "it resets at the end of the loop and starts again");
    await until(
      async () => (await chatText(f)).includes("How do I update everything?"),
      "the second lap",
    );
    check(true, "the second lap asks the first question again");

    const calls = await f.evaluate(() => window.__demo.calls);
    check(
      calls.every((c) => c.kind !== "changing"),
      "the tour changed nothing",
    );
    check(
      calls.length > 5,
      `the app asked the fake backend ${calls.length} times`,
    );
    check(
      seen.errors.length === 0,
      `no console errors or warnings${seen.errors.length ? ": " + seen.errors.join(" | ") : ""}`,
    );
    check(
      seen.outside.length === 0,
      `no request outside its own origin${seen.outside.length ? ": " + seen.outside.join(" ") : ""}`,
    );
    await context.close();
  }

  // 2. In the iframe the site uses: sandboxed, scaled to fit, paused and played by the page.
  {
    console.log("\nIn the site's sandboxed iframe, 640x400");
    const { page, seen, context } = await open(
      origin + "/harness.html?size=640x400",
      {
        viewport: { width: 700, height: 460 },
      },
    );
    const f = await until(
      () => page.frames().find((fr) => fr.url().includes("/app.html")),
      "the app frame",
    );
    check(
      await page.evaluate(
        () =>
          document.getElementById("demo").getAttribute("sandbox") ===
          "allow-scripts",
      ),
      "the iframe is sandboxed with allow-scripts only",
    );
    await until(
      async () => (await state(f)).demoState === "running",
      "the tour to start in the iframe",
    );
    // The visitor is scrolled down the page and has a field focused. The tour must leave both alone.
    await page.evaluate(() => {
      document.getElementById("mine").focus();
      window.scrollTo(0, 640);
    });
    const launcher = page
      .frames()
      .find((fr) => fr.url().includes("/index.html"));
    const box = await launcher.evaluate(() => {
      const r = document.getElementById("app").getBoundingClientRect();
      return { w: r.width, h: r.height };
    });
    check(
      await f.evaluate(() => innerWidth === 1280 && innerHeight === 800),
      "the app sees a 1280x800 window",
    );
    check(
      Math.abs(box.w - 640) < 2 && Math.abs(box.h - 400) < 2,
      `the window is scaled to fit the iframe (${Math.round(box.w)}x${Math.round(box.h)})`,
    );
    check(
      await launcher.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "no horizontal scroll",
    );
    await until(
      async () => (await chatText(f)).includes("How do I update"),
      "the first question",
    );
    await shot(page, "iframe-640");

    const send = (msg) =>
      page.evaluate(
        (m) =>
          document.getElementById("demo").contentWindow.postMessage(m, "*"),
        msg,
      );
    await send("pause");
    await until(async () => (await state(f)).demoState === "paused", "pause");
    await sleep(300);
    const frozen = await chatText(f);
    const tipBefore = await pointer(f);
    await sleep(3500);
    check(
      (await chatText(f)) === frozen &&
        JSON.stringify(await pointer(f)) === JSON.stringify(tipBefore),
      "pause holds the tour where it is",
    );
    await send("play");
    await until(async () => (await state(f)).demoState === "running", "play");
    await until(
      async () => (await chatText(f)) !== frozen,
      "the tour to go on",
    );
    check(true, "play carries on");
    // Wait on the tour's own step (data-demo-segment: 2 is the pointer on Upgrade all), not on the clock: a
    // slow runner takes longer to get there, and the pointer only comes once the tour has.
    await until(
      async () => Number((await state(f)).demoSegment) >= 2,
      "the tour to reach the pointing step",
      60000,
    );
    await until(
      () => landed(f, "updates-upgrade-all"),
      "the pointer in the small frame",
      60000,
    );
    await shot(page, "iframe-640-pointer");
    check(
      await page.evaluate(
        () => window.scrollY === 640 && document.activeElement?.id === "mine",
      ),
      "the tour leaves the page scroll position and focus alone",
    );
    await send("bogus");
    check(
      (await state(f)).demoState === "running",
      "an unknown message is ignored",
    );

    check(
      seen.errors.length === 0,
      `no console errors or warnings in the sandbox${seen.errors.length ? ": " + seen.errors.join(" | ") : ""}`,
    );
    check(seen.outside.length === 0, "no request outside its own origin");
    await context.close();
  }

  // 3. Reduced motion: no loop, one still frame.
  {
    console.log("\nReduced motion");
    const { page, seen, context } = await open(origin + "/index.html", {
      reducedMotion: "reduce",
    });
    const f = await until(
      () => demoFrame(page).url().includes("app.html") && demoFrame(page),
      "the app frame",
    );
    check((await state(f)).demo === "still", "it starts in still mode");
    const p = await until(
      async () => {
        const v = await f.evaluate(
          () =>
            getComputedStyle(document.querySelector("#root > div")).visibility,
        );
        const ptr = v === "visible" ? await pointer(f) : null;
        return ptr && ptr.on.includes("security-row-upgrade") ? ptr : null;
      },
      "the still frame",
      30000,
    );
    check(
      !!p,
      `the frame ends on the pointer at security-row-upgrade, tip "${p.tip}"`,
    );
    check(
      await f.evaluate(
        () =>
          !document.querySelector(".guide-bee-flying") &&
          !!document.querySelector('[data-testid="guide-ring"]') &&
          !!document.querySelector('[data-testid="guide-tip"]'),
      ),
      "there is a ring and tip and nothing in flight",
    );
    await sleep(1000);
    const t = await chatText(f);
    check(
      t.includes("How do I update everything?") &&
        t.includes("Is anything I have vulnerable?"),
      "both questions and answers are in the chat",
    );
    const a = await page.screenshot();
    await sleep(2500);
    const b = await page.screenshot();
    check(Buffer.compare(a, b) === 0, "the frame does not change");
    check(Number((await state(f)).demoLoops ?? 0) === 0, "it does not loop");
    await shot(page, "reduced-motion");
    check(
      seen.errors.length === 0,
      `no console errors or warnings${seen.errors.length ? ": " + seen.errors.join(" | ") : ""}`,
    );
    check(seen.outside.length === 0, "no request outside its own origin");
    await context.close();
  }

  // 4. Interactive: no tour, the fake data can be clicked around.
  {
    console.log("\nInteractive");
    const { page, seen, context } = await open(
      origin + "/index.html?interactive=1",
    );
    const f = await until(
      () => demoFrame(page).url().includes("app.html") && demoFrame(page),
      "the app frame",
    );
    await until(
      () =>
        f.evaluate(() =>
          document.body.innerText.includes("packages can be upgraded"),
        ),
      "the dashboard",
    );
    check(
      (await state(f)).demo === "interactive",
      "it starts in interactive mode",
    );
    await sleep(2500);
    check(
      !(await f.evaluate(() => !!document.querySelector("#assistant-panel"))) &&
        (await state(f)).demoState === undefined,
      "no tour starts: no chat panel, no tour state",
    );
    await f.locator('[data-guide="nav-installed"]').click();
    await until(
      () => f.evaluate(() => document.body.innerText.includes("imagemagick@6")),
      "Installed to list the packages",
    );
    check(true, "clicking Installed shows the fake packages");
    await f.locator('[data-guide="nav-security"]').click();
    await until(
      () =>
        f.getByRole("button", { name: /Scan installed formulae/ }).isVisible(),
      "Security",
    );
    await f.getByRole("button", { name: /Scan installed formulae/ }).click();
    await until(
      () =>
        f.evaluate(() => document.body.innerText.includes("CVE-2026-27182")),
      "the scan result",
    );
    check(true, "scanning shows the two made-up vulnerabilities");
    await f.locator('[data-guide="nav-updates"]').click();
    await f.locator('[data-guide="updates-upgrade-all"]').click();
    const modalOrToast = await until(
      () =>
        f.evaluate(
          () =>
            document.body.innerText.includes("This is a demo") ||
            !!document.querySelector("dialog[open]"),
        ),
      "a reaction to Upgrade all",
    );
    check(!!modalOrToast, "Upgrade all reacts");
    await shot(page, "interactive");
    // Press Escape if a confirm dialog opened, then try a direct change from a row.
    await page.keyboard.press("Escape");
    const row = f.locator('[data-guide="updates-row-upgrade"]').first();
    if (await row.isVisible()) await row.click();
    await sleep(500);
    const calls = await f.evaluate(() => window.__demo.calls);
    const changed = calls
      .filter((c) => c.kind === "changing")
      .map((c) => c.name);
    check(
      changed.length === 0 ||
        (await f.evaluate(() =>
          document.body.innerText.includes("This is a demo"),
        )),
      `changes only show "This is a demo" (${changed.join(", ") || "none attempted"})`,
    );
    check(
      seen.errors.length === 0,
      `no console errors or warnings${seen.errors.length ? ": " + seen.errors.join(" | ") : ""}`,
    );
    check(seen.outside.length === 0, "no request outside its own origin");
    await context.close();
  }

  // 5. Interactive: Meadow answers, and Try it ends.
  {
    console.log("\nInteractive: Meadow and Try it");
    const { page, seen, context } = await open(
      origin + "/index.html?interactive=1",
    );
    const f = await until(
      () => demoFrame(page).url().includes("app.html") && demoFrame(page),
      "the app frame",
    );
    await until(
      () =>
        f.evaluate(() =>
          document.body.innerText.includes("packages can be upgraded"),
        ),
      "the dashboard",
    );
    const demoToast = () =>
      f.evaluate(() => document.body.innerText.includes("This is a demo"));

    await f.locator('[data-guide="toolbar-assistant"]').click();
    const box = f.getByRole("textbox", { name: /message|ask/i }).first();
    await until(
      () => f.locator("#assistant-panel").isVisible(),
      "the Meadow panel",
    );
    await until(() => box.isEnabled(), "the message box to be usable");
    const panel = await chatText(f);
    check(
      !panel.includes("No assistant program found"),
      'the chat button does not show "No assistant program found"',
    );
    check(
      !(await demoToast()),
      'opening the panel does not raise the "This is a demo" toast',
    );
    await box.fill("How do I update everything?");
    await box.press("Enter");
    await until(
      async () => (await chatText(f)).includes("Upgrade all"),
      "the canned answer",
    );
    check(true, "Meadow answers a question with a canned reply");
    check(!(await demoToast()), "asking does not raise the toast");
    await shot(page, "interactive-meadow");

    // House rules: add one in Settings, and the panel says it is in use.
    await f.locator('[data-guide="nav-settings"]').click();
    // Settings is tabs: each shows its own sections, and search goes to one on another tab.
    for (const [tab, section] of [
      ["general", "settings-language"],
      ["updates", "settings-cooloff"],
      ["privacy", "settings-assistants"],
      ["meadow", "settings-chat"],
      ["data", "settings-data"],
      ["advanced", "settings-mirrors"],
    ]) {
      await f.locator(`[data-guide="settings-tab-${tab}"]`).click();
      await until(
        () => f.locator(`[data-guide="${section}"]`).isVisible(),
        `the ${tab} tab`,
      );
      await shot(page, `interactive-settings-${tab}`);
    }
    await f.getByRole("combobox", { name: "Search settings" }).fill("language");
    await f.getByRole("option", { name: /Language/ }).click();
    await until(
      () => f.locator('[data-guide="settings-language"]').isVisible(),
      "search to go to Language",
    );
    check(!(await demoToast()), "browsing Settings does not raise the toast");
    await f.locator('[data-guide="settings-tab-meadow"]').click();
    const rules = f.locator('[data-guide="settings-house-rules"]');
    await until(() => rules.isVisible(), "the house rules in Settings");
    await rules.getByLabel("New rule").fill("I upgrade postgresql by hand");
    await rules.getByRole("button", { name: "Add rule" }).click();
    await until(
      () => f.locator('[data-testid="chat-house-rules"]').isVisible(),
      "the panel to say rules are in use",
    );
    check(
      (
        await f.locator('[data-testid="chat-house-rules"]').innerText()
      ).includes("Using 1 house rule"),
      'the panel says "Using 1 house rule"',
    );
    check(
      !(await demoToast()),
      'house rules do not raise the "This is a demo" toast',
    );

    await f.locator('[data-guide="toolbar-assistant"]').click();
    await f.locator('[data-guide="nav-search"]').click();
    const search = f.locator('[data-guide="search-input"]');
    await search.fill("ripgrep");
    await search.press("Enter");
    const hit = f.getByText("ripgrep", { exact: true }).first();
    await until(() => hit.isVisible(), "the ripgrep result");
    await hit.click();
    await f
      .getByRole("dialog", { name: "ripgrep", exact: true })
      .getByRole("button", { name: "Try it", exact: true })
      .click();
    const dialog = f.getByRole("dialog", { name: "Try ripgrep" });
    await until(() => dialog.isVisible(), "the Try it dialog");
    const command = dialog.getByRole("combobox", { name: "Command" });
    await until(
      async () => (await command.inputValue()) === "rg",
      "the command to be filled in with rg",
    );
    check(true, "the command is rg, the program ripgrep provides");
    const willRun = () => dialog.locator("pre").first().innerText();
    await until(
      async () => (await willRun()).includes("-- rg --help"),
      "the plan to follow the fields",
    );
    await dialog.getByLabel("Arguments").fill("--version");
    await until(
      async () => (await willRun()).includes("-- rg --version"),
      "the plan to follow the arguments",
    );
    await dialog.getByLabel(/network/).check();
    await until(
      async () => !(await willRun()).includes("--deny-network"),
      "the plan to follow the network box",
    );
    check(
      true,
      '"This will run" follows the command, arguments and network box',
    );
    await dialog.getByRole("button", { name: "Run" }).click();
    await until(
      () =>
        dialog
          .getByRole("log")
          .innerText()
          .then((t) => t.includes("rg 14.1.1")),
      "the output",
    );
    await until(
      () => dialog.getByRole("button", { name: "Run" }).isEnabled(),
      "Run to come back",
    );
    check(true, "Run prints made-up output and ends, with Run back");
    await shot(page, "interactive-tryit");
    const calls = await f.evaluate(() => window.__demo.calls);
    check(
      calls.every((c) => c.kind !== "changing"),
      "neither changed anything",
    );
    check(
      seen.errors.length === 0,
      `no console errors or warnings${seen.errors.length ? ": " + seen.errors.join(" | ") : ""}`,
    );
    check(seen.outside.length === 0, "no request outside its own origin");
    await context.close();
  }

  // 6. Interactive: the install confirm shows its options, and the command follows them.
  {
    console.log("\nInteractive: install options");
    const { page, seen, context } = await open(
      origin + "/index.html?interactive=1",
    );
    const f = await until(
      () => demoFrame(page).url().includes("app.html") && demoFrame(page),
      "the app frame",
    );
    await until(
      () =>
        f.evaluate(() =>
          document.body.innerText.includes("packages can be upgraded"),
        ),
      "the dashboard",
    );
    await f.locator('[data-guide="nav-search"]').click();
    const search = f.locator('[data-guide="search-input"]');
    await search.fill("zoxide");
    await search.press("Enter");
    const card = f.getByText("zoxide", { exact: true }).first();
    await until(() => card.isVisible(), "the zoxide result");
    await card
      .locator('xpath=ancestor::*[.//button[normalize-space()="Install"]][1]')
      .getByRole("button", { name: "Install", exact: true })
      .first()
      .click();
    const confirm = f.getByRole("dialog", { name: /Install zoxide/ });
    await until(() => confirm.isVisible(), "the install confirm");
    const line = () => confirm.getByTestId("install-command").innerText();
    await until(
      async () => (await line()).includes("brew install zoxide"),
      "the plain command",
    );
    await confirm.getByText("Options", { exact: true }).click();
    await confirm
      .getByRole("checkbox", { name: /--build-from-source$/ })
      .check();
    await until(
      async () =>
        (await line()).includes("brew install --build-from-source zoxide"),
      "the command to follow the option",
    );
    check(
      true,
      "the install confirm lists the options and the command follows them",
    );
    await shot(page, "interactive-install-options");
    await confirm.getByRole("button", { name: "Cancel" }).click();
    const calls = await f.evaluate(() => window.__demo.calls);
    check(
      calls.every((c) => c.kind !== "changing"),
      "choosing options changed nothing",
    );
    check(
      seen.errors.length === 0,
      `no console errors or warnings${seen.errors.length ? ": " + seen.errors.join(" | ") : ""}`,
    );
    check(seen.outside.length === 0, "no request outside its own origin");
    await context.close();
  }

  // 7. Interactive: Maintenance shows the Intel Homebrew move and the version manager sync, and
  // pressing their buttons changes nothing.
  {
    console.log("\nInteractive: Intel Homebrew move and version manager sync");
    const { page, seen, context } = await open(
      origin + "/index.html?interactive=1",
    );
    const f = await until(
      () => demoFrame(page).url().includes("app.html") && demoFrame(page),
      "the app frame",
    );
    await until(
      () =>
        f.evaluate(() =>
          document.body.innerText.includes("packages can be upgraded"),
        ),
      "the dashboard",
    );
    await f.locator('[data-guide="nav-maintenance"]').click();
    const arm = f.locator('[data-guide="maintenance-arm-move"]');
    await until(() => arm.isVisible(), "the Intel Homebrew card");
    await arm.getByRole("button", { name: "Plan the move" }).click();
    await until(() => arm.getByText("To install: 2").isVisible(), "the plan");
    check(
      true,
      "the move shows what the Intel Homebrew has and what would be installed",
    );
    await arm
      .getByRole("button", { name: /^Install 2 with Apple Silicon Homebrew/ })
      .click();
    const confirm = f.getByRole("dialog", { name: /Install 2 packages/ });
    await until(() => confirm.isVisible(), "the install confirm");
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await shot(page, "interactive-arm-move");
    const sync = f.locator('[data-guide="maintenance-version-managers"]');
    await until(() => sync.isVisible(), "the version managers card");
    await sync.getByRole("button", { name: "Sync with nodenv" }).click();
    const syncConfirm = f.getByRole("dialog", {
      name: /Sync Homebrew's versions with nodenv/,
    });
    await until(() => syncConfirm.isVisible(), "the sync confirm");
    check(true, "the sync asks first and names the folder");
    await syncConfirm.getByRole("button", { name: "Cancel" }).click();
    const calls = await f.evaluate(() => window.__demo.calls);
    check(
      calls.every((c) => c.kind !== "changing"),
      "neither changed anything",
    );
    check(
      seen.errors.length === 0,
      `no console errors or warnings${seen.errors.length ? ": " + seen.errors.join(" | ") : ""}`,
    );
    check(seen.outside.length === 0, "no request outside its own origin");
    await context.close();
  }

  // 8. Interactive: Copy diagnostics previews made-up text and the GitHub token can't be saved in the demo.
  {
    console.log("\nInteractive: copy diagnostics and the GitHub token");
    const { page, seen, context } = await open(
      origin + "/index.html?interactive=1",
    );
    const f = await until(
      () => demoFrame(page).url().includes("app.html") && demoFrame(page),
      "the app frame",
    );
    await until(
      () =>
        f.evaluate(() =>
          document.body.innerText.includes("packages can be upgraded"),
        ),
      "the dashboard",
    );
    await f.locator('[data-guide="nav-maintenance"]').click();
    await f.getByRole("button", { name: "Copy diagnostics" }).click();
    const preview = f.getByTestId("diagnostics-text");
    await until(() => preview.isVisible(), "the diagnostics preview");
    check(
      (await preview.innerText()).includes("Nothing was sent anywhere"),
      "the preview shows the made-up diagnostics",
    );
    check(
      (await f
        .getByRole("link", { name: "Open a Homebrew issue in your browser" })
        .getAttribute("href")) ===
        "https://github.com/Homebrew/brew/issues/new/choose",
      "the issue link goes to Homebrew's form",
    );
    await f
      .getByRole("dialog")
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await f.locator('[data-guide="nav-settings"]').click();
    await f.locator('[data-guide="settings-tab-updates"]').click();
    const card = f.locator('[data-guide="settings-github-token"]');
    await until(() => card.isVisible(), "the GitHub token card");
    await card
      .getByLabel("GitHub access token", { exact: true })
      .fill("github_pat_11DEMO0DEMO0DEMO0DEMO0_demo");
    await card.getByRole("button", { name: "Save token" }).click();
    await until(
      () =>
        f.evaluate(() => document.body.innerText.includes("This is a demo")),
      "the demo toast",
    );
    check(
      (await card.getByTestId("github-token-saved").count()) === 0,
      "the demo does not keep a token",
    );
    const calls = await f.evaluate(() => window.__demo.calls);
    check(
      calls
        .filter((c) => c.kind === "changing")
        .every((c) => c.name === "SaveGitHubToken"),
      "only the refused save was attempted",
    );
    check(
      seen.errors.length === 0,
      `no console errors or warnings${seen.errors.length ? ": " + seen.errors.join(" | ") : ""}`,
    );
    check(seen.outside.length === 0, "no request outside its own origin");
    await context.close();
  }
} catch (e) {
  console.error(e);
  failed++;
} finally {
  await browser.close();
  server.close();
}

console.log(
  failed ? `\n${failed} check(s) failed` : "\nAll demo checks passed",
);
process.exit(failed ? 1 : 0);
