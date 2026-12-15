import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { cspFromNginxConf } from "../src/utils/csp.ts";
import { PORT, SITES } from "./server.ts";

/**
 * A minimal foreground static server for the end-to-end suite.
 *
 * ## Why not `astro preview`
 *
 * Astro 7's preview server daemonises on a developer machine — it forks, prints
 * a pid and returns — but runs in the foreground on a GitHub runner. That
 * inconsistency broke the suite in both directions:
 *
 *   * Locally, the detached daemon outlived the run. A stale one satisfied
 *     Playwright's port check, the rebuild was skipped, and the suite silently
 *     tested old HTML. It reported contrast failures that were already fixed,
 *     and tab failures for markup that was plainly in the source.
 *   * On CI, it did not detach, so the setup call that expected it to return
 *     blocked forever. The job sat for fourteen minutes with a passing test run
 *     behind it before being cancelled.
 *
 * A server whose behaviour does not depend on whether a TTY is attached is
 * worth more here than reusing a built-in. This one runs in the foreground
 * everywhere, so Playwright's own `webServer` handles its lifecycle and kills
 * it on exit.
 *
 * ## Fidelity
 *
 * Routing mirrors the `try_files $uri $uri/index.html $uri/` directive in
 * nginx.conf, which is what actually serves production, including the
 * extensionless-URL behaviour and the custom 404 body. If that directive
 * changes, change this too.
 *
 * It also sends nginx.conf's Content-Security-Policy on every response, read
 * from nginx.conf itself. The browser then enforces the real policy during the
 * suite, so a stale script hash shows up as a theme toggle that never appears,
 * exactly as it would in production.
 */

const CSP = cspFromNginxConf(readFileSync(resolve(process.cwd(), "nginx.conf"), "utf8"));

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile();
}

/**
 * Percent-decodes a request path, or returns null when it is malformed
 * (`%E0%A4%A`). nginx answers such a request with 400 Bad Request, and so does
 * this server, rather than letting `decodeURIComponent` throw out of the
 * request handler and stop the server mid-suite.
 */
function decodePath(urlPath: string): string | null {
  try {
    return decodeURIComponent(urlPath);
  } catch {
    return null;
  }
}

/**
 * Resolves a request path to a file on disk, mirroring nginx's
 * `try_files $uri $uri/index.html $uri/`.
 *
 * Takes the already percent-decoded path. Returns null when nothing matches,
 * which the caller answers with the site's own 404 document.
 */
function resolveFile(ROOT: string, decodedPath: string): string | null {
  // Normalise before joining so that "../" cannot escape the document root.
  const relative = normalize(decodedPath).replace(/^(\.\.[/\\])+/, "");
  const target = join(ROOT, relative);

  if (!target.startsWith(ROOT + sep) && target !== ROOT) {
    return null;
  }

  if (isFile(target)) {
    return target;
  }

  const indexFile = join(target, "index.html");
  if (isFile(indexFile)) {
    return indexFile;
  }

  return null;
}

/** A server for one build output directory, mirroring nginx. */
const serve =
  (ROOT: string) =>
  (request: IncomingMessage, response: ServerResponse): void => {
    const urlPath = new URL(request.url ?? "/", `http://localhost:${PORT}`).pathname;

    // Matches the `location = /healthz` block in nginx.conf.
    if (urlPath === "/healthz") {
      response.writeHead(200, { "content-type": "text/plain", "content-security-policy": CSP });
      response.end("ok\n");
      return;
    }

    const decoded = decodePath(urlPath);
    if (decoded === null) {
      response.writeHead(400, {
        "content-type": "text/plain; charset=utf-8",
        "content-security-policy": CSP,
      });
      response.end("Bad Request\n");
      return;
    }

    // nginx.conf denies any path with a dot-segment (`location ~ /\.`) and maps
    // that 403 to the 404 page; mirror it so a dotfile in dist/ is never served.
    const file = /\/\./.test(decoded) ? null : resolveFile(ROOT, decoded);

    if (file === null) {
      const notFound = join(ROOT, "404.html");
      // The 404 must carry a real 404 status, not 200 — one of the e2e tests
      // asserts exactly that.
      response.writeHead(404, {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": CSP,
      });

      if (isFile(notFound)) {
        createReadStream(notFound).pipe(response);
        return;
      }

      response.end("Not found");
      return;
    }

    response.writeHead(200, {
      "content-security-policy": CSP,
      "content-type": CONTENT_TYPES[extname(file)] ?? "application/octet-stream",
    });
    createReadStream(file).pipe(response);
  };

// One server per build: the full fixture (the suite's default base URL) and,
// on the next ports, the builds with missing data that
// e2e/build-variants.ts makes (see e2e/server.ts).
for (const site of SITES) {
  const port = PORT + site.offset;
  createServer(serve(resolve(process.cwd(), site.dir))).listen(port, () => {
    process.stdout.write(`static server for ${site.dir} on http://localhost:${port}\n`);
  });
}
