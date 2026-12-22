/**
 * Reads and validates freminal's published data for both channels.
 *
 * The data lives in `<root>/stable/` and `<root>/nightly/`, each one an
 * extracted `site-data` bundle (see `schemas.ts`). `<root>` is
 * `freminal-data/` unless the `FREMINAL_DATA_DIR` environment variable names
 * another directory; tests and local development point it at the fixture
 * bundle in `test/fixtures/site-data/`.
 *
 * A channel whose directory is absent (or empty) is `null`: the site builds
 * without it (see `channels.ts`). A channel that is present must be a
 * complete, valid bundle; anything else throws, so a broken bundle fails the
 * build rather than deploying a broken page.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { z } from "astro/zod";
import { parse as parseYaml } from "yaml";
import {
  type Asset,
  assetsSchema,
  type Changelog,
  type Channel,
  type Cli,
  type ConfigFile,
  changelogSchema,
  cliSchema,
  configFileSchemaFor,
  docFrontMatterSchema,
  type Keybinding,
  keybindingsSchema,
  type Manifest,
  manifestSchema,
  type Theme,
  themesSchema,
  type VtSequence,
  type VtSource,
  vtSequencesSchema,
  vtSourcesSchema,
} from "./schemas";

/** The environment variable that overrides where the data is read from. */
export const DATA_DIR_ENV = "FREMINAL_DATA_DIR";

/** Where the data is read from by default: the directory the sync writes. */
export const DEFAULT_DATA_DIR = "freminal-data";

/**
 * Documentation slugs the site uses for its own pages under `/docs/`: the
 * generated references and the VT reference. A page named after one would
 * collide with it. The keybindings path is fixed by freminal itself, whose
 * configuration reference links to `/docs/keybindings/`.
 */
export const RESERVED_DOC_SLUGS: readonly string[] = [
  "cli",
  "config",
  "keybindings",
  "themes",
  "vt",
];

/** Paths under `/docs/vt/` the site uses itself, which no sequence id may take. */
export const RESERVED_VT_IDS: readonly string[] = ["all", "concepts"];

/** A page, file or URL slug: lower-case letters, digits and hyphens. */
const SLUG = /^[a-z0-9][a-z0-9-]*$/;

/** A problem with the published data, naming the file it is in. */
export class SiteDataError extends Error {
  constructor(file: string, message: string) {
    super(`${file}: ${message}`);
    this.name = "SiteDataError";
  }
}

/** A concept page from `vt/concepts/<slug>.md`. */
export interface Concept {
  slug: string;
  /** The text of the page's `# ` heading. */
  title: string;
  /** The Markdown after the heading. */
  body: string;
}

/** A documentation page from `docs/<slug>.md`. */
export interface Doc {
  slug: string;
  title: string;
  description: string;
  /** The page's place in the page list. */
  order: number;
  /** The Markdown after the front matter. */
  body: string;
}

/** Everything one channel publishes. */
export interface ChannelData {
  channel: Channel;
  manifest: Manifest;
  config: ConfigFile;
  cli: Cli;
  themes: Theme[];
  keybindings: Keybinding[];
  changelog: Changelog;
  sequences: VtSequence[];
  sources: VtSource[];
  /** Sorted by slug. */
  concepts: Concept[];
  /** Sorted by `order`, then slug. Empty when the bundle has no `docs/`. */
  docs: Doc[];
  /** The release's files, or `null` for a bundle built without them. */
  assets: Asset[] | null;
}

/** Both channels; either may be missing. */
export interface SiteData {
  stable: ChannelData | null;
  nightly: ChannelData | null;
}

/** The data directory for `env` and `cwd`; see the module comment. */
export function dataRoot(env: Readonly<Record<string, string | undefined>>, cwd: string): string {
  const configured = env[DATA_DIR_ENV];
  return resolve(
    cwd,
    configured === undefined || configured === "" ? DEFAULT_DATA_DIR : configured,
  );
}

/** Whether a filesystem error means "there is nothing at that path". */
function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

function unreadable(path: string, error: unknown): SiteDataError {
  const reason = error instanceof Error ? error.message : String(error);
  return new SiteDataError(path, `cannot be read (${reason})`);
}

function readText(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    throw unreadable(path, error);
  }
}

/**
 * A directory's entries, or `null` when it does not exist. Only ENOENT means
 * absent: any other error (permissions, a symlink loop, a name too long)
 * fails the build, because treating it as missing data would quietly drop a
 * channel or a set of pages. `existsSync` cannot tell the two apart.
 */
function entriesIfPresent(dir: string): string[] | null {
  try {
    return readdirSync(dir);
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }
    throw unreadable(dir, error);
  }
}

/** A file's text, or `null` when it does not exist; see `entriesIfPresent`. */
function textIfPresent(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }
    throw unreadable(path, error);
  }
}

/** Parses `path` as JSON and validates it against `schema`. */
export function readJson<T>(path: string, schema: z.ZodType<T>): T {
  return parseJson(path, readText(path), schema);
}

/** Parses `text`, read from `path`, as JSON and validates it against `schema`. */
function parseJson<T>(path: string, text: string, schema: z.ZodType<T>): T {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new SiteDataError(path, `is not valid JSON (${reason})`);
  }

  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new SiteDataError(
      path,
      `does not match the bundle schema:\n${z.prettifyError(result.error)}`,
    );
  }
  return result.data;
}

/** The `.md` files among `dir`'s `entries`, by name; anything else is an error. */
function markdownFiles(dir: string, entries: readonly string[]): string[] {
  const names = [...entries].sort();
  for (const name of names) {
    if (!name.endsWith(".md") || !statSync(join(dir, name)).isFile()) {
      throw new SiteDataError(join(dir, name), "is not a Markdown page");
    }
  }
  return names;
}

/** The slug of `file`, checked, from its `.md` name. */
function slugOf(file: string): string {
  const slug = basename(file, ".md");
  if (!SLUG.test(slug)) {
    throw new SiteDataError(file, "has a name that is not a valid page slug");
  }
  return slug;
}

/**
 * Splits a concept page into its `# ` heading and the rest. freminal's
 * `vt check` requires the heading, and the site shows it as the page title.
 */
export function parseConcept(file: string, source: string): Concept {
  const lines = source.split("\n");
  const index = lines.findIndex((line) => line.startsWith("# "));
  const title = index === -1 ? "" : (lines[index] ?? "").slice(2).trim();
  if (title.length === 0) {
    throw new SiteDataError(file, "has no `# ` heading to use as its title");
  }

  lines.splice(index, 1);
  return { slug: slugOf(file), title, body: lines.join("\n").trim() };
}

/**
 * Splits a documentation page into its front matter and its body.
 *
 * The front matter is read with a real YAML parser, then validated: freminal
 * guarantees a strict subset (see `docFrontMatterSchema`), and the site
 * refuses anything outside it rather than guessing.
 */
export function parseDoc(file: string, source: string): Doc {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/.exec(source);
  if (match === null) {
    throw new SiteDataError(file, "does not start with front matter between `---` lines");
  }

  let raw: unknown;
  try {
    raw = parseYaml(match[1] ?? "");
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new SiteDataError(file, `has front matter that is not valid YAML (${reason})`);
  }

  const result = docFrontMatterSchema.safeParse(raw);
  if (!result.success) {
    throw new SiteDataError(file, `has invalid front matter:\n${z.prettifyError(result.error)}`);
  }

  const slug = slugOf(file);
  if (RESERVED_DOC_SLUGS.includes(slug)) {
    throw new SiteDataError(file, `uses the slug "${slug}", which the site reserves`);
  }

  return { slug, ...result.data, body: (match[2] ?? "").trim() };
}

function throwOnDuplicates(file: string, what: string, values: readonly string[]): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      throw new SiteDataError(file, `lists the ${what} "${value}" more than once`);
    }
    seen.add(value);
  }
}

/**
 * Checks what the schemas cannot see on their own: that every reference
 * names a known source and every concept has a page. freminal's `vt check`
 * enforces the same, so a failure here means a damaged bundle.
 */
function checkVtCrossReferences(
  file: string,
  sequences: readonly VtSequence[],
  sources: readonly VtSource[],
  concepts: readonly Concept[],
): void {
  const sourceIds = new Set(sources.map((source) => source.id));
  const conceptSlugs = new Set(concepts.map((concept) => concept.slug));

  for (const sequence of sequences) {
    for (const reference of sequence.references) {
      if (!sourceIds.has(reference.source)) {
        throw new SiteDataError(file, `${sequence.id} cites unknown source "${reference.source}"`);
      }
    }
    for (const concept of sequence.concepts) {
      if (!conceptSlugs.has(concept)) {
        throw new SiteDataError(file, `${sequence.id} links to missing concept "${concept}"`);
      }
    }
  }
}

/**
 * Loads one channel from `<root>/<channel>/`, or returns `null` when that
 * directory is absent or empty.
 */
export function loadChannel(root: string, channel: Channel): ChannelData | null {
  const dir = join(root, channel);
  const entries = entriesIfPresent(dir);
  if (entries === null || entries.length === 0) {
    return null;
  }

  const at = (path: string): string => join(dir, path);

  const manifest = readJson(at("manifest.json"), manifestSchema);
  if (manifest.channel !== channel) {
    throw new SiteDataError(
      at("manifest.json"),
      `is for the ${manifest.channel} channel but is in ${channel}/`,
    );
  }

  const themes = readJson(at("themes.json"), themesSchema);
  throwOnDuplicates(
    at("themes.json"),
    "theme",
    themes.map((theme) => theme.slug),
  );

  const sequences = readJson(at("vt/sequences.json"), vtSequencesSchema);
  throwOnDuplicates(
    at("vt/sequences.json"),
    "id",
    sequences.map((sequence) => sequence.id),
  );

  for (const sequence of sequences) {
    if (RESERVED_VT_IDS.includes(sequence.id)) {
      throw new SiteDataError(
        at("vt/sequences.json"),
        `uses the id "${sequence.id}", which the site reserves`,
      );
    }
  }

  const sources = readJson(at("vt/sources.json"), vtSourcesSchema);
  throwOnDuplicates(
    at("vt/sources.json"),
    "source",
    sources.map((source) => source.id),
  );

  const conceptsDir = at("vt/concepts");
  const conceptEntries = entriesIfPresent(conceptsDir);
  const concepts =
    conceptEntries !== null
      ? markdownFiles(conceptsDir, conceptEntries).map((name) =>
          parseConcept(join(conceptsDir, name), readText(join(conceptsDir, name))),
        )
      : [];
  checkVtCrossReferences(at("vt/sequences.json"), sequences, sources, concepts);

  const docsDir = at("docs");
  const docEntries = entriesIfPresent(docsDir);
  const docs =
    docEntries !== null
      ? markdownFiles(docsDir, docEntries)
          .map((name) => parseDoc(join(docsDir, name), readText(join(docsDir, name))))
          .sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug))
      : [];

  const assetsFile = at("assets.json");
  const assetsText = textIfPresent(assetsFile);

  return {
    channel,
    manifest,
    config: readJson(at("config.json"), configFileSchemaFor(manifest.schema_version)),
    cli: readJson(at("cli.json"), cliSchema),
    themes,
    keybindings: readJson(at("keybindings.json"), keybindingsSchema),
    changelog: readJson(at("changelog.json"), changelogSchema),
    sequences,
    sources,
    concepts,
    docs,
    assets: assetsText === null ? null : parseJson(assetsFile, assetsText, assetsSchema),
  };
}

/** Loads both channels from `root`. */
export function loadSiteData(root: string): SiteData {
  return { stable: loadChannel(root, "stable"), nightly: loadChannel(root, "nightly") };
}
