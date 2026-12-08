// Localhost-only hub for the notification e2e: the REAL router (logic.ts) on the
// in-memory store. Never talks to the production hub. Tokens are fixed test values.
import http from "node:http";
import { handle } from "../supabase/functions/hub/lib/logic.ts";
import { MemoryFileStore, MemoryStore } from "../supabase/functions/hub/lib/memory-store.ts";

const HUB_PORT = Number(process.env.E2E_HUB_PORT ?? 5412);
const APP_PORT = Number(process.env.E2E_APP_PORT ?? 5411);

const store = new MemoryStore();
const files = new MemoryFileStore();
await store.seedDevice("a".repeat(64), { name: "SJ phone", profile: "me" });
await store.seedDevice("b".repeat(64), { name: "SA phone", profile: "her" });
const env = {
  CAL_SECRET: "local",
  ALLOWED_ORIGINS: `http://localhost:${APP_PORT},http://127.0.0.1:${APP_PORT}`,
} as never;

http
  .createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
    const request = new Request(`http://localhost:${HUB_PORT}${req.url}`, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
    });
    const r = await handle(request, store, files, env);
    res.writeHead(r.status, Object.fromEntries(r.headers.entries()));
    res.end(Buffer.from(await r.arrayBuffer()));
  })
  .listen(HUB_PORT, "127.0.0.1", () => console.log(`local hub on ${HUB_PORT}`));
