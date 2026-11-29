#!/usr/bin/env node
// Pure, read-only audit of the two-person sharing contract. No network, no Supabase, no writes.
// Usage: node tests-shared/profile-sharing-audit.mjs [--json] [--report-only]
// Exit 1 when a check fails, unless --report-only is given.
//
// The helpers are exported so tests-shared/profile-sharing-audit.test.mjs can
// prove they do not report harmless differences as FAILs.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(import.meta.url);
export const ROOT = resolve(dirname(SCRIPT), "..");

/** Canonical bridge keys both platforms must parse. Aliases and extra keys are harmless. */
export const REQUIRED_SNAPSHOT_KEYS = [
  "date",
  "heading",
  "categories",
  "name",
  "done",
  "total",
  "notes",
];

/** Keys are read from the parser files only. Scanning every .kt/.swift file in
 *  a package would count unrelated SharedPreferences/intent/CodingKeys keys and
 *  make the audit brittle to refactors. */
export const ANDROID_SNAPSHOT_PARSER = "android/app/src/main/java/dev/planner/app/WidgetData.kt";
export const IOS_SNAPSHOT_PARSER = "ios/App/PlannerWidgets/Shared/SharedSnapshot.swift";

export const exists = (rel, root = ROOT) => existsSync(join(root, rel));
export const read = (rel, root = ROOT) =>
  exists(rel, root) ? readFileSync(join(root, rel), "utf8") : null;
export const missing = (files, root = ROOT) => files.filter((f) => !exists(f, root));

/** JSON keys used by the Kotlin snapshot parser: direct JSONObject accessors
 *  and the file's `text(obj, "key")` / `count(obj, "key")` / `color(obj, "key")`
 *  helpers (nested calls included). */
export function jsonKeysFromKotlin(sources) {
  const keys = new Set();
  const access =
    /\.(?:opt(?:String|Boolean|Int|Long|Double|Float|JSONObject|JSONArray)|getString|getBoolean|getInt|getDouble|getJSONObject|getJSONArray)\(\s*"([A-Za-z0-9_]+)"/g;
  const helper = /\b(?:text|count|color)\(\s*[A-Za-z0-9_]+\s*,\s*"([A-Za-z0-9_]+)"/g;
  for (const src of sources) {
    for (const m of src.matchAll(access)) keys.add(m[1]);
    for (const m of src.matchAll(helper)) keys.add(m[1]);
  }
  return keys;
}

/** Swift keys come from CodingKeys enums (the declared JSON shape) plus
 *  `forKey: .x` accesses. A bare `case a, b` in some other enum or a switch is
 *  not a snapshot key — counting those was a false positive. */
export function jsonKeysFromSwift(src) {
  const keys = new Set();
  if (!src) return keys;
  const enums = /enum\s+CodingKeys\s*:[^{]*\{([\s\S]*?)\}/g;
  for (const block of src.matchAll(enums)) {
    for (const m of block[1].matchAll(/^\s*case\s+([A-Za-z0-9_][A-Za-z0-9_,\s]*)$/gm)) {
      for (const part of m[1].split(",")) {
        const key = part.trim();
        if (key) keys.add(key);
      }
    }
  }
  for (const m of src.matchAll(/forKey:\s*\.([A-Za-z0-9_]+)/g)) keys.add(m[1]);
  return keys;
}

/** Body of one route branch. Stop at the next `} else if (request.method`, not
 *  at a nested `} else if (`, so a helper branch cannot truncate the body. */
export function sliceRouteBody(logic, at) {
  if (at < 0) return "";
  const next = logic.indexOf("} else if (request.method", at + 1);
  return logic.slice(at, next < 0 ? at + 3000 : next);
}

/** Static check of the hub routes: /shared is a read, notes are the only
 *  cross-profile write, and sync rows are stamped with the device's profile. */
export function auditRoutes(logic) {
  const routeRe = /request\.method\s*===\s*"([A-Z]+)"\s*&&\s*path\s*===\s*"([^"]+)"/g;
  const routes = [...logic.matchAll(routeRe)].map((m) => ({ method: m[1], path: m[2] }));
  const sharedRoutes = routes.filter((r) => r.path === "/shared" || r.path.startsWith("/shared/"));
  // Only GET /shared and POST /shared/notes exist; no other /shared verb or sub-route.
  const badShared = sharedRoutes.filter(
    (r) => !(r.path === "/shared" && r.method === "GET") &&
      !(r.path === "/shared/notes" && r.method === "POST"),
  );

  const sharedBody = sliceRouteBody(logic, logic.indexOf('path === "/shared"'));
  const notesBody = sliceRouteBody(logic, logic.indexOf('path === "/shared/notes"'));
  const opsBody = sliceRouteBody(logic, logic.indexOf('path === "/ops"'));

  const failures = [];
  if (!routes.some((r) => r.method === "GET" && r.path === "/shared")) failures.push("GET /shared missing");
  if (!/store\.sharedView\(/.test(sharedBody)) failures.push("GET /shared is not read-only via sharedView()");
  if (/store\.(?:upsertRows|addSharedNote)\(/.test(sharedBody)) failures.push("GET /shared writes data");
  if (badShared.length) {
    failures.push(`unexpected mutating /shared route(s): ${badShared.map((r) => `${r.method} ${r.path}`).join(", ")}`);
  }
  if (!routes.some((r) => r.method === "POST" && r.path === "/shared/notes")) failures.push("POST /shared/notes missing");
  if (!/store\.addSharedNote\(/.test(notesBody)) failures.push("notes route does not call addSharedNote()");
  if (/store\.upsertRows\(/.test(notesBody)) failures.push("notes route writes sync rows");
  if (!/author:\s*profile\b/.test(notesBody)) failures.push("note author is not taken from the authenticated device");

  // Stamp check is scoped to the /ops route and its *second* argument. A row
  // field named `target` or a `body.` reference elsewhere is not a false alarm.
  if (!/store\.upsertRows\(\s*ops\s*,\s*profile\s*\)/.test(opsBody)) {
    failures.push("sync writes are not stamped with the device profile");
  }
  if (/store\.upsertRows\(\s*ops\s*,\s*[^)]*(?:target|requested|searchParams|body\.)/.test(logic)) {
    failures.push("a client-supplied profile reaches upsertRows()");
  }

  return {
    ok: failures.length === 0,
    failures,
    detail: failures.length
      ? failures.join("; ")
      : `routes: ${sharedRoutes.map((r) => `${r.method} ${r.path}`).join(", ")}; ownership from device profile; notes only cross-profile write`,
  };
}

export function runAudit(root = ROOT) {
  const results = [];
  function check(name, fn) {
    try {
      const { ok, detail } = fn();
      results.push({ name, ok: Boolean(ok), detail });
    } catch (err) {
      results.push({ name, ok: false, detail: `threw: ${err?.message ?? String(err)}` });
    }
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
    const absent = missing(ANDROID_WIDGET_FILES, root);
    return {
      ok: absent.length === 0,
      detail: absent.length ? `missing: ${absent.join(", ")}` : `${ANDROID_WIDGET_FILES.length} files present`,
    };
  });

  check("iOS Capacitor widget sources exist", () => {
    const absent = missing(IOS_WIDGET_FILES, root);
    return {
      ok: absent.length === 0,
      detail: absent.length ? `missing: ${absent.join(", ")}` : `${IOS_WIDGET_FILES.length} files present`,
    };
  });

  check("Both platforms parse the same shared snapshot shape", () => {
    const androidKeys = jsonKeysFromKotlin([read(ANDROID_SNAPSHOT_PARSER, root) ?? ""]);
    const iosKeys = jsonKeysFromSwift(read(IOS_SNAPSHOT_PARSER, root));
    const missingAndroid = REQUIRED_SNAPSHOT_KEYS.filter((k) => !androidKeys.has(k)).sort();
    const missingIos = REQUIRED_SNAPSHOT_KEYS.filter((k) => !iosKeys.has(k)).sort();
    const ok = missingAndroid.length === 0 && missingIos.length === 0;
    const parts = [
      `Android keys: ${[...androidKeys].sort().join(", ") || "(none)"}`,
      `iOS keys: ${[...iosKeys].sort().join(", ") || "(none)"}`,
    ];
    if (missingAndroid.length) parts.push(`Android missing: ${missingAndroid.join(", ")}`);
    if (missingIos.length) parts.push(`iOS missing: ${missingIos.join(", ")}`);
    return { ok, detail: parts.join(" | ") };
  });

  check("Category privacy defaults to shared", () => {
    const sql = read("supabase/migrations/20261130000001_profile_sharing.sql", root) ?? "";
    const column =
      /alter\s+table\s+public\.category\s+add\s+column\s+if\s+not\s+exists\s+shared\s+(boolean\s+not\s+null\s+default\s+true|integer\s+not\s+null\s+default\s+1)\b/i.exec(sql);
    return {
      ok: Boolean(column),
      detail: column ? `category.shared ${column[1]}` : "category.shared default-shared declaration not found",
    };
  });

  check("Profile columns and shared_note table exist", () => {
    const sql = read("supabase/migrations/20261130000001_profile_sharing.sql", root) ?? "";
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

  check("No route writes another profile's data", () =>
    auditRoutes(read("supabase/functions/hub/lib/logic.ts", root) ?? ""),
  );

  return results;
}

// ── CLI ───────────────────────────────────────────────────────────────────────
if (process.argv[1] && resolve(process.argv[1]) === SCRIPT) {
  const argv = process.argv.slice(2);
  const asJson = argv.includes("--json");
  const reportOnly = argv.includes("--report-only");
  const results = runAudit();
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
}
