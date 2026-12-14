import sitemap from "@astrojs/sitemap";
import { defineConfig } from "astro/config";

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
  build: {
    format: "directory",
  },

  integrations: [sitemap()],

  // No framework integrations and no islands. The only script on the site is
  // the inline theme script in BaseLayout.astro, which is allowed by its hash
  // in the Content Security Policy (see nginx.conf and agent-docs/THEMING.md).
});
