import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

type Handler = (resolve: (v?: unknown) => void, reject: (e?: unknown) => void, args?: Record<string, unknown>) => void;

const SOURCE = readFileSync(new URL("../../public/runners/background.js", import.meta.url), "utf8");
const HOUR = 3_600_000;

interface Env {
  kv: Map<string, string>;
  notices: { id: number; title: string; body: string; scheduleAt?: Date }[];
  requests: { url: string; headers: Record<string, string> }[];
  view: { tasks: Record<string, unknown>[] };
  fail: boolean;
  handlers: Record<string, Handler>;
}

/** Runs the real runner file with stubbed fetch / KV / Notifications. */
function load(): Env {
  const env: Env = { kv: new Map(), notices: [], requests: [], view: { tasks: [] }, fail: false, handlers: {}, };
  const fetchStub = async (url: string, init: { headers: Record<string, string> }) => {
    env.requests.push({ url, headers: init.headers });
    if (env.fail) throw new Error("offline");
    return { ok: true, json: async () => env.view };
  };
  const kv = {
    get: (k: string) => ({ value: env.kv.get(k) ?? "" }),
    set: (k: string, v: string) => void env.kv.set(k, v),
    remove: (k: string) => void env.kv.delete(k),
  };
  const notifications = { schedule: (list: typeof env.notices) => void env.notices.push(...list) };
  new Function("addEventListener", "fetch", "CapacitorKV", "CapacitorNotifications", SOURCE)(
    (name: string, fn: Handler) => (env.handlers[name] = fn),
    fetchStub,
    kv,
    notifications,
  );
  return env;
}

function run(env: Env, event: string, args?: Record<string, unknown>): Promise<unknown> {
  return new Promise((resolve, reject) => env.handlers[event](resolve, reject, args));
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const task = (id: string, done: boolean) => ({ id, title: id, date: today(), order: id.charCodeAt(0), done });

let env: Env;
beforeEach(async () => {
  env = load();
  await run(env, "configure", { hub: "http://hub.test/", token: "t".repeat(8), self: "her", settings: { partner: true } });
});

describe("background runner parity with partner.ts", () => {
  it("sends no request without a token", async () => {
    const bare = load();
    await run(bare, "check");
    expect(bare.requests).toEqual([]);
    await run(bare, "configure", { hub: "http://hub.test", token: "", self: "her", settings: {} });
    await run(bare, "check");
    expect(bare.requests).toEqual([]);
  });

  it("asks the hub for the other profile with a bearer token", async () => {
    await run(env, "check");
    expect(env.requests[0].url).toBe("http://hub.test/shared?profile=me");
    expect(env.requests[0].headers.Authorization).toBe("Bearer tttttttt");
  });

  it("first view is a baseline; the first completion then notifies immediately", async () => {
    env.view = { tasks: [task("a", false), task("b", false)] };
    await run(env, "check");
    expect(env.notices).toEqual([]);
    env.view = { tasks: [task("a", true), task("b", false)] };
    await run(env, "check");
    expect(env.notices).toHaveLength(1);
    expect(env.notices[0]).toMatchObject({ id: 2001, title: "SJ did a task", body: "SJ did: a" });
    expect(env.notices[0].scheduleAt).toBeUndefined();
  });

  it("defers a second completion within 2h to lastShown + 2h, batched", async () => {
    env.view = { tasks: [task("a", false), task("b", false), task("c", false), task("d", false)] };
    await run(env, "check");
    env.view = { tasks: [task("a", true), task("b", false), task("c", false), task("d", false)] };
    await run(env, "check");
    env.view = { tasks: [task("a", true), task("b", true), task("c", true), task("d", true)] };
    await run(env, "check");
    const last = env.notices[env.notices.length - 1];
    expect(last.id).toBe(2001);
    expect(last.body).toBe("SJ did: b, c and 1 more");
    const shown = Date.parse(JSON.parse(env.kv.get("queue")!).lastShownAt);
    expect(last.scheduleAt!.getTime()).toBe(shown + 2 * HOUR);
  });

  it("never announces the same task twice across runs, even after undo and redo", async () => {
    env.view = { tasks: [task("a", false)] };
    await run(env, "check");
    env.view = { tasks: [task("a", true)] };
    await run(env, "check");
    env.view = { tasks: [task("a", false)] };
    await run(env, "check");
    env.view = { tasks: [task("a", true)] };
    await run(env, "check");
    expect(env.notices).toHaveLength(1);
  });

  it("is silent with partner notices off, and survives an offline hub", async () => {
    await run(env, "configure", { hub: "http://hub.test", token: "tttttttt", self: "her", settings: { partner: false } });
    await run(env, "check");
    expect(env.requests).toEqual([]);
    await run(env, "configure", { hub: "http://hub.test", token: "tttttttt", self: "her", settings: { partner: true } });
    env.fail = true;
    await expect(run(env, "check")).resolves.toBeUndefined();
  });

  it("exports its queue and snapshot to the app, and imports the app's", async () => {
    env.view = { tasks: [task("a", false)] };
    await run(env, "check");
    const out = (await run(env, "export")) as { queue: unknown; snapshot: { tasks: unknown[] } };
    expect(out.snapshot.tasks).toHaveLength(1);
    await run(env, "import", { queue: { items: [], lastShownAt: null, notified: ["a"] } });
    env.view = { tasks: [task("a", true)] };
    await run(env, "check");
    expect(env.notices).toEqual([]); // the app already announced "a"
  });
});
