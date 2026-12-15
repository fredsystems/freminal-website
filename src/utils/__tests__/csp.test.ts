import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { cspFromNginxConf, headerFromNginxConf, parseCsp, sha256Source } from "../csp";

const repoFile = (path: string): string =>
  readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), "utf8");

describe("sha256Source", () => {
  it("matches the published SHA-256 of the empty string", () => {
    expect(sha256Source("")).toBe("'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='");
  });

  it("hashes the UTF-8 bytes, so whitespace changes the hash", () => {
    expect(sha256Source("a")).not.toBe(sha256Source("a\n"));
    expect(sha256Source("é")).not.toBe(sha256Source("e"));
  });
});

describe("parseCsp", () => {
  it("maps each directive to its sources, ignoring empty parts and case", () => {
    const csp = parseCsp("default-src 'self'; Script-Src 'sha256-x' ;; object-src 'none';");

    expect(csp.get("default-src")).toEqual(["'self'"]);
    expect(csp.get("script-src")).toEqual(["'sha256-x'"]);
    expect(csp.get("object-src")).toEqual(["'none'"]);
    expect(csp.size).toBe(3);
  });

  it("rejects a repeated directive rather than keeping either value", () => {
    // Browsers honour the first occurrence and ignore the rest; a parser that
    // kept the last would test a different policy from the one enforced.
    expect(() => parseCsp("object-src *; object-src 'none'")).toThrow(
      /duplicate directive "object-src"/,
    );
  });

  it("treats directive names case-insensitively when finding duplicates", () => {
    expect(() => parseCsp("object-src 'none'; Object-Src *")).toThrow(
      /duplicate directive "object-src"/,
    );
  });
});

describe("cspFromNginxConf", () => {
  it("returns the policy of the single header", () => {
    const conf = `server {\n    add_header Content-Security-Policy "default-src 'none'" always;\n}`;
    expect(cspFromNginxConf(conf)).toBe("default-src 'none'");
  });

  it("refuses a config with no policy", () => {
    expect(() => cspFromNginxConf("server {}")).toThrow(/found 0/);
  });

  it("reads other headers by name", () => {
    const conf = `add_header Referrer-Policy "no-referrer" always;`;
    expect(headerFromNginxConf(conf, "Referrer-Policy")).toBe("no-referrer");
    expect(() => headerFromNginxConf(conf, "X-Frame-Options")).toThrow(/found 0/);
  });

  it("refuses a config with two policies to keep in step", () => {
    const header = `add_header Content-Security-Policy "default-src 'none'" always;`;
    expect(() => cspFromNginxConf(`${header}\n${header}`)).toThrow(/found 2/);
  });
});

describe("the deployed Content-Security-Policy", () => {
  // The same file BaseLayout.astro inlines (via a `?raw` import), so the hash
  // computed here is the hash of the script the page carries. The end-to-end
  // suite re-checks it against the built HTML.
  const script = repoFile("src/theme/theme-script.js");
  const policy = parseCsp(cspFromNginxConf(repoFile("nginx.conf")));

  it("allows the inline theme script by its current hash, and nothing else inline", () => {
    // If this fails after editing src/theme/theme-script.js, replace the
    // `script-src` hash in nginx.conf with the expected value below.
    //
    // 'self' is for search (public/search.js and Pagefind's module, worker
    // and index under /pagefind/) and 'wasm-unsafe-eval' for Pagefind's
    // WebAssembly; see the comment in nginx.conf. The hash stays the only
    // inline script allowed.
    expect(policy.get("script-src")).toEqual([
      "'self'",
      "'wasm-unsafe-eval'",
      sha256Source(script),
    ]);
  });

  it("never allows inline or evaluated JavaScript by keyword", () => {
    const scriptSrc = policy.get("script-src") ?? [];
    for (const keyword of [
      "'unsafe-inline'",
      "'unsafe-eval'",
      "'unsafe-hashes'",
      "'strict-dynamic'",
      "*",
      "data:",
      "blob:",
    ]) {
      expect(scriptSrc).not.toContain(keyword);
    }
  });

  it("is exactly the expected policy, directive by directive", () => {
    // Every directive pinned, so loosening any of them (adding 'unsafe-inline'
    // back to style-src, a host to img-src, dropping object-src) fails here
    // and has to be a deliberate edit to this test.
    expect(Object.fromEntries(policy)).toEqual({
      "default-src": ["'self'"],
      "script-src": ["'self'", "'wasm-unsafe-eval'", sha256Source(script)],
      "style-src": ["'self'"],
      "img-src": ["'self'", "data:"],
      "font-src": ["'self'"],
      "connect-src": ["'self'"],
      "base-uri": ["'self'"],
      "form-action": ["'none'"],
      "frame-ancestors": ["'none'"],
      "object-src": ["'none'"],
    });
  });
});

describe("the deployed Permissions-Policy", () => {
  it("denies every feature the site could ask for", () => {
    // browsing-topics replaced the retired interest-cohort (FLoC) opt-out.
    expect(headerFromNginxConf(repoFile("nginx.conf"), "Permissions-Policy")).toBe(
      "geolocation=(), microphone=(), camera=(), browsing-topics=()",
    );
  });
});
