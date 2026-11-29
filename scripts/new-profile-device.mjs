#!/usr/bin/env node
// Usage: node scripts/new-profile-device.mjs <name> --profile her [--role user]
// Prints a fresh device token (shown once) and the SQL to register it in Supabase.
// Ownership is stamped on the device row; the app never sends a profile with sync writes.
// This script never reads or prints existing tokens, hashes, or .env files.
import { createHash, randomBytes } from "node:crypto";

const PROFILES = new Set(["me", "her"]);
const ROLES = new Set(["user", "harness", "widget"]);

const args = process.argv.slice(2);
const usage = "usage: node scripts/new-profile-device.mjs <name> --profile me|her [--role user|harness|widget]";

function option(flag) {
  const inline = args.find((a) => a.startsWith(`${flag}=`));
  if (inline !== undefined) return inline.slice(flag.length + 1);
  const at = args.indexOf(flag);
  return at >= 0 ? args[at + 1] : undefined;
}

function flagValueIndex(flag) {
  const inline = args.findIndex((a) => a.startsWith(`${flag}=`));
  if (inline >= 0) return inline;
  const at = args.indexOf(flag);
  return at >= 0 ? at + 1 : -1;
}

const profile = option("--profile") ?? "me";
const role = option("--role") ?? "user";
const reserved = new Set([flagValueIndex("--profile"), flagValueIndex("--role")]);
const name = args.find((a, i) => !a.startsWith("--") && !reserved.has(i));

if (!name || !PROFILES.has(profile) || !ROLES.has(role)) {
  console.error(usage);
  if (!name) console.error("a device name is required");
  if (!PROFILES.has(profile)) console.error(`profile must be me|her (got ${profile})`);
  if (!ROLES.has(role)) console.error(`role must be user|harness|widget (got ${role})`);
  process.exit(1);
}

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const token = randomBytes(32).toString("hex");
const hash = createHash("sha256").update(token).digest("hex");
const id = `dev_${randomBytes(8).toString("hex")}`;
const now = new Date().toISOString();

console.log(`New device: ${name}  (profile: ${profile}, role: ${role})`);
console.log(`Device token (paste into the app, shown once):\n${token}\n`);
console.log("Run this in the Supabase SQL editor:\n");
console.log(
  `insert into device (id, name, token_hash, role, profile, created_at) values ` +
    `(${q(id)}, ${q(name)}, ${q(hash)}, ${q(role)}, ${q(profile)}, ${q(now)});`,
);
console.log("\nNotes:");
console.log("- Only the SHA-256 hash is stored; keep the token somewhere safe (it is not recoverable).");
console.log("- Existing devices with a null profile are treated as 'me'.");
console.log("- Only role 'user' can read /shared and post notes; 'widget' tokens are limited to widget routes.");
console.log("- To revoke later: update device set revoked_at = now() where id = " + q(id) + ";");
