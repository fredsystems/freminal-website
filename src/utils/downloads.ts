/**
 * Groups a release's files by platform for the download page.
 *
 * freminal names its release files `freminal-<version>-<os>-<arch>[.<ext>]`
 * (see the release workflows in the freminal repository). The page lists
 * every platform in a fixed order, because without JavaScript it cannot
 * detect the reader's platform and put theirs first. A file whose name does
 * not fit the pattern is not dropped: it is listed under "Other files".
 */

import { markdownHeadings } from "./markdown";
import { docsBase } from "./site-data/channels";
import type { ChannelData } from "./site-data/load";
import type { Asset } from "./site-data/schemas";

/** One platform's files, in the order the page lists them. */
export interface PlatformGroup {
  /** A stable id, used as the HTML anchor. */
  id: string;
  /** The heading shown above the files. */
  label: string;
  files: DownloadFile[];
}

/** A file with what the page says about it. */
export interface DownloadFile extends Asset {
  /** What kind of file this is, such as "Debian package". */
  kind: string;
}

interface PlatformSpec {
  id: string;
  label: string;
  os: string;
  arch: string;
}

/** The platforms freminal releases for, in the order the page shows them. */
export const PLATFORMS: readonly PlatformSpec[] = [
  { id: "linux-amd64", label: "Linux (x86-64)", os: "linux", arch: "amd64" },
  { id: "linux-arm64", label: "Linux (ARM64)", os: "linux", arch: "arm64" },
  { id: "macos-arm64", label: "macOS (Apple silicon)", os: "macos", arch: "arm64" },
  { id: "windows-amd64", label: "Windows (x86-64)", os: "windows", arch: "amd64" },
];

/** File kinds by suffix, in the order they are listed within a platform. */
const KINDS: ReadonlyArray<{ suffix: string; kind: string }> = [
  { suffix: ".AppImage", kind: "AppImage" },
  { suffix: ".deb", kind: "Debian package" },
  { suffix: ".rpm", kind: "RPM package" },
  { suffix: ".app.zip", kind: "App bundle (zip)" },
  { suffix: ".exe", kind: "Executable" },
  { suffix: "", kind: "Binary" },
];

/** The kind of a platform file from what follows `-<os>-<arch>` in its name. */
function kindOf(rest: string): { kind: string; rank: number } | null {
  const index = KINDS.findIndex(({ suffix }) => rest === suffix);
  const entry = KINDS[index];
  return entry === undefined ? null : { kind: entry.kind, rank: index };
}

/** Groups `assets` by platform, platforms and kinds in a fixed order. */
export function groupAssets(assets: readonly Asset[]): PlatformGroup[] {
  const groups: PlatformGroup[] = [];
  const claimed = new Set<string>();

  for (const platform of PLATFORMS) {
    const marker = `-${platform.os}-${platform.arch}`;
    const files: Array<DownloadFile & { rank: number }> = [];

    for (const asset of assets) {
      const at = asset.name.lastIndexOf(marker);
      if (!asset.name.startsWith("freminal-") || at === -1) {
        continue;
      }
      const kind = kindOf(asset.name.slice(at + marker.length));
      if (kind !== null) {
        files.push({ ...asset, kind: kind.kind, rank: kind.rank });
        claimed.add(asset.name);
      }
    }

    if (files.length > 0) {
      files.sort((a, b) => a.rank - b.rank);
      groups.push({
        id: platform.id,
        label: platform.label,
        files: files.map(({ rank: _rank, ...file }) => file),
      });
    }
  }

  const others = assets
    .filter((asset) => !claimed.has(asset.name))
    .map((asset) => ({ ...asset, kind: otherKind(asset.name) }));
  if (others.length > 0) {
    groups.push({ id: "other", label: "Other files", files: others });
  }

  return groups;
}

function otherKind(name: string): string {
  return name.endsWith(".ti") ? "Terminfo source" : "File";
}

/** How the platform picker shows a platform. */
export interface PlatformParts {
  /** The operating system: `Linux`. */
  name: string;
  /** The architecture, or `null` when the label has none: `x86-64`. */
  detail: string | null;
  /** The family that picks the colour: `linux`, `macos`, `windows` or `other`. */
  family: "linux" | "macos" | "windows" | "other";
}

const FAMILIES = ["linux", "macos", "windows"] as const;

/** `Linux (x86-64)` as `Linux` and `x86-64`, in the `linux` family. */
export function platformParts(group: Pick<PlatformGroup, "id" | "label">): PlatformParts {
  const match = /^(.*) \((.*)\)$/.exec(group.label);
  const prefix = group.id.split("-")[0];
  const family = FAMILIES.find((name) => name === prefix) ?? "other";
  return match === null
    ? { name: group.label, detail: null, family }
    : { name: match[1] ?? group.label, detail: match[2] ?? null, family };
}

/** A byte count for people: `43 B`, `1.5 kB`, `12.3 MB` (powers of 1000). */
export function formatSize(bytes: number): string {
  const units = ["B", "kB", "MB", "GB"] as const;
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return unit === 0 ? `${bytes} B` : `${value.toFixed(1)} ${units[unit]}`;
}

/** The GitHub repository freminal is released from. */
export const RELEASES_BASE = "https://github.com/fredsystems/freminal/releases";

/** The release page of a tag. */
export function releasePageUrl(tag: string): string {
  return `${RELEASES_BASE}/tag/${encodeURIComponent(tag)}`;
}

/**
 * The URL of a release's `SHA256SUMS`. freminal attaches it to every release
 * but does not list it in `assets.json` (it is written after the bundle), so
 * the site builds it from the tag.
 */
export function sha256SumsUrl(tag: string): string {
  return `${RELEASES_BASE}/download/${encodeURIComponent(tag)}/SHA256SUMS`;
}

/** Where the download page sends readers for install commands. */
export interface InstallLink {
  href: string;
  /** Whether `href` is the install guide itself, not the docs index. */
  guide: boolean;
}

/**
 * The channel's install guide (`docs/install.md`), at its first section
 * whose heading mentions Nix, by the id the docs renderer gives that heading
 * (freminal's prose decides the heading; the site never assumes its name).
 * Without such a heading, the guide's top; without a guide, the docs index,
 * so the link never points nowhere.
 */
export function installDocsHref(data: ChannelData): InstallLink {
  const base = docsBase(data.channel);
  const page = data.docs.find((doc) => doc.slug === "install");
  if (page === undefined) {
    return { href: base, guide: false };
  }
  const nix = markdownHeadings(page.body).find((heading) => heading.text.includes("Nix"));
  return { href: `${base}/install/${nix === undefined ? "" : `#${nix.id}`}`, guide: true };
}
