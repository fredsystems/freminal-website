/**
 * Reading and extracting a site-data bundle without trusting it.
 *
 * The bundle is a gzipped tar of a `site-data/` directory holding regular
 * files and directories only. This reader parses the archive itself and
 * refuses anything else (links, devices, FIFOs, absolute paths, `..`, entries
 * outside `site-data/`, hidden or non-ASCII names), then `extractEntries`
 * writes exactly the entries it checked. The archive never reaches a general-purpose `tar`, so there is no
 * gap between what was checked and what lands on disk.
 *
 * Every path segment must be a plain ASCII name (`PLAIN_NAME`), and no two
 * paths may differ only in case.
 *
 * Formats: POSIX ustar (with its name prefix), pax extended headers (only
 * `path` is honoured; a link path or size override is refused), and the GNU
 * long-name entry the Rust `tar` crate writes for paths over 100 bytes.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { SyncError } from "./errors.ts";

export const ROOT_DIR = "site-data";

/** A bundle is a few megabytes; refuse to inflate anything near this. */
const DEFAULT_MAX_BYTES = 256 * 1024 * 1024;

const BLOCK = 512;

/**
 * Every path segment: ASCII letters, digits, `.`, `_` and `-`, not starting
 * with a dot. freminal's bundle needs nothing else, and this keeps out
 * hidden and `.git*` files (which git would treat as configuration) and
 * names that look alike or collide on other file systems.
 */
const PLAIN_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

export type EntryKind = "file" | "directory";

export interface TarEntry {
  /** Relative path, `site-data` or below it, without a trailing slash. */
  path: string;
  kind: EntryKind;
  data: Uint8Array;
}

export interface ReadOptions {
  /** The most bytes the archive may inflate to. */
  maxBytes?: number;
}

const decoder = new TextDecoder("utf-8", { fatal: true });

/**
 * Checks one entry's path and returns it normalised (no trailing slash).
 * Accepts only `site-data` itself (as a directory) and relative paths below
 * it whose segments are ordinary names.
 */
export function checkEntryPath(raw: string, kind: EntryKind): string {
  const shown = JSON.stringify(raw);
  if (raw.includes("\0")) {
    throw new SyncError(`archive entry ${shown} contains a NUL byte`);
  }
  if (raw.includes("\\")) {
    throw new SyncError(`archive entry ${shown} contains a backslash`);
  }
  if (raw.startsWith("/")) {
    throw new SyncError(`archive entry ${shown} is an absolute path`);
  }
  const path = kind === "directory" && raw.endsWith("/") ? raw.slice(0, -1) : raw;
  const segments = path.split("/");
  for (const segment of segments) {
    if (segment === "..") {
      throw new SyncError(`archive entry ${shown} contains ".."`);
    }
    if (segment === ".") {
      throw new SyncError(`archive entry ${shown} contains "."`);
    }
    if (segment === "") {
      throw new SyncError(`archive entry ${shown} has an empty path segment`);
    }
    if (!PLAIN_NAME.test(segment)) {
      throw new SyncError(
        `archive entry ${shown} has a segment that is not a plain name: ${JSON.stringify(segment)}`,
      );
    }
  }
  if (segments[0] !== ROOT_DIR || (kind === "file" && segments.length < 2)) {
    throw new SyncError(`archive entry ${shown} is outside ${ROOT_DIR}/`);
  }
  return path;
}

function text(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  return decoder.decode(end < 0 ? bytes : bytes.subarray(0, end));
}

function octal(bytes: Uint8Array, what: string): number {
  const value = text(bytes).trim();
  if (!/^[0-7]+$/.test(value)) {
    throw new SyncError(`archive header has a bad ${what} field`);
  }
  return Number.parseInt(value, 8);
}

function checksumOk(header: Uint8Array): boolean {
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) {
    sum += i >= 148 && i < 156 ? 0x20 : (header[i] ?? 0);
  }
  return sum === octal(header.subarray(148, 156), "checksum");
}

/** The records of a pax extended header: `<length> <key>=<value>\n`, repeated. */
function paxRecords(data: Uint8Array): Map<string, string> {
  const records = new Map<string, string>();
  let offset = 0;
  while (offset < data.length) {
    const space = data.indexOf(0x20, offset);
    const length = space < 0 ? Number.NaN : Number(decoder.decode(data.subarray(offset, space)));
    const end = offset + length;
    if (!Number.isInteger(length) || length <= 0 || end > data.length || data[end - 1] !== 0x0a) {
      throw new SyncError("archive has a malformed pax header");
    }
    const record = decoder.decode(data.subarray(space + 1, end - 1));
    const equals = record.indexOf("=");
    if (equals < 0) {
      throw new SyncError("archive has a malformed pax header");
    }
    records.set(record.slice(0, equals), record.slice(equals + 1));
    offset = end;
  }
  return records;
}

const REFUSED_TYPES: Record<string, string> = {
  "1": "a hard link",
  "2": "a symbolic link",
  "3": "a character device",
  "4": "a block device",
  "6": "a FIFO",
  K: "a GNU long link name",
  g: "a global pax header",
};

/**
 * Inflates and parses `bytes`, returning every entry, each checked: a
 * regular file or directory under `site-data/`, named at most once.
 */
export function readTarGz(bytes: Uint8Array, options: ReadOptions = {}): TarEntry[] {
  let archive: Uint8Array;
  try {
    archive = gunzipSync(bytes, { maxOutputLength: options.maxBytes ?? DEFAULT_MAX_BYTES });
  } catch (error) {
    throw new SyncError(`the bundle is not a gzip stream within the size limit: ${String(error)}`);
  }

  const entries: TarEntry[] = [];
  const seen = new Set<string>();
  // Every path and ancestor seen, by its lowercase form, so two names that
  // differ only in case (one file on a case-insensitive checkout) are refused.
  const folded = new Map<string, string>();
  let longName: string | null = null;
  let paxPath: string | null = null;
  let offset = 0;

  while (true) {
    if (offset + BLOCK > archive.length) {
      throw new SyncError("the bundle's archive is truncated (no end-of-archive marker)");
    }
    const header = archive.subarray(offset, offset + BLOCK);
    if (header.every((byte) => byte === 0)) {
      break;
    }
    if (!checksumOk(header)) {
      throw new SyncError(`archive header at byte ${offset} has a bad checksum`);
    }
    const size = octal(header.subarray(124, 136), "size");
    const dataStart = offset + BLOCK;
    const dataEnd = dataStart + size;
    if (dataEnd > archive.length) {
      throw new SyncError("the bundle's archive is truncated (an entry's data is cut short)");
    }
    const data = archive.subarray(dataStart, dataEnd);
    offset = dataStart + Math.ceil(size / BLOCK) * BLOCK;

    const type = String.fromCharCode(header[156] ?? 0);
    const magic = text(header.subarray(257, 263));
    const version = String.fromCharCode(header[263] ?? 0, header[264] ?? 0);
    const prefix = magic === "ustar" && version === "00" ? text(header.subarray(345, 500)) : "";
    const headerName =
      prefix === "" ? text(header.subarray(0, 100)) : `${prefix}/${text(header.subarray(0, 100))}`;

    if (type === "L") {
      longName = text(data);
      continue;
    }
    if (type === "x") {
      const records = paxRecords(data);
      if (records.has("linkpath")) {
        throw new SyncError("archive has a pax header naming a link target");
      }
      if (records.has("size")) {
        throw new SyncError(
          "archive has a pax header overriding an entry's size, which this reader does not support",
        );
      }
      paxPath = records.get("path") ?? null;
      continue;
    }

    const name = paxPath ?? longName ?? headerName;
    paxPath = null;
    longName = null;

    let kind: EntryKind;
    if (type === "0" || type === "\0") {
      kind = "file";
    } else if (type === "5") {
      kind = "directory";
    } else {
      const what = REFUSED_TYPES[type] ?? `an unsupported entry type (${JSON.stringify(type)})`;
      throw new SyncError(
        `archive entry ${JSON.stringify(name)} is ${what}; only files and directories are allowed`,
      );
    }

    const path = checkEntryPath(name, kind);
    if (seen.has(path)) {
      throw new SyncError(`archive names ${JSON.stringify(path)} more than once`);
    }
    seen.add(path);
    const segments = path.split("/");
    for (let i = 1; i <= segments.length; i++) {
      const prefix = segments.slice(0, i).join("/");
      const other = folded.get(prefix.toLowerCase());
      if (other !== undefined && other !== prefix) {
        throw new SyncError(
          `archive names ${JSON.stringify(prefix)} and ${JSON.stringify(other)}, which differ only in case`,
        );
      }
      folded.set(prefix.toLowerCase(), prefix);
    }
    entries.push({ path, kind, data: kind === "file" ? data.slice() : new Uint8Array() });
  }

  if (entries.length === 0) {
    throw new SyncError("the bundle's archive has no entries");
  }
  return entries;
}

/**
 * Writes `entries` (as returned by `readTarGz`) under `dest`, which must be
 * a fresh directory, and returns the path of the extracted `site-data/`.
 * Files are created exclusively, so nothing already there is overwritten.
 */
export function extractEntries(entries: TarEntry[], dest: string): string {
  for (const entry of entries) {
    const target = join(dest, entry.path);
    if (entry.kind === "directory") {
      mkdirSync(target, { recursive: true });
    } else {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, entry.data, { flag: "wx" });
    }
  }
  return join(dest, ROOT_DIR);
}
