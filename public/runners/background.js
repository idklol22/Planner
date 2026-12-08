/* Background partner check, run by @capacitor/background-runner.
 *
 * Plain JS with no imports: the runner is a bare JS engine with only fetch,
 * CapacitorKV and CapacitorNotifications. The rules deliberately duplicate
 * src/notify/partner.ts and src/notify/controller.ts (handlePartnerView); the
 * vitest file src/notify/runner.test.ts runs this file against the same
 * scenarios to prove they behave the same. Change one, change the other.
 *
 * HONEST LIMITS: nothing here is guaranteed to run on a schedule.
 *  - iOS decides if and when a background task runs (based on how often the
 *    app is opened, battery, network). A check may come hours late, or not at
 *    all after the user force-quits the app. About 30 s of runtime per run.
 *  - Android repeats at best every 15 minutes (the plugin's WorkManager
 *    floor), and vendor battery savers can stop it entirely.
 *  - Only partner notices run here. My own reminders are plain scheduled
 *    local notifications created by the app, so they need no background run.
 *
 * Events (state lives in CapacitorKV: the runner keeps nothing between runs):
 *   configure  {hub, token, self, settings}  store what a check needs
 *   import     {queue, snapshot}             app -> runner, latest state
 *   export                                   runner -> app: {queue, snapshot}
 *   check                                    fetch the partner's day, notify
 * The token is only ever sent as the Authorization header; never logged. */

var PARTNER_ID = 2001;
var THROTTLE_MS = 2 * 60 * 60 * 1000;
var MAX_NAMES = 2;
var NOTIFIED_CAP = 500;
var LABELS = { me: "SJ", her: "SA" };

function kvGet(key) {
  try {
    var r = CapacitorKV.get(key);
    return r && typeof r.value === "string" && r.value !== "" ? r.value : null;
  } catch (e) {
    return null;
  }
}
function kvSet(key, value) {
  CapacitorKV.set(key, value);
}
function kvJson(key) {
  var raw = kvGet(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function localDate(d) {
  var m = d.getMonth() + 1;
  var day = d.getDate();
  return d.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
}

function freshQueue() {
  return { items: [], lastShownAt: null, notified: [] };
}
function validQueue(q) {
  if (!q || typeof q !== "object" || !Array.isArray(q.items) || !Array.isArray(q.notified)) return freshQueue();
  return { items: q.items, lastShownAt: typeof q.lastShownAt === "string" ? q.lastShownAt : null, notified: q.notified };
}

/* Same rule as newlyDone(): done now, live, top level, dated today, and not
 * already done in the previous snapshot. */
function newlyDone(prev, tasks, today) {
  var before = {};
  for (var i = 0; i < prev.length; i++) before[prev[i].id] = prev[i];
  var out = [];
  for (var j = 0; j < tasks.length; j++) {
    var t = tasks[j];
    if (t && t.done === true && !t.deletedAt && !t.archivedAt && !t.parentId && t.date === today &&
        !(before[t.id] && before[t.id].done === true)) out.push(t);
  }
  out.sort(function (a, b) {
    return ((a.order || 0) - (b.order || 0)) || String(a.id).localeCompare(String(b.id));
  });
  return out;
}

function message(items, label) {
  var shown = [];
  for (var i = 0; i < items.length && i < MAX_NAMES; i++) shown.push(items[i].title);
  var more = items.length - shown.length;
  var list = more > 0 ? shown.join(", ") + " and " + more + " more" : shown.join(", ");
  return { title: label + " did a task", body: label + " did: " + list };
}

function show(msg, at) {
  var n = { id: PARTNER_ID, title: msg.title, body: msg.body };
  if (at) n.scheduleAt = at;
  CapacitorNotifications.schedule([n]);
}

/* One pass over a fetched view: the same steps as handlePartnerView(). */
function process(view, other, settings, now) {
  var today = localDate(now);
  var tasks = view && Array.isArray(view.tasks) ? view.tasks : [];
  var snap = kvJson("snapshot");
  var queue = validQueue(kvJson("queue"));
  var reduced = [];
  for (var i = 0; i < tasks.length; i++) {
    var t = tasks[i];
    if (t && typeof t.id === "string" && t.date === today && !t.deletedAt && !t.archivedAt) {
      reduced.push({ id: t.id, title: t.title, date: t.date, done: t.done === true, parentId: t.parentId || null });
    }
  }
  kvSet("snapshot", JSON.stringify({ date: today, savedAt: now.toISOString(), tasks: reduced }));
  if (!settings || settings.partner === false) {
    kvSet("queue", JSON.stringify(queue));
    return;
  }
  if (snap && snap.date === today && Array.isArray(snap.tasks)) {
    var known = {};
    for (var a = 0; a < queue.notified.length; a++) known[queue.notified[a]] = true;
    for (var b = 0; b < queue.items.length; b++) known[queue.items[b].id] = true;
    var done = newlyDone(snap.tasks, tasks, today);
    for (var c = 0; c < done.length; c++) {
      if (known[done[c].id]) continue;
      known[done[c].id] = true;
      queue.items.push({ id: done[c].id, title: done[c].title, addedAt: now.toISOString() });
    }
  }
  var label = LABELS[other] || "";
  if (queue.items.length > 0) {
    var elapsed = queue.lastShownAt === null ? Infinity : now.getTime() - Date.parse(queue.lastShownAt);
    var open = elapsed >= THROTTLE_MS || elapsed < 0; // a backwards clock must not mute us
    if (open) {
      show(message(queue.items, label), null);
      var ids = [];
      for (var k = 0; k < queue.items.length; k++) ids.push(queue.items[k].id);
      queue = { items: [], lastShownAt: now.toISOString(), notified: queue.notified.concat(ids).slice(-NOTIFIED_CAP) };
    } else {
      show(message(queue.items, label), new Date(Date.parse(queue.lastShownAt) + THROTTLE_MS));
    }
  }
  kvSet("queue", JSON.stringify(queue));
}

addEventListener("configure", function (resolve, reject, args) {
  try {
    var a = args || {};
    kvSet("cfg", JSON.stringify({ hub: a.hub || "", token: a.token || "", self: a.self || "" }));
    kvSet("settings", JSON.stringify(a.settings || {}));
    resolve();
  } catch (e) {
    reject(e);
  }
});

addEventListener("import", function (resolve, reject, args) {
  try {
    var a = args || {};
    if (a.queue) kvSet("queue", JSON.stringify(validQueue(a.queue)));
    if (a.snapshot) kvSet("snapshot", JSON.stringify(a.snapshot));
    resolve();
  } catch (e) {
    reject(e);
  }
});

addEventListener("export", function (resolve, reject) {
  try {
    resolve({ queue: kvJson("queue"), snapshot: kvJson("snapshot") });
  } catch (e) {
    reject(e);
  }
});

addEventListener("check", function (resolve, reject) {
  try {
    var cfg = kvJson("cfg");
    if (!cfg || !cfg.hub || !cfg.token || (cfg.self !== "me" && cfg.self !== "her")) {
      resolve(); // not configured: make no request at all
      return;
    }
    var settings = kvJson("settings") || {};
    if (settings.partner === false) {
      resolve();
      return;
    }
    var other = cfg.self === "me" ? "her" : "me";
    var base = String(cfg.hub).replace(/\/+$/, "");
    fetch(base + "/shared?profile=" + other, {
      method: "GET",
      headers: { Authorization: "Bearer " + cfg.token, Accept: "application/json" },
    })
      .then(function (res) {
        if (!res || !res.ok) return null;
        return res.json();
      })
      .then(function (view) {
        if (view) process(view, other, settings, new Date());
        resolve();
      })
      .catch(function () {
        resolve(); // offline or hub down: try again at the next run
      });
  } catch (e) {
    reject(e);
  }
});
