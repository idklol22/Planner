// Two-device notification e2e. SJ (profile "me", token a*64) and SA (profile "her", token b*64)
// each run the built app in an isolated browser context against the localhost hub (real
// router, in-memory store). A `?e2e=1` build hook captures every notifier call and lets the
// test move the notification clock. Nothing here touches the production hub.
const puppeteer = require(process.env.E2E_PUPPETEER || "C:/code/LearnHarness/wt-v2-prod/node_modules/puppeteer-core");

const EDGE = process.env.E2E_BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const APP = "http://127.0.0.1:5411";
const HUB = "http://127.0.0.1:5412";
const TOKEN_SJ = "a".repeat(64);
const TOKEN_SA = "b".repeat(64);
const HOUR = 3_600_000;

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  -> ${detail}`}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, timeout = 20000) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(150);
  }
}

const now = new Date();
const TODAY = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
const stamp = () => new Date().toISOString();

async function hub(token, path, init = {}) {
  const res = await fetch(HUB + path, { ...init, headers: { Authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers || {}) } });
  if (!res.ok) throw new Error(`${path} -> ${res.status}`);
  return res.json();
}

async function seedSJ() {
  const t = stamp();
  const category = (id, name, order) => ({ id, name, color: "#4f8cff", icon: null, order, linkedSubjectId: null, archived: false, shared: true, createdAt: t, updatedAt: t, deletedAt: null });
  const task = (id, title, categoryId, order) => ({
    id, title, date: TODAY, categoryId, parentId: null, seriesId: null, order, done: false, completedAt: null, time: null,
    durationMin: null, rrule: null, deadline: false, kind: "general", note: null, createdAt: t, updatedAt: t, deletedAt: null, archivedAt: null,
  });
  await hub(TOKEN_SJ, "/ops", {
    method: "POST",
    body: JSON.stringify({
      ops: [
        { table: "category", row: category("cat-work", "Work", 0) },
        { table: "category", row: category("cat-home", "Home", 1) },
        { table: "task", row: task("t-a", "Work A", "cat-work", 0) },
        { table: "task", row: task("t-b", "Work B", "cat-work", 1) },
        { table: "task", row: task("t-c", "Work C", "cat-work", 2) },
        { table: "task", row: task("t-d", "Work D", "cat-work", 3) },
        { table: "task", row: task("t-e", "Home E", "cat-home", 4) },
        { table: "task", row: task("t-f", "Home F", "cat-home", 5) },
      ],
    }),
  });
}

async function openApp(browser, { token, profile, query = "", settings }) {
  const context = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 420, height: 900 });
  await page.evaluateOnNewDocument(
    (seed) => {
      if (sessionStorage.getItem("__e2eSeeded")) return;
      sessionStorage.setItem("__e2eSeeded", "1");
      localStorage.setItem("planner.hub.v1", JSON.stringify({ url: seed.hub, token: seed.token }));
      localStorage.setItem("planner.profile", seed.profile);
      if (seed.settings) localStorage.setItem("planner.notify.v1", JSON.stringify(seed.settings));
    },
    { hub: HUB, token, profile, settings },
  );
  await page.goto(`${APP}/?e2e=1${query}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('button[aria-label="Menu"]', { timeout: 30000 });
  return page;
}

const calls = (page) => page.evaluate(() => window.__notifyE2E.calls.slice());
const clearCalls = (page) => page.evaluate(() => { window.__notifyE2E.calls.length = 0; });
const partnerShown = (cs) => cs.filter((c) => c.op === "schedule" && c.id === 2001);
const lastFor = (cs, id) => [...cs].reverse().find((c) => (c.op === "schedule" && c.id === id) || (c.op === "cancel" && c.ids.includes(id)));

async function pollPartner(page) {
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await sleep(1200);
}
async function tick(page, title) {
  await page.waitForSelector(`button[aria-label='Mark "${title}" done']`, { timeout: 15000 });
  await page.click(`button[aria-label='Mark "${title}" done']`);
}
async function hubShowsDone(titles) {
  await until(async () => {
    const view = await hub(TOKEN_SA, "/shared?profile=me");
    return titles.every((t) => view.tasks.some((x) => x.title === t && x.done === true));
  }, `hub to show ${titles.join(", ")} done`);
}
async function openSettings(page) {
  await page.click('button[aria-label="Menu"]');
  await page.waitForSelector('[role="menuitem"]');
  await page.evaluate(() => [...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent.trim() === "Settings").click());
  await page.waitForSelector('button[role="switch"][aria-label="Pending-task reminders"], button[role="switch"][aria-label^="Notify me when"]', { timeout: 15000 });
}
async function clickLabel(page, text) {
  const ok = await page.evaluate((t) => {
    const label = [...document.querySelectorAll("label")].find((l) => l.textContent.trim() === t);
    if (!label) return false;
    label.click();
    return true;
  }, text);
  if (!ok) throw new Error(`no label ${text}`);
}

(async () => {
  await seedSJ();
  const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ["--no-sandbox"] });
  try {
    // SJ device: reminders every 2 h, no quiet hours, only the Work list; clock pinned to 09:30.
    const sj = await openApp(browser, {
      token: TOKEN_SJ, profile: "me", query: "&now=09:30",
      settings: { reminders: true, intervalHours: 2, quietStart: "00:00", quietEnd: "00:00", categoryIds: ["cat-work"], partner: true },
    });
    await sj.waitForSelector(`button[aria-label='Mark "Work A" done']`, { timeout: 30000 });
    const initial = await until(async () => lastFor(await calls(sj), 1001), "first reminder", 15000);
    check("(3) reminder lists only the picked list's pending tasks", initial.op === "schedule" && initial.body === "Pending: Work A, Work B, Work C, Work D", JSON.stringify(initial));
    check("(3) reminder uses the fixed ids 1001-1003 (one replaces the next)", (await calls(sj)).filter((c) => c.op === "schedule").every((c) => [1001, 1002, 1003].includes(c.id)), "other ids used");

    // SA device: baseline poll first.
    const sa = await openApp(browser, { token: TOKEN_SA, profile: "her", settings: { partner: true } });
    await until(() => sa.evaluate(() => !!localStorage.getItem("planner.notify.snapshot.v1")), "SA baseline snapshot");
    check("baseline view announces nothing", partnerShown(await calls(sa)).length === 0, "notice on baseline");

    // (1) SJ ticks one task -> SA gets one notice
    await tick(sj, "Work A");
    await hubShowsDone(["Work A"]);
    await pollPartner(sa);
    const first = partnerShown(await calls(sa));
    check('(1) SA gets exactly one notice "SJ did: Work A"', first.length === 1 && first[0].immediate && first[0].body === "SJ did: Work A" && first[0].title === "SJ did a task", JSON.stringify(first));
    const shownAt = Date.now();

    // (2) three more within minutes -> deferred batch at +2h, id 2001
    await tick(sj, "Work B");
    await tick(sj, "Work C");
    await tick(sj, "Home E");
    await hubShowsDone(["Work B", "Work C", "Home E"]);
    await pollPartner(sa);
    const second = partnerShown(await calls(sa));
    const deferred = second[second.length - 1];
    check("(2) no new immediate notice inside 2 h", second.filter((c) => c.immediate).length === 1, JSON.stringify(second));
    check('(2) one batched notice at +2h, id 2001, "SJ did: Work B, Work C and 1 more"',
      second.length === 2 && !deferred.immediate && deferred.body === "SJ did: Work B, Work C and 1 more" && Math.abs(Date.parse(deferred.at) - (shownAt + 2 * HOUR)) < 3 * 60_000, JSON.stringify(deferred));
    // after the 2h mark with the app open, the queued batch is shown at once
    await sa.evaluate((ms) => window.__notifyE2E.advance(ms), 2 * HOUR + 60_000);
    await clearCalls(sa);
    await pollPartner(sa);
    const flushed = partnerShown(await calls(sa));
    check("(2b) after 2 h the queued batch shows immediately, once", flushed.length === 1 && flushed[0].immediate && flushed[0].body === "SJ did: Work B, Work C and 1 more", JSON.stringify(flushed));
    await clearCalls(sa);
    await pollPartner(sa);
    check("(2c) nothing is announced twice on later polls", (await calls(sa)).filter((c) => c.op === "schedule").length === 0, JSON.stringify(await calls(sa)));

    // (3) list filter through the real Settings UI on SJ
    const afterTicks = await until(async () => { const l = lastFor(await calls(sj), 1001); return l && l.body === "Pending: Work D" ? l : null; }, "reminder after ticks");
    check("(3) completed tasks drop out of the reminder", !!afterTicks, "");
    await openSettings(sj);
    await clearCalls(sj);
    await clickLabel(sj, "Home"); // Work + Home = every list
    const both = await until(async () => { const l = lastFor(await calls(sj), 1001); return l && l.op === "schedule" && l.body === "Pending: Work D, Home F" ? l : null; }, "reminder with both lists", 15000).catch(() => null);
    check("(3) adding a list adds its tasks", !!both, JSON.stringify(await calls(sj)));
    await clickLabel(sj, "Work"); // leaves only Home
    const homeOnly = await until(async () => { const l = lastFor(await calls(sj), 1001); return l && l.op === "schedule" && l.body === "Pending: Home F" ? l : null; }, "home-only reminder", 15000).catch(() => null);
    check("(3) turning a list off removes its tasks", !!homeOnly, JSON.stringify(await calls(sj)));

    // (4) reminders off -> 1001-1003 cancelled
    await clearCalls(sj);
    await sj.evaluate(() => document.querySelector('button[role="switch"][aria-label="Pending-task reminders"]').click());
    const cancelled = await until(async () => (await calls(sj)).find((c) => c.op === "cancel" && [1001, 1002, 1003].every((id) => c.ids.includes(id))), "cancel of 1001-1003", 15000).catch(() => null);
    check("(4) reminders off cancels ids 1001-1003", !!cancelled && (await calls(sj)).every((c) => c.op === "cancel"), JSON.stringify(await calls(sj)));

    // (5) partner toggle off on SA -> nothing captured
    await openSettings(sa);
    await sa.evaluate(() => document.querySelector('button[role="switch"][aria-label="Notify me when SJ completes tasks"]').click());
    await sleep(300);
    await clearCalls(sa);
    // SJ completes another task through the hub (same op the app sends) while SA has notices off
    const rows = (await hub(TOKEN_SA, "/shared?profile=me")).tasks.filter((x) => x.title === "Work D");
    await hub(TOKEN_SJ, "/ops", { method: "POST", body: JSON.stringify({ ops: [{ table: "task", row: { ...rows[0], done: true, completedAt: stamp(), updatedAt: new Date(Date.now() + 5000).toISOString() } }] }) });
    await pollPartner(sa);
    check("(5) partner toggle off: nothing is scheduled or shown", (await calls(sa)).filter((c) => c.op === "schedule").length === 0, JSON.stringify(await calls(sa)));
  } catch (error) {
    check(`unexpected error: ${error.message}`, false, error.stack);
  } finally {
    await browser.close();
  }
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})();
