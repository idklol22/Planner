import { Capacitor } from "@capacitor/core";
import { afterEach, expect, it, vi } from "vitest";
import { isAndroid } from "./planner-native";

afterEach(() => vi.restoreAllMocks());

it("detects the Android shell only", () => {
  vi.spyOn(Capacitor, "getPlatform").mockReturnValue("android");
  expect(isAndroid()).toBe(true);
  vi.spyOn(Capacitor, "getPlatform").mockReturnValue("ios");
  expect(isAndroid()).toBe(false);
});
