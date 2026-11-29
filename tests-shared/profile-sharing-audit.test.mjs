// Pure unit tests for the audit's extraction/route helpers. Run with:
//   node --test tests-shared/
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  REQUIRED_SNAPSHOT_KEYS,
  ROOT,
  auditBatchAtomicity,
  auditCommandRoutes,
  auditDbConstraints,
  auditRoutes,
  auditStoreScoping,
  jsonKeysFromKotlin,
  jsonKeysFromSwift,
  methodBody,
  runAudit,
  sliceRouteBody,
  upsertCallSites,
} from "./profile-sharing-audit.mjs";

const KOTLIN = `
  val json = JSONObject(raw)
  val theme = json.optJSONObject("theme")
  val categories = json.optJSONArray("categories")
  val heading = text(json, "heading", "Their day")
  val done = count(row, "done", count(row, "completed", 0))
  val name = text(row, "name")
  val noteCount = json.optInt("noteCount", 0)
`;

const SWIFT = `
struct SharedSnapshot: Codable {
  enum CodingKeys: String, CodingKey { case date, heading, profile, categories, notes, theme }
  enum Unrelated { case bogus, spurious }
  func decode(_ box: KeyedDecodingContainer<CodingKeys>) {
    let name = try? box.decode(String.self, forKey: .name)
    let done = try? box.decode(Int.self, forKey: .done)
    let total = try? box.decode(Int.self, forKey: .total)
  }
  func other() { switch kind { case .whatever: break } }
}
`;

const LOGIC = `
  const profile = isProfile(device.profile) ? device.profile : "me";
  const isWidgetView = request.method === "GET" && path === "/widget";
  const isWidgetAction = request.method === "POST" && path === "/widget/action";
  await store.upsertRows([{ table: "task", row: { ...task, target: "row field" } }], profile);
  if (request.method === "POST" && path === "/ops") {
    const { applied, cursor } = await store.upsertRows(ops, profile);
  } else if (request.method === "GET" && path === "/shared") {
    if (probe) { log() } else if (other) { trace() }
    response = json(await store.sharedView(target));
  } else if (request.method === "POST" && path === "/shared/notes") {
    const text = body.text.trim();
    if (codePointLength(text) > 20000) throw new HttpError("too long", 400);
    const note = { author: profile, target: requested, text };
    await store.addSharedNote(note);
  } else if (request.method === "GET" && path === "/sync") {
    response = json(await store.changesSince(since, PAGE_SIZE, profile));
  } else if (request.method === "POST" && path === "/commands") {
    await store.enqueueCommand(profile, command);
  } else if (request.method === "GET" && /^\\/commands\\/[^/]+$/.test(path)) {
    await store.getCommand(id, profile);
  } else if (request.method === "POST" && path === "/commands/claim") {
    await store.claimCommand(profile, device, LEASE_SEC);
  } else if (request.method === "POST" && /^\\/commands\\/[^/]+\\/complete$/.test(path)) {
    await store.completeCommand(id, profile, status, result);
  } else if (isWidgetView) {
    const tasks = await store.listWidgetTasks(date, profile);
    const widgetProfile = await store.getWidgetProfile(profile);
    const categories = await store.listWidgetCategories(profile);
  } else if (isWidgetAction) {
    const found = await store.getSyncRow("task", action.taskId);
    const owner = found.profile ?? "me";
    if (owner !== profile) throw new HttpError("task not found", 404);
    response = await applyWidgetAction(store, body, profile);
  } else if (request.method === "POST" && path === "/widget/token") {
    await store.replaceWidgetDevice(hash, profile);
  } else if (request.method === "PUT" && path === "/widget/profile") {
    await store.putWidgetProfile(profile, validated.data);
  }
`;

test("Kotlin helper reads direct accessors and nested text/count helpers", () => {
  const keys = jsonKeysFromKotlin([KOTLIN]);
  for (const key of ["theme", "categories", "heading", "done", "completed", "name", "noteCount"]) {
    assert.ok(keys.has(key), `expected ${key}`);
  }
  assert.ok(!keys.has("getString"), "the accessor name itself is not a JSON key");
});

test("Swift helper reads CodingKeys and forKey, ignoring unrelated case lines", () => {
  const keys = jsonKeysFromSwift(SWIFT);
  for (const key of [...REQUIRED_SNAPSHOT_KEYS, "name"]) assert.ok(keys.has(key), `expected ${key}`);
  for (const key of ["bogus", "spurious", "whatever"]) {
    assert.ok(!keys.has(key), `${key} is not a snapshot key`);
  }
});

test("Swift helper still works with synthesised keys and no CodingKeys enum", () => {
  const keys = jsonKeysFromSwift(`let x = try box.decode(String.self, forKey: .heading)`);
  assert.deepEqual([...keys], ["heading"]);
});

test("missing sources produce no keys, not a crash", () => {
  assert.equal(jsonKeysFromKotlin([]).size, 0);
  assert.equal(jsonKeysFromSwift(null).size, 0);
});

test("route body ends at the next route, not a nested else-if", () => {
  const body = sliceRouteBody(LOGIC, LOGIC.indexOf('path === "/shared"'));
  assert.ok(body.includes("store.sharedView"));
  assert.ok(!body.includes("addSharedNote"));
});

test("route audit accepts the canonical ownership rules", () => {
  const result = auditRoutes(LOGIC);
  assert.equal(result.ok, true, result.detail);
});

test("upsertCallSites splits nested arguments and reports the second one", () => {
  const sites = upsertCallSites(
    `store.upsertRows([{ row: { profile: "her", note: "a,b" } }], isProfile(owner) ? owner : "me");`,
  );
  assert.equal(sites.length, 1);
  assert.equal(sites[0].second, 'isProfile(owner) ? owner : "me"');
  assert.equal(upsertCallSites(LOGIC).length, 2);
});

test("route audit rejects every upsert call that does not pass the device profile", () => {
  const result = auditRoutes(LOGIC.replace("upsertRows(ops, profile)", "upsertRows(ops, requested)"));
  assert.equal(result.ok, false);
  assert.match(result.detail, /does not pass the device profile/);
  const rowOwner = auditRoutes(LOGIC.replace("], profile);", "], owner);"));
  assert.equal(rowOwner.ok, false);
  assert.match(rowOwner.detail, /does not pass the device profile/);
});

test("route audit rejects an unexpected mutating /shared route", () => {
  const result = auditRoutes(LOGIC.replace('request.method === "POST" && path === "/shared/notes"', 'request.method === "DELETE" && path === "/shared/notes"'));
  assert.equal(result.ok, false);
  assert.match(result.detail, /unexpected mutating/);
});

test("route audit rejects a write inside GET /shared", () => {
  const result = auditRoutes(LOGIC.replace("store.sharedView(target)", "store.upsertRows(ops, profile)"));
  assert.equal(result.ok, false);
  assert.match(result.detail, /GET \/shared writes data/);
});

test("route audit rejects a getSyncRow result written without an ownership comparison", () => {
  const result = auditRoutes(
    LOGIC.replace('if (owner !== profile) throw new HttpError("task not found", 404);', ""),
  );
  assert.equal(result.ok, false);
  assert.match(result.detail, /without an ownership comparison/);
});

test("route audit rejects widget and sync routes that drop the device profile", () => {
  const cases = [
    ["applyWidgetAction(store, body, profile)", "applyWidgetAction(store, body)", /widget actions do not receive/],
    ["replaceWidgetDevice(hash, profile)", "replaceWidgetDevice(hash)", /widget device creation is not scoped/],
    ["listWidgetTasks(date, profile)", "listWidgetTasks(date)", /listWidgetTasks\(\) at offset .* is not scoped/],
    ["changesSince(since, PAGE_SIZE, profile)", "changesSince(since, PAGE_SIZE)", /\/sync is not scoped/],
  ];
  for (const [from, to, expected] of cases) {
    const result = auditRoutes(LOGIC.replace(from, to));
    assert.equal(result.ok, false, from);
    assert.match(result.detail, expected);
  }
});

test("route audit rejects note text that is stored untrimmed or counted as UTF-16 units", () => {
  const untrimmed = auditRoutes(LOGIC.replace("const text = body.text.trim();", "const text = body.text;"));
  assert.equal(untrimmed.ok, false);
  assert.match(untrimmed.detail, /not trimmed/);
  const utf16 = auditRoutes(LOGIC.replace("codePointLength(text)", "text.length"));
  assert.equal(utf16.ok, false);
  assert.match(utf16.detail, /code points/);
});

test("command route audit accepts all four scoped routes", () => {
  const result = auditCommandRoutes(LOGIC);
  assert.equal(result.ok, true, result.detail);
  assert.equal(auditRoutes(LOGIC).ok, true);
});

test("command route audit rejects a call site that drops the device profile", () => {
  const cases = [
    ["enqueueCommand(profile, command)", "enqueueCommand(command)", /enqueueCommand\(\) at offset .* is not scoped/],
    ["getCommand(id, profile)", "getCommand(id)", /getCommand\(\) at offset .* is not scoped/],
    ["claimCommand(profile, device, LEASE_SEC)", "claimCommand(device, LEASE_SEC)", /claimCommand\(\) at offset .* is not scoped/],
    ["completeCommand(id, profile, status, result)", "completeCommand(id, status, result)", /completeCommand\(\) at offset .* is not scoped/],
  ];
  for (const [from, to, expected] of cases) {
    const result = auditCommandRoutes(LOGIC.replace(from, to));
    assert.equal(result.ok, false, from);
    assert.match(result.detail, expected);
    assert.equal(auditRoutes(LOGIC.replace(from, to)).ok, false, from);
  }
});

test("command route audit rejects a missing or unscoped command route", () => {
  const missing = auditCommandRoutes(LOGIC.replace('path === "/commands/claim"', 'path === "/commands/take"'));
  assert.equal(missing.ok, false);
  assert.match(missing.detail, /command route POST \/commands\/claim missing/);
  const noCall = auditCommandRoutes(LOGIC.replace("store.claimCommand(profile, device, LEASE_SEC)", "claimCommand(profile, device, LEASE_SEC)"));
  assert.equal(noCall.ok, false);
  assert.match(noCall.detail, /does not call claimCommand\(\)/);
});

test("route audit rejects widget routes that drop profile scoping", () => {
  const cases = [
    ["getWidgetProfile(profile)", "getWidgetProfile()", /getWidgetProfile\(\) at offset .* is not scoped/],
    ["listWidgetCategories(profile)", "listWidgetCategories()", /listWidgetCategories\(\) at offset .* is not scoped/],
    ["putWidgetProfile(profile, validated.data)", "putWidgetProfile(validated.data)", /putWidgetProfile\(\) at offset .* is not scoped/],
    ["replaceWidgetDevice(hash, profile)", "replaceWidgetDevice(hash)", /replaceWidgetDevice\(\) at offset .* is not scoped/],
  ];
  for (const [from, to, expected] of cases) {
    const result = auditRoutes(LOGIC.replace(from, to));
    assert.equal(result.ok, false, from);
    assert.match(result.detail, expected);
  }
  const missingRoute = auditRoutes(LOGIC.replace('path === "/widget/profile"', 'path === "/widget/settings"'));
  assert.equal(missingRoute.ok, false);
  assert.match(missingRoute.detail, /widget route PUT \/widget\/profile missing/);
});

const ATOMIC_STORE = `
export class Store {
  async upsertRows(ops, profile = "me") {
    for (const op of ops) {
      const existing = this.rows.get(op.table)?.get(op.row.id);
      if (isOwnedTable(op.table) && existing && ownerProfile(existing.profile) !== owner) {
        throw new OwnershipError("foreign row");
      }
      prepared.push(op);
    }
    for (const op of prepared) {
      table.set(op.row.id, op.row);
      this.changeLog.push(op.row);
    }
  }
  async other() {}
}
`;

test("batch atomicity accepts validate-then-write and rejects write-then-check", () => {
  const ok = auditBatchAtomicity(ATOMIC_STORE, "memory");
  assert.equal(ok.ok, true, ok.detail);
  const broken = ATOMIC_STORE.replace(
    "      table.set(op.row.id, op.row);",
    `      table.set(op.row.id, op.row);\n      throw new OwnershipError("too late");`,
  );
  const result = auditBatchAtomicity(broken, "memory");
  assert.equal(result.ok, false);
  assert.match(result.detail, /batch is not atomic/);
  assert.equal(auditBatchAtomicity("class X {}", "empty").ok, false);
});

test("store audit rejects unscoped widget profile and categories", () => {
  const pg = `
  async listWidgetCategories(profile = "me") {
    return this.db.from("category").select("*").eq("shared", 1);
  }
  async getWidgetProfile(profile = "me") {
    return this.db.from("widget_profile").select("*").eq("id", "default").maybeSingle();
  }
  async putWidgetProfile(profile, data) {
    return this.db.from("widget_profile").upsert({ id: "default", data_json: data });
  }
  async listWidgetTasks(date, profile = "me") {
    return this.db.from("task").eq("profile", ownerProfile(profile));
  }
  `;
  const mem = `
  async listWidgetCategories(profile = "me") {
    return rows.filter((row) => row.shared === 1);
  }
  async getWidgetProfile(profile = "me") {
    return this.widgetProfile;
  }
  async putWidgetProfile(profile, data) {
    this.widgetProfile = { data };
  }
  async listWidgetTasks(date, profile = "me") {
    return rows.filter((row) => ownerProfile(row.profile) === ownerProfile(profile));
  }
  `;
  const result = auditStoreScoping(pg, mem);
  assert.equal(result.ok, false);
  for (const expected of [
    /pg: widget categories are not filtered by the device profile/,
    /pg: widget profile read is not scoped to the owner/,
    /pg: widget profile write is not stamped with the owner/,
    /memory: widget categories are not filtered by the device profile/,
    /memory: widget profile read is not scoped to the owner/,
    /memory: widget profile write is not stamped with the owner/,
  ]) {
    assert.match(result.detail, expected);
  }
});

test("DB constraint audit requires both canonical checks and the guarded conversion", () => {
  const sql = `
    select 1 from information_schema.columns
    where data_type = 'boolean';
    check (profile in ('me', 'her')),
    check (shared in (0,1))
  `;
  assert.equal(auditDbConstraints([sql]).ok, true);
  assert.match(auditDbConstraints([sql.replace("'her'", "'other'")]).detail, /no DB CHECK constraint for profile/);
  assert.match(auditDbConstraints([sql.replace("shared in (0,1)", "shared in (0,2)")]).detail, /no DB CHECK constraint for shared/);
  assert.match(auditDbConstraints([sql.replace("data_type = 'boolean'", "data_type = 'text'")]).detail, /boolean-to-integer conversion/);
});

test("methodBody extracts a single class method", () => {
  const body = methodBody(ATOMIC_STORE, "upsertRows");
  assert.ok(body.includes("for (const op of ops)"));
  assert.ok(!body.includes("async other()"));
  assert.equal(methodBody(ATOMIC_STORE, "missing"), "");
});

test("snapshot contract requires the top-level profile discriminator", () => {
  assert.ok(REQUIRED_SNAPSHOT_KEYS.includes("profile"));
});

test("full audit passes against this repository", () => {
  const results = runAudit(ROOT);
  assert.ok(results.length >= 10);
  for (const r of results) assert.equal(r.ok, true, `${r.name}: ${r.detail}`);
});
