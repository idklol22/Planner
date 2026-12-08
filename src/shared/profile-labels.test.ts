import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PROFILE_LABELS, SHARED_PROFILES, profileLabel } from "./model";

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

describe("profile labels", () => {
  it("maps the internal ids to fixed initials", () => {
    expect(SHARED_PROFILES).toEqual(["me", "her"]);
    expect(PROFILE_LABELS).toEqual({ me: "SJ", her: "SA" });
    expect(profileLabel("me")).toBe("SJ");
    expect(profileLabel("her")).toBe("SA");
  });

  it("renders no raw profile id or self/other wording in component text", () => {
    const offenders: string[] = [];
    for (const file of sources(join(process.cwd(), "src"))) {
      const lines = readFileSync(file, "utf8").split(/\r?\n/);
      lines.forEach((line, i) => {
        const code = line.trim();
        if (/^(\/\/|\/\*|\*)/.test(code)) return;
        const hits =
          // JSX text or template output of the raw id, e.g. {profile} / ${self}
          /(^|>|[A-Za-z:]\s)\{(profile|self|other)\}(\s*$|<)/.test(code) ||
          /\$\{(profile|self|other)\}/.test(code) ||
          // quoted UI words
          /["'`>](self|other|their day|their planner|the other person|my view|their view)["'`<]/i.test(code) ||
          />\s*(her|me)\s*</.test(code);
        if (hits) offenders.push(`${file}:${i + 1}: ${code}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
