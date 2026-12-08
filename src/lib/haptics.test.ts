import { afterEach, describe, expect, it, vi } from "vitest";
import { success, tap } from "./haptics";

const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");

function setNavigator(value: unknown) {
  Object.defineProperty(globalThis, "navigator", { value, configurable: true, writable: true });
}

afterEach(() => {
  if (original) Object.defineProperty(globalThis, "navigator", original);
  else delete (globalThis as { navigator?: unknown }).navigator;
});

describe("haptics", () => {
  it("tap vibrates briefly when the platform supports it", () => {
    const vibrate = vi.fn();
    setNavigator({ vibrate });
    tap();
    expect(vibrate).toHaveBeenCalledWith(6);
  });

  it("success vibrates with a short pattern", () => {
    const vibrate = vi.fn();
    setNavigator({ vibrate });
    success();
    expect(vibrate).toHaveBeenCalledWith([8, 40, 12]);
  });

  it("is a no-op where vibrate does not exist (iOS WKWebView)", () => {
    setNavigator({});
    expect(() => tap()).not.toThrow();
    expect(() => success()).not.toThrow();
  });

  it("is a no-op without a navigator at all", () => {
    setNavigator(undefined);
    expect(() => tap()).not.toThrow();
  });

  it("swallows a vibrate that throws", () => {
    setNavigator({
      vibrate: () => {
        throw new Error("blocked");
      },
    });
    expect(() => success()).not.toThrow();
  });
});
