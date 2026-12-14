/**
 * Content-Security-Policy helpers shared by the unit test that guards the
 * inline theme script's hash and by the end-to-end suite.
 *
 * The site allows exactly one script, by hash. These functions compute that
 * hash the way browsers do (SHA-256 over the UTF-8 text between the <script>
 * tags, base64-encoded) and read the policy out of nginx.conf, so the test can
 * fail when the two disagree instead of the browser silently refusing the
 * script in production.
 */

import { createHash } from "node:crypto";

/** The CSP source expression for an inline script, e.g. `'sha256-abc…='`. */
export function sha256Source(scriptText: string): string {
  const digest = createHash("sha256").update(scriptText, "utf8").digest("base64");
  return `'sha256-${digest}'`;
}

/**
 * Extracts the value of one `add_header <name> "<value>"` from nginx.conf.
 *
 * Throws unless exactly one such directive exists: a second one (in a location
 * block, say) would be a second value to keep in step, and none means the
 * header is gone.
 */
export function headerFromNginxConf(conf: string, name: string): string {
  const pattern = new RegExp(`^\\s*add_header\\s+${name}\\s+"([^"]*)"`, "gm");
  const matches = [...conf.matchAll(pattern)];

  if (matches.length !== 1) {
    throw new Error(`expected exactly one ${name} header in nginx.conf, found ${matches.length}`);
  }

  const [match] = matches;
  return match?.[1] ?? "";
}

/** The Content-Security-Policy from nginx.conf; see `headerFromNginxConf`. */
export function cspFromNginxConf(conf: string): string {
  return headerFromNginxConf(conf, "Content-Security-Policy");
}

/**
 * Parses a policy into lower-cased directive name -> source list.
 *
 * Throws on a repeated directive (names compare case-insensitively). Browsers
 * honour the first occurrence and ignore the rest, so a repeat in nginx.conf
 * is at best dead text and at worst a policy that reads differently from the
 * one enforced; it is rejected rather than resolved either way.
 */
export function parseCsp(policy: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();

  for (const part of policy.split(";")) {
    const [rawName, ...sources] = part.trim().split(/\s+/);
    if (rawName === undefined || rawName.length === 0) {
      continue;
    }

    const name = rawName.toLowerCase();
    if (directives.has(name)) {
      throw new Error(`duplicate directive "${name}" in Content-Security-Policy`);
    }
    directives.set(name, sources);
  }

  return directives;
}
