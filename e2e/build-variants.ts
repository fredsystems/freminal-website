import { execFileSync } from "node:child_process";
import { SITES } from "./server.ts";

/**
 * Builds the site from the other data sets (see SITES in e2e/server.ts),
 * each into its own directory, after `npm run build` has built the full one
 * into dist/. One at a time: the builds share Astro's
 * cache directory. `astro check` and Pagefind already ran on the full build
 * and are not repeated.
 */
for (const site of SITES) {
  if (site.dir === "dist") {
    continue;
  }
  execFileSync("npx", ["astro", "build", "--outDir", site.dir], {
    stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, FREMINAL_DATA_DIR: site.dataDir },
  });
}
