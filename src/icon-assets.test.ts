import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const at = (...parts: string[]) => path.resolve(root, ...parts);

const RES = at("android", "app", "src", "main", "res");
const LEGACY_SIZES = [48, 72, 96, 144, 192];
const ADAPTIVE_SIZES = [108, 162, 216, 324, 432];
const DENSITIES = ["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"];

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function pngHeader(file: string) {
  const bytes = readFileSync(file);
  expect(bytes.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    colorType: bytes[25],
  };
}

async function pixel(file: string, x: number, y: number) {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const offset = (y * info.width + x) * 4;
  return {
    r: data[offset],
    g: data[offset + 1],
    b: data[offset + 2],
    a: data[offset + 3],
  };
}

// Artwork coordinates (icon.svg space) -> pixel in a rendered icon.
const scaled = (value: number, size: number) => Math.round((value * size) / 1024);

describe("Android legacy and round launcher icons", () => {
  it("renders the five legacy sizes with a dark opaque corner", async () => {
    for (const [index, density] of DENSITIES.entries()) {
      const size = LEGACY_SIZES[index];
      const file = at(RES, `mipmap-${density}`, "ic_launcher.png");
      expect(pngHeader(file), file).toMatchObject({ width: size, height: size });

      const corner = await pixel(file, 0, 0);
      expect(corner.r, `${file} corner r`).toBeGreaterThanOrEqual(7);
      expect(corner.r, `${file} corner r`).toBeLessThanOrEqual(13);
      expect(corner.g, `${file} corner g`).toBeGreaterThanOrEqual(7);
      expect(corner.g, `${file} corner g`).toBeLessThanOrEqual(13);
      expect(corner.b, `${file} corner b`).toBeGreaterThanOrEqual(6);
      expect(corner.b, `${file} corner b`).toBeLessThanOrEqual(12);
      expect(corner.a, `${file} corner alpha`).toBe(255);

      const green = await pixel(file, scaled(280, size), scaled(270, size));
      expect(green.g, `${file} check circle green`).toBeGreaterThan(200);
      expect(green.r, `${file} check circle red`).toBeLessThan(160);
    }
  });

  it("renders the five round sizes", () => {
    for (const [index, density] of DENSITIES.entries()) {
      const size = LEGACY_SIZES[index];
      const file = at(RES, `mipmap-${density}`, "ic_launcher_round.png");
      expect(pngHeader(file), file).toMatchObject({ width: size, height: size });
    }
  });
});

describe("Android adaptive layers", () => {
  it("renders foreground and monochrome at the five adaptive sizes", () => {
    for (const [index, density] of DENSITIES.entries()) {
      const size = ADAPTIVE_SIZES[index];
      for (const name of ["ic_launcher_foreground.png", "ic_launcher_monochrome.png"]) {
        const file = at(RES, `mipmap-${density}`, name);
        expect(pngHeader(file), file).toMatchObject({ width: size, height: size });
      }
    }
  });

  it("keeps the foreground corner transparent and the glyph opaque", async () => {
    for (const [index, density] of DENSITIES.entries()) {
      const size = ADAPTIVE_SIZES[index];
      const file = at(RES, `mipmap-${density}`, "ic_launcher_foreground.png");

      const corner = await pixel(file, 0, 0);
      expect(corner.a, `${file} corner alpha`).toBe(0);

      // The green check circle sits at (330.56, 308.72) after the x0.84 scale.
      const circle = await pixel(
        file,
        Math.round((317.12 * size) / 1024),
        Math.round((308.72 * size) / 1024),
      );
      expect(circle.a, `${file} check circle alpha`).toBe(255);
      expect(circle.g, `${file} check circle green`).toBeGreaterThan(200);
    }
  });
});

describe("iOS AppIcon", () => {
  it("is a 1024 RGB image without alpha and a dark corner", async () => {
    const file = at(
      "ios",
      "App",
      "App",
      "Assets.xcassets",
      "AppIcon.appiconset",
      "AppIcon-512@2x.png",
    );
    expect(pngHeader(file)).toMatchObject({
      width: 1024,
      height: 1024,
      colorType: 2,
    });

    const corner = await pixel(file, 0, 0);
    expect(corner.r).toBeGreaterThanOrEqual(7);
    expect(corner.r).toBeLessThanOrEqual(13);
    expect(corner.g).toBeGreaterThanOrEqual(7);
    expect(corner.g).toBeLessThanOrEqual(13);
    expect(corner.b).toBeGreaterThanOrEqual(6);
    expect(corner.b).toBeLessThanOrEqual(12);

    const green = await pixel(file, 280, 270);
    expect(green.g).toBeGreaterThan(200);
    expect(green.r).toBeLessThan(160);
  });
});

describe("icon sources", () => {
  const icon = readFileSync(at("resources", "icon.svg"), "utf8");
  const foreground = readFileSync(at("resources", "icon-foreground.svg"), "utf8");

  it("keeps the 1024 viewBox and all four artwork colours", () => {
    expect(icon).toContain('viewBox="0 0 1024 1024"');
    for (const colour of ["#0A0A09", "#6DF0A0", "#E9E6DD", "#807D72"]) {
      expect(icon, colour).toContain(colour);
    }
  });

  it("has four rects and two grey ring circles", () => {
    expect(icon.match(/<rect\b/g)).toHaveLength(4);
    expect(
      icon.match(/<circle\b[^>]*stroke="#807D72"/g),
      "grey ring circles",
    ).toHaveLength(2);
  });

  it("ships a transparent foreground at x0.84 with the same artwork", () => {
    expect(existsSync(at("resources", "icon-foreground.svg"))).toBe(true);
    expect(foreground).not.toMatch(/<rect[^>]*width="1024"[^>]*height="1024"/);
    expect(foreground).toContain("scale(0.84)");
    for (const colour of ["#6DF0A0", "#E9E6DD", "#807D72", "#0A0A09"]) {
      expect(foreground, colour).toContain(colour);
    }
    expect(foreground.match(/<rect\b/g)).toHaveLength(3);
    expect(
      foreground.match(/<circle\b[^>]*stroke="#807D72"/g),
      "grey ring circles",
    ).toHaveLength(2);
  });
});

describe("Android adaptive icon wiring", () => {
  it("uses the dark background colour", () => {
    const xml = readFileSync(
      at(RES, "values", "ic_launcher_background.xml"),
      "utf8",
    );
    expect(xml).toContain("#0A0A09");
  });

  it("declares the monochrome layer in both adaptive icons", () => {
    for (const name of ["ic_launcher.xml", "ic_launcher_round.xml"]) {
      const xml = readFileSync(at(RES, "mipmap-anydpi-v26", name), "utf8");
      expect(xml, name).toContain(
        '<monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>',
      );
    }
  });

  it("removed the default Capacitor leftovers", () => {
    expect(existsSync(at(RES, "drawable", "ic_launcher_background.xml"))).toBe(
      false,
    );
    expect(
      existsSync(at(RES, "drawable-v24", "ic_launcher_foreground.xml")),
    ).toBe(false);
  });
});

describe("splash art", () => {
  it("replaces every Android and iOS splash with a dark canvas", async () => {
    const androidFiles = readdirSync(RES, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith("drawable"))
      .map((entry) => at(RES, entry.name, "splash.png"))
      .filter((file) => existsSync(file));

    const iosSplashDir = at(
      "ios",
      "App",
      "App",
      "Assets.xcassets",
      "Splash.imageset",
    );
    const iosFiles = ["splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"].map(
      (name) => path.join(iosSplashDir, name),
    );

    expect(androidFiles).toHaveLength(11);
    expect(iosFiles).toHaveLength(3);

    for (const file of [...androidFiles, ...iosFiles]) {
      const corner = await pixel(file, 0, 0);
      expect(corner.r, `${file} corner r`).toBeLessThan(20);
      expect(corner.g, `${file} corner g`).toBeLessThan(20);
      expect(corner.b, `${file} corner b`).toBeLessThan(20);
    }
  });
});
