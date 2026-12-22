/**
 * Drops a nightly that is older than the stable release.
 *
 * A release syncs the stable channel at once, but the nightly channel keeps
 * the last nightly until the next one is built. That nightly was cut before
 * the release: its "unreleased" changes are the ones the release just
 * shipped, and its downloads are older than the release's. Pairing the two
 * would list the release's changes again under "Unreleased" and offer an
 * older build as the newer channel, so until a newer nightly arrives the site
 * is built as if there were no nightly data, which every page already
 * handles.
 *
 * A nightly with the same version as the release is kept: it was built from
 * the release's own commit (the version is bumped right after a release), so
 * it has no unreleased changes and offers the same code.
 */

import type { SiteData } from "./load";

interface ParsedVersion {
  core: [bigint, bigint, bigint];
  /** Dot-separated pre-release identifiers; empty for a release. */
  pre: string[];
}

// The full SemVer 2.0.0 grammar (the regular expression semver.org suggests):
// no leading zeroes in numbers, no empty identifiers, optional build metadata.
const VERSION =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;

/** Parses a semver version, or returns `null` for anything else. */
export function parseVersion(version: string): ParsedVersion | null {
  const match = VERSION.exec(version);
  if (match === null) {
    return null;
  }
  // BigInt: SemVer numbers have no size limit, and a Number loses precision
  // past 2^53.
  return {
    core: [BigInt(match[1] ?? "0"), BigInt(match[2] ?? "0"), BigInt(match[3] ?? "0")],
    pre: match[4] === undefined ? [] : match[4].split("."),
  };
}

const NUMERIC = /^\d+$/;

/** -1, 0 or 1 as `a` is less than, equal to or greater than `b`. */
function order(a: bigint, b: bigint): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Compares two pre-release identifiers by semver 2.0.0 rule 11.4. */
function compareIdentifier(a: string, b: string): number {
  const aNumeric = NUMERIC.test(a);
  const bNumeric = NUMERIC.test(b);
  if (aNumeric && bNumeric) {
    return order(BigInt(a), BigInt(b));
  }
  if (aNumeric !== bNumeric) {
    // Numeric identifiers sort before alphanumeric ones.
    return aNumeric ? -1 : 1;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Semver precedence: negative when `a` is older than `b`, positive when newer,
 * zero when equal. Build metadata is ignored. `null` when either is not a
 * semver version.
 */
export function compareVersions(a: string, b: string): number | null {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (left === null || right === null) {
    return null;
  }

  for (const [index, part] of left.core.entries()) {
    const difference = order(part, right.core[index] ?? 0n);
    if (difference !== 0) {
      return difference;
    }
  }

  // A pre-release sorts before the release it leads to.
  if (left.pre.length === 0 || right.pre.length === 0) {
    return Math.sign(right.pre.length - left.pre.length);
  }

  for (const [index, identifier] of left.pre.entries()) {
    const other = right.pre[index];
    if (other === undefined) {
      break;
    }
    const difference = compareIdentifier(identifier, other);
    if (difference !== 0) {
      return difference;
    }
  }
  return Math.sign(left.pre.length - right.pre.length);
}

/**
 * `site` without its nightly when that nightly's version is older than the
 * stable release's; otherwise `site` unchanged. A version that is not semver
 * keeps the nightly, so bad data never hides a channel silently: the schemas
 * are where versions are validated.
 */
export function withoutStaleNightly(site: SiteData): SiteData {
  if (site.stable === null || site.nightly === null) {
    return site;
  }
  const order = compareVersions(site.nightly.manifest.version, site.stable.manifest.version);
  return order !== null && order < 0 ? { ...site, nightly: null } : site;
}
