#!/usr/bin/env node
// Pure, read-only audit of the two-person sharing contract. No network, no Supabase, no writes.
// Usage: node tests-shared/profile-sharing-audit.mjs [--json] [--report-only]
// Exit 1 when a check fails, unless --report-only is given.
//
// The helpers are exported so tests-shared/profile-sharing-audit.test.mjs can
// prove they do not report harmless differences as FAILs.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(import.meta.url);
export const ROOT = resolve(dirname(SCRIPT), "..");

/** Canonical bridge keys both platforms must parse. Aliases and extra keys are harmless. */
export const REQUIRED_SNAPSHOT_KEYS = [
  "date",
  "heading",
  "profile",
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

/** Split a call's argument list on top-level commas only. */
function splitArgs(text) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if ("([{".includes(ch)) depth += 1;
    else if (")]}".includes(ch)) depth -= 1;
    else if (ch === "," && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

/** Every `store.<method>(...)` call site, with its top-level arguments.
 *  The static audit must enumerate all call sites, not just the /ops route. */
export function callSites(source, method) {
  const sites = [];
  const re = new RegExp(`store\\.${method}\\(`, "g");
  for (const match of source.matchAll(re)) {
    let depth = 1;
    let quote = null;
    let i = match.index + match[0].length;
    while (i < source.length && depth > 0) {
      const ch = source[i];
      if (quote) {
        if (ch === "\\") i += 2;
        else {
          if (ch === quote) quote = null;
          i += 1;
        }
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") quote = ch;
      else if (ch === "(") depth += 1;
      else if (ch === ")") depth -= 1;
      i += 1;
    }
    const end = depth === 0 ? i - 1 : i;
    const args = splitArgs(source.slice(match.index + match[0].length, end)).map((a) => a.trim());
    sites.push({ at: match.index, args, second: args[1] ?? null });
  }
  return sites;
}

export const upsertCallSites = (logic) => callSites(logic, "upsertRows");

/** The command queue has four routes: two use exact paths, two use the router's
 *  `:id` regexes. Every one must pass the authenticated device profile to the
 *  store; a client-supplied owner or an unscoped lookup would let one person
 *  read, claim or complete the other's harness.note command. */
export const COMMAND_ROUTES = [
  { method: "POST", path: "/commands", storeMethod: "enqueueCommand", needle: 'path === "/commands"' },
  {
    method: "GET",
    path: "/commands/:id",
    storeMethod: "getCommand",
    needle: '/^\\/commands\\/[^/]+$/',
  },
  {
    method: "POST",
    path: "/commands/claim",
    storeMethod: "claimCommand",
    needle: 'path === "/commands/claim"',
  },
  {
    method: "POST",
    path: "/commands/:id/complete",
    storeMethod: "completeCommand",
    needle: '/^\\/commands\\/[^/]+\\/complete$/',
  },
];

export function auditCommandRoutes(logic) {
  const failures = [];
  for (const route of COMMAND_ROUTES) {
    if (!logic.includes(route.needle)) {
      failures.push(`command route ${route.method} ${route.path} missing`);
    }
    const sites = callSites(logic, route.storeMethod);
    if (!sites.length) {
      failures.push(`command route ${route.method} ${route.path} does not call ${route.storeMethod}()`);
    }
    // Enumerate every call site, not just the canonical branch: a second
    // unscoped call must fail the audit too.
    for (const site of sites) {
      if (!/\bprofile\b/.test(site.args.join(" "))) {
        failures.push(`store.${route.storeMethod}() at offset ${site.at} is not scoped to the device profile`);
      }
    }
  }
  return {
    ok: failures.length === 0,
    failures,
    detail: failures.length ? failures.join("; ") : "all four command routes pass the device profile",
  };
}

/** Body of an `async name(...)` class method, up to the next class method. */
export function methodBody(src, name) {
  const at = src.indexOf(`async ${name}(`);
  if (at < 0) return "";
  const next = src.indexOf("\n  async ", at + 1);
  return src.slice(at, next < 0 ? at + 4000 : next);
}

/** A batch is atomic only if every ownership check runs before the first write
 *  or change-log entry. Both stores must prepare/validate all ops first. */
export function auditBatchAtomicity(src, name = "store") {
  const body = methodBody(src, "upsertRows");
  const failures = [];
  if (!body) return { ok: false, failures: [`${name}: upsertRows() not found`] };
  const checks = [...body.matchAll(/throw new OwnershipError/g)].map((m) => m.index);
  const writeRes = [/\.upsert\(/g, /\.insert\(\s*\{\s*table_name/g, /table\.set\(/g, /changeLog\.push\(/g];
  const writes = writeRes.flatMap((re) => [...body.matchAll(re)].map((m) => m.index));
  const lastCheck = checks.length ? Math.max(...checks) : -1;
  const firstWrite = writes.length ? Math.min(...writes) : Infinity;
  if (!checks.length) failures.push(`${name}: no ownership rejection in upsertRows()`);
  if (lastCheck > firstWrite) {
    failures.push(`${name}: an ownership rejection can follow a write (batch is not atomic)`);
  }
  if (!/for \(const op of ops\)/.test(body)) {
    failures.push(`${name}: no pre-validation pass over all ops before writing`);
  }
  return {
    ok: failures.length === 0,
    failures,
    detail: failures.length ? failures.join("; ") : `${name}: all ops validated before the first write`,
  };
}

/** Store-side scoping: owner rejection, /sync, widget tasks/categories/profile. */
export function auditStoreScoping(pg, mem) {
  const failures = [];
  for (const [name, src] of [["pg", pg], ["memory", mem]]) {
    if (!/OwnershipError/.test(src)) failures.push(`${name}: no ownership rejection`);
    if (!/changesSince\([\s\S]{0,3000}ownerProfile\(profile\)/.test(src)) {
      failures.push(`${name}: /sync does not filter owned rows by profile`);
    }
    if (!/listWidgetTasks\([\s\S]{0,600}ownerProfile\(profile\)/.test(src)) {
      failures.push(`${name}: widget tasks are not scoped to the profile`);
    }
    if (!/replaceWidgetDevice\([^)]*profile/.test(src)) {
      failures.push(`${name}: widget device is not stamped with the profile`);
    }
    const cats = methodBody(src, "listWidgetCategories");
    const get = methodBody(src, "getWidgetProfile");
    const put = methodBody(src, "putWidgetProfile");
    if (!cats || !/ownerProfile\(profile\)/.test(cats)) {
      failures.push(`${name}: widget categories are not filtered by the device profile`);
    }
    if (name === "pg") {
      if (!/\.eq\("shared",\s*1\)/.test(cats)) {
        failures.push(`${name}: widget categories are not filtered to shared = 1`);
      }
      if (!/\.eq\("profile",\s*owner\)/.test(get)) {
        failures.push(`${name}: widget profile read is not scoped to the owner`);
      }
      if (!/profile:\s*owner/.test(put)) {
        failures.push(`${name}: widget profile write is not stamped with the owner`);
      }
    } else {
      if (!/shared === 1/.test(cats)) {
        failures.push(`${name}: widget categories are not filtered to shared = 1`);
      }
      if (!/widgetProfiles\.get\(ownerProfile\(profile\)\)/.test(get)) {
        failures.push(`${name}: widget profile read is not scoped to the owner`);
      }
      if (!/widgetProfiles\.set\(owner/.test(put)) {
        failures.push(`${name}: widget profile write is not stamped with the owner`);
      }
    }
  }
  return {
    ok: failures.length === 0,
    failures,
    detail: failures.length ? failures.join("; ") : "pg and memory stores scope owner, sync and every widget read/write",
  };
}

/** Canonical owner/privacy values must also be enforced by Postgres. */
export function auditDbConstraints(sqlSources) {
  const sql = sqlSources.join("\n");
  const failures = [];
  if (!/check\s*\(\s*profile\s+in\s*\(\s*'me'\s*,\s*'her'\s*\)\s*\)/i.test(sql)) {
    failures.push("no DB CHECK constraint for profile in ('me','her')");
  }
  if (!/check\s*\(\s*shared\s+in\s*\(\s*0\s*,\s*1\s*\)\s*\)/i.test(sql)) {
    failures.push("no DB CHECK constraint for shared in (0,1)");
  }
  if (!/information_schema\.columns[\s\S]{0,400}data_type\s*=\s*'boolean'/i.test(sql)) {
    failures.push("no guarded boolean-to-integer conversion for category.shared");
  }
  return {
    ok: failures.length === 0,
    failures,
    detail: failures.length ? failures.join("; ") : "DB CHECKs for owner/shared + guarded boolean conversion",
  };
}

/** Static check of the hub routes: /shared is a read, notes are the only
 *  cross-profile write, and every write is stamped with the device's profile. */
export function auditRoutes(logic) {
  const routeRe = /request\.method\s*===\s*"([A-Z]+)"\s*&&\s*path\s*===\s*"([^"]+)"/g;
  const routes = [...logic.matchAll(routeRe)].map((m) => ({ method: m[1], path: m[2] }));
  const sharedRoutes = routes.filter((r) => r.path === "/shared" || r.path.startsWith("/shared/"));
  // Notes and hearts are separate records, never edits to the partner's task.
  const badShared = sharedRoutes.filter(
    (r) => !(r.path === "/shared" && r.method === "GET") &&
      !(r.path === "/shared/notes" && r.method === "POST") &&
      !(r.path === "/shared/heart" && r.method === "POST"),
  );

  const sharedBody = sliceRouteBody(logic, logic.indexOf('path === "/shared"'));
  const notesBody = sliceRouteBody(logic, logic.indexOf('path === "/shared/notes"'));

  const failures = [];
  if (!routes.some((r) => r.method === "GET" && r.path === "/shared")) failures.push("GET /shared missing");
  if (!/store\.sharedView\(/.test(sharedBody)) failures.push("GET /shared is not read-only via sharedView()");
  if (/store\.(?:upsertRows|addSharedNote)\(/.test(sharedBody)) failures.push("GET /shared writes data");
  if (routes.some(r => r.path === "/shared/heart")) {
    const body = sliceRouteBody(logic, logic.indexOf('path === "/shared/heart"'));
    if (!body.includes('role !== "user"') || !body.includes("store.setTaskHeart(body.taskId, profile, body.active)") ||
        /store\.(?:upsertRows|addSharedNote)\(/.test(body)) {
      failures.push("hearts must use the device profile and cannot write sync rows or notes");
    }
  }
  if (badShared.length) {
    failures.push(`unexpected mutating /shared route(s): ${badShared.map((r) => `${r.method} ${r.path}`).join(", ")}`);
  }
  if (!routes.some((r) => r.method === "POST" && r.path === "/shared/notes")) failures.push("POST /shared/notes missing");
  if (!/store\.addSharedNote\(/.test(notesBody)) failures.push("notes route does not call addSharedNote()");
  if (/store\.upsertRows\(/.test(notesBody)) failures.push("notes route writes sync rows");
  if (!/author:\s*profile\b/.test(notesBody)) failures.push("note author is not taken from the authenticated device");

  // Enumerate *every* upsert call site (/ops and widget actions alike): the
  // second argument must always be the authenticated device's profile, never
  // an owner read back from a row or a client-supplied value.
  const upserts = upsertCallSites(logic);
  if (!upserts.length) failures.push("no store.upsertRows() call sites found");
  for (const site of upserts) {
    if (site.second !== "profile") {
      failures.push(`upsertRows() at offset ${site.at} does not pass the device profile as the second argument (got "${site.second ?? "nothing"}")`);
    }
  }

  // A row fetched by id must not be written unless its owner was compared to
  // the device profile. Limit the scan to the code before the next write.
  for (const match of logic.matchAll(/store\.getSyncRow\(\s*"(task|goal|category)"/g)) {
    const rest = logic.slice(match.index, match.index + 3000);
    const writeAt = rest.indexOf("store.upsertRows(");
    const beforeWrite = writeAt < 0 ? rest : rest.slice(0, writeAt);
    if (!/!==\s*profile\b/.test(beforeWrite)) {
      failures.push(`getSyncRow("${match[1]}") result is written without an ownership comparison`);
    }
  }
  if (logic.includes("applyWidgetAction(") && !/applyWidgetAction\(\s*store\s*,\s*body\s*,\s*profile\s*\)/.test(logic)) {
    failures.push("widget actions do not receive the device profile");
  }
  if (logic.includes("/widget/token") && !/replaceWidgetDevice\([^;]*,\s*profile\s*\)/.test(logic)) {
    failures.push("widget device creation is not scoped to the device profile");
  }
  // Enumerate the widget routes instead of looking for a literal "/widget?"
  // (the real router sees a pathname without the query string). Routes are
  // matched both by exact paths and by the router's isWidgetView/isWidgetAction
  // variables, so a new variable-based route cannot slip past the audit.
  const widgetRoutes = [
    { method: "GET", path: "/widget" },
    { method: "POST", path: "/widget/action" },
    { method: "POST", path: "/widget/token" },
    { method: "PUT", path: "/widget/profile" },
  ];
  for (const route of widgetRoutes) {
    if (!routes.some((r) => r.method === route.method && r.path === route.path)) {
      failures.push(`widget route ${route.method} ${route.path} missing`);
    }
  }
  const extraWidgetRoutes = routes.filter(
    (r) => r.path.startsWith("/widget/") && !widgetRoutes.some((w) => w.method === r.method && w.path === r.path),
  );
  if (extraWidgetRoutes.length) {
    failures.push(`unexpected widget route(s): ${extraWidgetRoutes.map((r) => `${r.method} ${r.path}`).join(", ")}`);
  }
  // Every call to a profile-scoped widget store method must pass the device
  // profile, regardless of which route (exact or variable) contains it.
  for (const method of [
    "getWidgetProfile", "listWidgetCategories", "listWidgetTasks", "putWidgetProfile", "replaceWidgetDevice",
  ]) {
    for (const site of callSites(logic, method)) {
      if (!/\bprofile\b/.test(site.args.join(" "))) {
        failures.push(`store.${method}() at offset ${site.at} is not scoped to the device profile`);
      }
    }
  }
  if (logic.includes('path === "/sync"') && !/changesSince\([^)]*,\s*profile\s*\)/.test(logic)) {
    failures.push("/sync is not scoped to the device profile");
  }
  if (logic.includes('path === "/shared/notes"')) {
    if (!/body\.text\.trim\(\)/.test(notesBody)) failures.push("note text is not trimmed before storing");
    if (!/codePointLength\(text\)/.test(notesBody)) failures.push("note length is not counted in code points");
  }

  // Command queue: the profile must come from the token on all four routes.
  failures.push(...auditCommandRoutes(logic).failures);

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

  const pgSrc = read("supabase/functions/hub/pg-store.ts", root) ?? "";
  const memSrc = read("supabase/functions/hub/lib/memory-store.ts", root) ?? "";

  check("Both stores reject cross-profile rewrites and scope sync/widget rows", () =>
    auditStoreScoping(pgSrc, memSrc),
  );

  check("Multi-op /ops rejects foreign rows before any write", () => {
    const failures = [];
    for (const [name, src] of [["pg", pgSrc], ["memory", memSrc]]) {
      const result = auditBatchAtomicity(src, name);
      if (!result.ok) failures.push(...result.failures);
    }
    return {
      ok: failures.length === 0,
      detail: failures.length ? failures.join("; ") : "both stores pre-validate the whole batch before writing",
    };
  });

  check("Database constraints reject invalid owner and privacy values", () => {
    const dir = join(root, "supabase/migrations");
    const sqls = existsSync(dir)
      ? readdirSync(dir).filter((f) => f.endsWith(".sql")).map((f) => readFileSync(join(dir, f), "utf8"))
      : [];
    return auditDbConstraints(sqls);
  });

  check("Command queue rows and claims are owner-scoped in the database", () => {
    const sql = read("supabase/migrations/20261202000001_command_profile.sql", root) ?? "";
    const failures = [];
    if (!/alter\s+table\s+public\.command\s+add\s+column\s+if\s+not\s+exists\s+profile\b/i.test(sql)) {
      failures.push("command.profile column");
    }
    if (!/update\s+public\.command\s+set\s+profile\s*=\s*'me'\s+where\s+profile\s+is\s+null/i.test(sql)) {
      failures.push("legacy command backfill to me");
    }
    if (!/command_profile_check[\s\S]{0,80}check\s*\(\s*profile\s+in\s*\(\s*'me'\s*,\s*'her'\s*\)\s*\)/i.test(sql)) {
      failures.push("command_profile_check constraint");
    }
    if (
      !/create\s+or\s+replace\s+function\s+claim_command_profile\b/i.test(sql) ||
      !/where\s+profile\s*=\s*p_profile/i.test(sql)
    ) {
      failures.push("profile-scoped claim_command_profile RPC");
    }
    return {
      ok: failures.length === 0,
      failures,
      detail: failures.length ? failures.join("; ") : "command.profile + backfill + CHECK + owned claim RPC",
    };
  });

  check("Shared views exclude archived tasks and archived private categories", () => {
    const pg = read("supabase/functions/hub/pg-store.ts", root) ?? "";
    const mem = read("supabase/functions/hub/lib/memory-store.ts", root) ?? "";
    const failures = [];
    if ((pg.match(/\.is\("archived_at", null\)/g) ?? []).length < 2) {
      failures.push("pg: shared task queries do not both filter archived_at");
    }
    if (!/\.eq\("shared", 0\)[\s\S]{0,120}\.eq\("archived", 0\)/.test(pg)) {
      failures.push("pg: private-category probe includes archived categories");
    }
    if (!/row\.archivedAt === null \|\| row\.archivedAt === undefined/.test(mem)) {
      failures.push("memory: shared tasks include archived rows");
    }
    if (!/!row\.archived && isPrivate\(row\)/.test(mem)) {
      failures.push("memory: private-category probe includes archived categories");
    }
    return {
      ok: failures.length === 0,
      detail: failures.length ? failures.join("; ") : "archived tasks and categories never reach /shared",
    };
  });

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
