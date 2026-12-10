import { access, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const resourcesDir = path.join(root, "resources");
const iconSvg = path.join(resourcesDir, "icon.svg");
const foregroundSvg = path.join(resourcesDir, "icon-foreground.svg");

const androidRes = path.join(root, "android", "app", "src", "main", "res");
const iosAppIcon = path.join(
  root,
  "ios",
  "App",
  "App",
  "Assets.xcassets",
  "AppIcon.appiconset",
  "AppIcon-512@2x.png",
);
const iosSplashDir = path.join(
  root,
  "ios",
  "App",
  "App",
  "Assets.xcassets",
  "Splash.imageset",
);

const DENSITIES = [
  { name: "mdpi", legacy: 48, adaptive: 108 },
  { name: "hdpi", legacy: 72, adaptive: 162 },
  { name: "xhdpi", legacy: 96, adaptive: 216 },
  { name: "xxhdpi", legacy: 144, adaptive: 324 },
  { name: "xxxhdpi", legacy: 192, adaptive: 432 },
];

const BACKGROUND = "#0A0A09";

// Same artwork, scaled x0.84 about (512, 512), white with the check knocked out
// so Android 13 can tint it as a clean monochrome silhouette.
const monochromeSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <mask id="check-cutout">
      <rect width="1024" height="1024" fill="#FFFFFF"/>
      <path d="M256 306 L285 336 L340 272" fill="none" stroke="#000000" stroke-width="22"
            stroke-linecap="round" stroke-linejoin="round"/>
    </mask>
  </defs>
  <g transform="translate(81.92 81.92) scale(0.84)" mask="url(#check-cutout)">
    <circle cx="296" cy="304" r="82" fill="#FFFFFF"/>
    <path d="M256 306 L285 336 L340 272" fill="none" stroke="#FFFFFF" stroke-width="22"
          stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="428" y="276" width="394" height="56" rx="28" fill="#FFFFFF"/>
    <circle cx="296" cy="512" r="72" fill="none" stroke="#FFFFFF" stroke-width="20"/>
    <rect x="428" y="484" width="351" height="56" rx="28" fill="#FFFFFF"/>
    <circle cx="296" cy="720" r="72" fill="none" stroke="#FFFFFF" stroke-width="20"/>
    <rect x="428" y="692" width="250" height="56" rx="28" fill="#FFFFFF"/>
  </g>
</svg>`;

const roundMask = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
    <circle cx="512" cy="512" r="512" fill="#FFFFFF"/>
  </svg>`,
);

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function writePng(file, pipeline) {
  await pipeline.png().toFile(file);
  console.log(`wrote ${path.relative(root, file)}`);
}

async function writeAndroidIcons() {
  for (const density of DENSITIES) {
    const dir = path.join(androidRes, `mipmap-${density.name}`);

    await writePng(
      path.join(dir, "ic_launcher.png"),
      sharp(iconSvg).resize(density.legacy, density.legacy),
    );

    const round = await sharp(await sharp(iconSvg).resize(1024, 1024).toBuffer())
      .composite([{ input: roundMask, blend: "dest-in" }])
      .png()
      .toBuffer();
    await writePng(
      path.join(dir, "ic_launcher_round.png"),
      sharp(round).resize(density.legacy, density.legacy),
    );

    await writePng(
      path.join(dir, "ic_launcher_foreground.png"),
      sharp(foregroundSvg).resize(density.adaptive, density.adaptive),
    );

    await writePng(
      path.join(dir, "ic_launcher_monochrome.png"),
      sharp(Buffer.from(monochromeSvg)).resize(density.adaptive, density.adaptive),
    );
  }
}

async function writeIosIcon() {
  await writePng(
    iosAppIcon,
    sharp(iconSvg)
      .resize(1024, 1024)
      .flatten({ background: BACKGROUND })
      .removeAlpha(),
  );
}

async function splashTargets() {
  const targets = [];
  const entries = await readdir(androidRes, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith("drawable")) continue;
    const file = path.join(androidRes, entry.name, "splash.png");
    if (await exists(file)) targets.push(file);
  }
  for (const name of [
    "splash-2732x2732.png",
    "splash-2732x2732-1.png",
    "splash-2732x2732-2.png",
  ]) {
    const file = path.join(iosSplashDir, name);
    if (await exists(file)) targets.push(file);
  }
  return targets;
}

async function writeSplashes() {
  for (const file of await splashTargets()) {
    const { width, height } = await sharp(file).metadata();
    const glyphSize = Math.round(Math.min(width, height) * 0.28);
    const glyph = await sharp(iconSvg).resize(glyphSize, glyphSize).png().toBuffer();

    await writePng(
      file,
      sharp({
        create: {
          width,
          height,
          channels: 3,
          background: BACKGROUND,
        },
      }).composite([
        {
          input: glyph,
          left: Math.round((width - glyphSize) / 2),
          top: Math.round((height - glyphSize) / 2),
        },
      ]),
    );
  }
}

await writeAndroidIcons();
await writeIosIcon();
await writeSplashes();
