import { existsSync } from "node:fs";
import { resolve } from "node:path";
import sitemap from "@astrojs/sitemap";
import { defineConfig } from "astro/config";

// Whether the build has stable data (see src/utils/site-data/load.ts for the
// FREMINAL_DATA_DIR override). With it, the nightly pages are noindex copies
// (see BaseLayout.astro) and stay out of the sitemap.
const hasStable = existsSync(
  resolve(process.env.FREMINAL_DATA_DIR || "freminal-data", "stable", "manifest.json"),
);

// https://astro.build/config
export default defineConfig({
  // Required for @astrojs/sitemap to emit absolute URLs, and for canonical
  // link tags. Keep in sync with the production hostname.
  site: "https://freminal.com",

  // Fully static output. There is no server, no database and no runtime
  // rendering: `astro build` emits plain HTML that nginx serves directly, and
  // a new release of freminal ships as a new container image.
  output: "static",

  // `directory` format emits dist/download/index.html rather than
  // dist/download.html. That lets nginx resolve a clean, extensionless
  // /download URL with `try_files` and no rewrite rules, and it makes
  // /download and /download/ both work without a redirect.
  //
  // `inlineStylesheets: "never"` keeps every stylesheet an external file under
  // /_astro/, so the Content-Security-Policy can be `style-src 'self'` with no
  // 'unsafe-inline'. The files are content-hashed and cached immutably.
  build: {
    format: "directory",
    inlineStylesheets: "never",
  },

  integrations: [
    // The nightly's own changelog and download pages change with every
    // nightly and are left out too.
    sitemap({
      filter: (page) => {
        const path = new URL(page).pathname;
        if (/^\/(changelog|download)\/nightly\/?$/.test(path)) {
          return false;
        }
        return !(hasStable && path.startsWith("/nightly/"));
      },
    }),
  ],

  // No framework integrations and no islands. The site's scripts are the
  // inline theme script in BaseLayout.astro, allowed by its hash in the
  // Content Security Policy, and the Pagefind search that `npm run build` adds
  // after Astro (see nginx.conf and agent-docs/ARCHITECTURE.md).
});
