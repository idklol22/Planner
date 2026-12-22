// Run: node scripts/gen-style-css.ts   (regenerates src/theme/styles.css from src/theme/styles.ts)
import { writeFileSync } from "node:fs";
import { styleCss } from "../src/theme/styles.ts";

writeFileSync(new URL("../src/theme/styles.css", import.meta.url), styleCss());
console.log("wrote src/theme/styles.css");
