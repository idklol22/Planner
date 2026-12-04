import { describe, expect, it } from "vitest";
import { call, newContext } from "./helpers";

describe("packaged app access", () => {
  it("allows the Android and iOS WebView origins without extra configuration", async () => {
    for (const origin of ["https://localhost", "capacitor://localhost"]) {
      const response = await call(newContext(), "/sync", { method: "OPTIONS", headers: { Origin: origin } });
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
      expect(response.headers.get("Access-Control-Allow-Headers")).toContain("Authorization");
    }
  });

  it("requires a token for /me", async () => {
    expect((await call(newContext(), "/me")).status).toBe(401);
  });
});
