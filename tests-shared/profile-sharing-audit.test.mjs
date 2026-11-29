// Pure unit tests for the audit's extraction/route helpers. Run with:
//   node --test tests-shared/
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  REQUIRED_SNAPSHOT_KEYS,
  ROOT,
  auditRoutes,
  jsonKeysFromKotlin,
  jsonKeysFromSwift,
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
  enum CodingKeys: String, CodingKey { case date, heading, categories, notes, theme }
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
  } else if (request.method === "GET" && path === "/widget?date=today") {
    const tasks = await store.listWidgetTasks(date, profile);
  } else if (request.method === "POST" && path === "/widget/token") {
    await store.replaceWidgetDevice(hash, profile);
  } else if (request.method === "POST" && path === "/widget/action") {
    const found = await store.getSyncRow("task", action.taskId);
    const owner = found.profile ?? "me";
    if (owner !== profile) throw new HttpError("task not found", 404);
    response = await applyWidgetAction(store, body, profile);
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
    ["listWidgetTasks(date, profile)", "listWidgetTasks(date)", /widget task list is not scoped/],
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

test("full audit passes against this repository", () => {
  const results = runAudit(ROOT);
  assert.ok(results.length >= 6);
  for (const r of results) assert.equal(r.ok, true, `${r.name}: ${r.detail}`);
});
