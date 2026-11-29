#!/usr/bin/env node
// Pure, read-only audit of the two-person sharing contract. No network, no Supabase, no writes.
// Usage: node tests-shared/profile-sharing-audit.mjs [--json] [--report-only]
// Exit 1 when a check fails, unless --report-only is given.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const asJson = argv.includes("--json");
const reportOnly = argv.includes("--report-only");

const exists = (rel) => existsSync(join(ROOT, rel));
const read = (rel) => (exists(rel) ? readFileSync(join(ROOT, rel), "utf8") : null);
const missing = (files) => files.filter((f) => !exists(f));

const results = [];
function check(name, fn) {
  try {
    const { ok, detail } = fn();
    results.push({ name, ok: Boolean(ok), detail });
  } catch (err) {
    results.push({ name, ok: false, detail: `threw: ${err?.message ?? String(err)}` });
  }
}

function kotlinFiles(dir) {
  if (!existsSync(join(ROOT, dir))) return [];
  return readdirSync(join(ROOT, dir), { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".kt"))
    .map((e) => read(join(dir, e.name)) ?? "");
}

function jsonKeysFromKotlin(sources) {
  const keys = new Set();
  const re = /\.(?:opt(?:String|Boolean|Int|Long|Double|Float|JSONObject|JSONArray)|getString|getBoolean|getInt|getDouble|getJSONObject|getJSONArray)\(\s*"([A-Za-z0-9_]+)"/g;
  const helper = /\b(?:text|count|color)\(\s*[A-Za-z0-9_]+\s*,\s*"([A-Za-z0-9_]+)"/g;
  for (const src of sources) {
    for (const m of src.matchAll(re)) keys.add(m[1]);
    for (const m of src.matchAll(helper)) keys.add(m[1]);
  }
  return keys;
}

function jsonKeysFromSwift(src) {
  const keys = new Set();
  if (!src) return keys;
  for (const m of src.matchAll(/^\s*case\s+([A-Za-z0-9_][A-Za-z0-9_,\s]*)$/gm)) {
    for (const part of m[1].split(",")) {
      const key = part.trim();
      if (key) keys.add(key);
    }
  }
  for (const m of src.matchAll(/forKey:\s*\.([A-Za-z0-9_]+)/g)) keys.add(m[1]);
  return keys;
}

const ANDROID_WIDGET_FILES = [
  "android/app/src/main/java/dev/planner/app/WidgetData.kt",
  "android/app/src/main/java/dev/planner/app/PlannerWidget.kt",
  "android/app/src/main/java/dev/planner/app/PlannerWidgetReceiver.kt",
  "android/app/src/main/java/dev/planner/app/PlannerWidgetPlugin.kt",
  "android/app/src/main/res/xml/planner_widget_info.xml",
];

const IOS_WIDGET_FILES = [
  "ios/App/PlannerWidgets/Shared/WidgetModels.swift",
  "ios/App/PlannerWidgets/Shared/SharedSnapshot.swift",
  "ios/App/PlannerWidgets/Views/SharedWidgetView.swift",
  "ios/App/PlannerWidgets/Widgets/SharedWidget.swift",
  "ios/App/App/PlannerWidgetPlugin.swift",
];

check("Android Capacitor widget sources exist", () => {
  const absent = missing(ANDROID_WIDGET_FILES);
  return {
    ok: absent.length === 0,
    detail: absent.length ? `missing: ${absent.join(", ")}` : `${ANDROID_WIDGET_FILES.length} files present`,
  };
});

check("iOS Capacitor widget sources exist", () => {
  const absent = missing(IOS_WIDGET_FILES);
  return {
    ok: absent.length === 0,
    detail: absent.length ? `missing: ${absent.join(", ")}` : `${IOS_WIDGET_FILES.length} files present`,
  };
});

check("Both platforms parse the same shared snapshot shape", () => {
  const androidKeys = jsonKeysFromKotlin(
    kotlinFiles("android/app/src/main/java/dev/planner/app"),
  );
  const iosKeys = jsonKeysFromSwift(read("ios/App/PlannerWidgets/Shared/SharedSnapshot.swift"));
  // Both platforms must understand the canonical shared-snapshot contract;
  // extra legacy/alias keys on one side are harmless.
  const required = ["date", "heading", "categories", "name", "done", "total", "notes"];
  const missingAndroid = required.filter((k) => !androidKeys.has(k)).sort();
  const missingIos = required.filter((k) => !iosKeys.has(k)).sort();
  const ok = missingAndroid.length === 0 && missingIos.length === 0;
  const parts = [`Android keys: ${[...androidKeys].sort().join(", ") || "(none)"}`,
    `iOS keys: ${[...iosKeys].sort().join(", ") || "(none)"}`];
  if (missingAndroid.length) parts.push(`Android missing: ${missingAndroid.join(", ")}`);
  if (missingIos.length) parts.push(`iOS missing: ${missingIos.join(", ")}`);
  return { ok, detail: parts.join(" | ") };
});

check("Category privacy defaults to shared", () => {
  const sql = read("supabase/migrations/20261130000001_profile_sharing.sql") ?? "";
  const column = /alter\s+table\s+public\.category\s+add\s+column\s+if\s+not\s+exists\s+shared\s+(boolean\s+not\s+null\s+default\s+true|integer\s+not\s+null\s+default\s+1)\b/i.exec(sql);
  return {
    ok: Boolean(column),
    detail: column ? `category.shared ${column[1]}` : "category.shared default-shared declaration not found",
  };
});

check("Profile columns and shared_note table exist", () => {
  const sql = read("supabase/migrations/20261130000001_profile_sharing.sql") ?? "";
  const failures = [];
  for (const table of ["device", "task", "goal", "category"]) {
    const re = new RegExp(`alter\\s+table\\s+public\\.${table}\\s+add\\s+column\\s+if\\s+not\\s+exists\\s+profile\\b`, "i");
    if (!re.test(sql)) failures.push(`${table}.profile`);
  }
  if (!/create\s+table\s+if\s+not\s+exists\s+public\.shared_note\b/i.test(sql)) failures.push("shared_note table");
  return {
    ok: failures.length === 0,
    detail: failures.length ? `missing: ${failures.join(", ")}` : "device/task/goal/category.profile + shared_note present",
  };
});

check("No route writes another profile's data", () => {
  const logic = read("supabase/functions/hub/lib/logic.ts") ?? "";
  const routeRe = /request\.method\s*===\s*"([A-Z]+)"\s*&&\s*path\s*===\s*"([^"]+)"/g;
  const routes = [...logic.matchAll(routeRe)].map((m) => ({ method: m[1], path: m[2] }));
  const sharedRoutes = routes.filter((r) => r.path === "/shared" || r.path.startsWith("/shared/"));
  const badShared = sharedRoutes.filter((r) => r.method !== "GET" && r.path !== "/shared/notes");

  const sharedAt = logic.indexOf('path === "/shared"');
  const notesAt = logic.indexOf('path === "/shared/notes"');
  const slice = (at) => {
    if (at < 0) return "";
    const next = logic.indexOf("} else if (", at + 1);
    return logic.slice(at, next < 0 ? at + 3000 : next);
  };
  const sharedBody = slice(sharedAt);
  const notesBody = slice(notesAt);

  const failures = [];
  if (!routes.some((r) => r.method === "GET" && r.path === "/shared")) failures.push("GET /shared missing");
  if (!/store\.sharedView\(/.test(sharedBody)) failures.push("GET /shared is not read-only via sharedView()");
  if (badShared.length) failures.push(`unexpected mutating /shared route(s): ${badShared.map((r) => `${r.method} ${r.path}`).join(", ")}`);
  if (!routes.some((r) => r.method === "POST" && r.path === "/shared/notes")) failures.push("POST /shared/notes missing");
  if (!/store\.addSharedNote\(/.test(notesBody)) failures.push("notes route does not call addSharedNote()");
  if (/upsertRows\(/.test(notesBody)) failures.push("notes route writes sync rows");
  if (!/author:\s*profile\b/.test(notesBody)) failures.push("note author is not taken from the authenticated device");
  if (!/store\.upsertRows\(ops,\s*profile\)/.test(logic)) failures.push("sync writes are not stamped with the device profile");
  if (/store\.upsertRows\([^)]*(?:target|requested|searchParams|body\.)/.test(logic)) failures.push("a client-supplied profile reaches upsertRows()");

  return {
    ok: failures.length === 0,
    detail: failures.length
      ? failures.join("; ")
      : `routes: ${sharedRoutes.map((r) => `${r.method} ${r.path}`).join(", ")}; ownership from device profile; notes only cross-profile write`,
  };
});

const passed = results.filter((r) => r.ok).length;
const failed = results.length - passed;

if (asJson) {
  process.stdout.write(`${JSON.stringify({ root: ROOT, passed, failed, results }, null, 2)}\n`);
} else {
  console.log("Planner profile-sharing audit");
  console.log("============================");
  for (const r of results) console.log(`[${r.ok ? "PASS" : "FAIL"}] ${r.name}\n       ${r.detail}`);
  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed) console.log("Gaps found — see the FAIL lines above.");
}

process.exitCode = failed > 0 && !reportOnly ? 1 : 0;
