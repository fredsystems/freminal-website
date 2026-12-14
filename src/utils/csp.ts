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
 * Extracts the Content-Security-Policy value from nginx.conf.
 *
 * Throws unless exactly one `add_header Content-Security-Policy` directive
 * exists: a second one (in a location block, say) would be a second policy to
 * keep in step, and none means the policy is gone.
 */
export function cspFromNginxConf(conf: string): string {
  const matches = [...conf.matchAll(/^\s*add_header\s+Content-Security-Policy\s+"([^"]*)"/gm)];

  if (matches.length !== 1) {
    throw new Error(
      `expected exactly one Content-Security-Policy header in nginx.conf, found ${matches.length}`,
    );
  }

  const [match] = matches;
  return match?.[1] ?? "";
}

/** Parses a policy into directive name -> source list. */
export function parseCsp(policy: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();

  for (const part of policy.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name !== undefined && name.length > 0) {
      directives.set(name.toLowerCase(), sources);
    }
  }

  return directives;
}
