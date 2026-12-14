import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { cspFromNginxConf, parseCsp, sha256Source } from "../csp";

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
});

describe("cspFromNginxConf", () => {
  it("returns the policy of the single header", () => {
    const conf = `server {\n    add_header Content-Security-Policy "default-src 'none'" always;\n}`;
    expect(cspFromNginxConf(conf)).toBe("default-src 'none'");
  });

  it("refuses a config with no policy", () => {
    expect(() => cspFromNginxConf("server {}")).toThrow(/found 0/);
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

  it("allows the inline theme script by its current hash, and nothing else", () => {
    // If this fails after editing src/theme/theme-script.js, replace the
    // `script-src` hash in nginx.conf with the expected value below.
    expect(policy.get("script-src")).toEqual([sha256Source(script)]);
  });

  it("keeps the rest of the policy strict", () => {
    expect(policy.get("default-src")).toEqual(["'self'"]);
    expect(policy.get("form-action")).toEqual(["'none'"]);
    expect(policy.get("object-src")).toEqual(["'none'"]);
    expect(policy.get("frame-ancestors")).toEqual(["'none'"]);
    expect(policy.get("base-uri")).toEqual(["'self'"]);
  });
});
