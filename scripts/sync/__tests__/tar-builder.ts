/**
 * Builds small tar.gz archives for the sync tests, so each test states the
 * exact entries it feeds the reader, including ones a well-behaved `tar`
 * would never write (links, devices, `..` paths).
 */

import { gzipSync } from "node:zlib";

export interface TestEntry {
  name: string;
  /** Tar typeflag: "0" file, "5" directory, "2" symlink, "1" hard link, ... */
  type?: string;
  data?: string;
  linkname?: string;
  /** "gnu" writes the GNU magic (as freminal's xtask does); "ustar" the POSIX one. */
  format?: "gnu" | "ustar";
  /** POSIX ustar prefix field, joined to the name with "/". */
  prefix?: string;
}

const encoder = new TextEncoder();

function writeString(block: Uint8Array, offset: number, length: number, value: string): void {
  const bytes = encoder.encode(value);
  if (bytes.length > length) {
    throw new Error(`test entry field too long: ${value}`);
  }
  block.set(bytes, offset);
}

function writeOctal(block: Uint8Array, offset: number, length: number, value: number): void {
  writeString(block, offset, length, `${value.toString(8).padStart(length - 1, "0")}\0`);
}

function header(entry: TestEntry, size: number): Uint8Array {
  const block = new Uint8Array(512);
  writeString(block, 0, 100, entry.name);
  writeOctal(block, 100, 8, 0o644);
  writeOctal(block, 108, 8, 0);
  writeOctal(block, 116, 8, 0);
  writeOctal(block, 124, 12, size);
  writeOctal(block, 136, 12, 0);
  block.fill(0x20, 148, 156);
  writeString(block, 156, 1, entry.type ?? "0");
  writeString(block, 157, 100, entry.linkname ?? "");
  if ((entry.format ?? "gnu") === "gnu") {
    writeString(block, 257, 8, "ustar  \0");
  } else {
    writeString(block, 257, 8, "ustar\u000000");
    writeString(block, 345, 155, entry.prefix ?? "");
  }
  let sum = 0;
  for (const byte of block) {
    sum += byte;
  }
  writeString(block, 148, 8, `${sum.toString(8).padStart(6, "0")}\0 `);
  return block;
}

function padded(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.ceil(data.length / 512) * 512);
  out.set(data);
  return out;
}

/** An uncompressed tar stream of `entries`, ended by two zero blocks. */
export function tar(entries: TestEntry[]): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const entry of entries) {
    const data = encoder.encode(entry.data ?? "");
    parts.push(header(entry, data.length), padded(data));
  }
  parts.push(new Uint8Array(1024));
  const total = parts.reduce((n, part) => n + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** `tar(entries)`, gzipped, as a release asset would be. */
export function tarGz(entries: TestEntry[]): Uint8Array {
  return new Uint8Array(gzipSync(tar(entries)));
}

/** The manifest a bundle for `channel` and `tag` carries. */
export function manifestJson(channel: string, tag: string, schemaVersion: unknown = 1): string {
  return `${JSON.stringify({
    channel,
    commit: "5942137a3b97ace25a7708174ef09d3af7c56fce",
    commit_date: "2026-12-14T17:12:36-07:00",
    schema_version: schemaVersion,
    tag,
    version: "0.13.2-beta.2",
  })}\n`;
}

/** A minimal well-formed bundle: the directory, a manifest and one doc. */
export function bundleEntries(channel: string, tag: string): TestEntry[] {
  return [
    { name: "site-data/", type: "5" },
    { name: "site-data/docs/", type: "5" },
    { name: "site-data/docs/install.md", data: "# Install\n" },
    { name: "site-data/manifest.json", data: manifestJson(channel, tag) },
  ];
}
