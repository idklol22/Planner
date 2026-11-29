import { afterEach, describe, expect, it, vi } from "vitest";
import { HubClient } from "./hub";

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(async (_url: string, _init?: RequestInit) => ({
    ok: status < 400,
    status,
    text: async () => JSON.stringify(body),
  }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("shared hub methods", () => {
  it("reads the other profile from GET /shared?profile=…", async () => {
    const snapshot = { tasks: [], goals: [], categories: [], notes: [] };
    const fetch = mockFetch(200, snapshot);
    const client = new HubClient("https://hub.example/", "device-token");
    expect(await client.sharedView("her")).toEqual(snapshot);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://hub.example/shared?profile=her");
    expect((init?.headers as Headers).get("Authorization")).toBe("Bearer device-token");
  });

  it("posts a note with only target and text", async () => {
    const fetch = mockFetch(200, { id: "note-1" });
    const client = new HubClient("https://hub.example", "device-token");
    expect(await client.addSharedNote("her", " Remember the books ")).toEqual({ id: "note-1" });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://hub.example/shared/notes");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ target: "her", text: " Remember the books " });
  });

  it("does not trim the note text on the client", async () => {
    const fetch = mockFetch(200, {});
    await new HubClient("https://hub.example", "t").addSharedNote("me", "line\nbreak");
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body)).text).toBe("line\nbreak");
  });
});
