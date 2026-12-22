/**
 * Zod schemas for every file in freminal's `site-data` bundle.
 *
 * They mirror the producer's output types (`xtask/src/site_data/output.rs` in
 * the freminal repository) field for field, for bundle `schema_version` 1
 * and 2. Version 2 adds provenance to `config.json` (`configFileSchemaV2`)
 * and changes nothing else; the manifest's version picks the config schema.
 * Every object is strict: a field the site does not know is an error, not a
 * silently ignored value, so a change to the bundle's shape fails this
 * site's build (and therefore its image build) instead of rendering a page
 * that quietly misses something. The producer serialises optional values as
 * `null`, never by leaving the key out, so nullable fields are `.nullable()`
 * and never `.optional()`.
 *
 * When freminal changes the bundle, these schemas change in step (see the
 * `freminal-site-data` skill in the freminal repository).
 */

import { z } from "astro/zod";

/**
 * The bundle formats this site understands. Version 1 is still what older
 * releases published (and what a channel holds until its next sync), so both
 * stay readable.
 */
export const SCHEMA_VERSIONS = [1, 2] as const;
export type SchemaVersion = (typeof SCHEMA_VERSIONS)[number];

/** The two release channels, and the directory each one lives in. */
export const CHANNELS = ["stable", "nightly"] as const;
export type Channel = (typeof CHANNELS)[number];

/** A colour as the producer writes it: `#rrggbb`, lower case. */
const hexColour = z.string().regex(/^#[0-9a-f]{6}$/, "expected a #rrggbb colour");

/** A text field that must say something. */
const text = z.string().min(1);

// ── manifest.json ─────────────────────────────────────────────────────────────

export const manifestSchema = z.strictObject({
  schema_version: z.literal(SCHEMA_VERSIONS),
  channel: z.enum(CHANNELS),
  version: text,
  tag: text.nullable(),
  commit: z.string().regex(/^[0-9a-f]{40}$/, "expected a full commit hash"),
  commit_date: z.iso.datetime({ offset: true }),
});
export type Manifest = z.infer<typeof manifestSchema>;

// ── config.json ───────────────────────────────────────────────────────────────

export const configValueSchema = z.strictObject({
  value: text,
  description: z.string(),
});
export type ConfigValue = z.infer<typeof configValueSchema>;

export const configOptionSchema = z.strictObject({
  key: text,
  type: text,
  default: z.string().nullable(),
  description: z.string(),
  values: z.array(configValueSchema),
  deprecated: z.boolean(),
});
export type ConfigOptionV1 = z.infer<typeof configOptionSchema>;

export const configSectionSchema = z.strictObject({
  key: text,
  description: z.string(),
  options: z.array(configOptionSchema),
});
export type ConfigSectionV1 = z.infer<typeof configSectionSchema>;

/** `config.json` in a `schema_version` 1 bundle. */
export const configFileSchema = z.strictObject({
  sections: z.array(configSectionSchema),
});
export type ConfigFileV1 = z.infer<typeof configFileSchema>;

/** Where an option is set in freminal's Settings window: a tab, and a group within it. */
export const configSettingsPlaceSchema = z.strictObject({
  tab: text,
  group: text.nullable(),
});
export type ConfigSettingsPlace = z.infer<typeof configSettingsPlaceSchema>;

/** A release version as `config.json` writes it: `0.13.3`, no `v`, no suffix. */
const releaseVersion = z.string().regex(/^\d+\.\d+\.\d+$/, "expected a version X.Y.Z");

export const configOptionSchemaV2 = z.strictObject({
  ...configOptionSchema.shape,
  // Every place in the Settings window that sets the option; empty when
  // only the config file can.
  settings: z.array(configSettingsPlaceSchema),
  // The option's path in freminal's Home Manager module, or null when the
  // module has none.
  home_manager: text.nullable(),
  // The first release with the option.
  since: releaseVersion,
});
export type ConfigOptionV2 = z.infer<typeof configOptionSchemaV2>;

export const configSectionSchemaV2 = z.strictObject({
  ...configSectionSchema.shape,
  home_manager: text.nullable(),
  options: z.array(configOptionSchemaV2),
});
export type ConfigSectionV2 = z.infer<typeof configSectionSchemaV2>;

/** `config.json` in a `schema_version` 2 bundle. */
export const configFileSchemaV2 = z.strictObject({
  sections: z.array(configSectionSchemaV2),
});
export type ConfigFileV2 = z.infer<typeof configFileSchemaV2>;

/** `config.json` in either format. */
export type ConfigFile = ConfigFileV1 | ConfigFileV2;
export type ConfigSection = ConfigSectionV1 | ConfigSectionV2;
export type ConfigOption = ConfigOptionV1 | ConfigOptionV2;

/** The `config.json` schema for a bundle of `version`. */
export function configFileSchemaFor(version: SchemaVersion): z.ZodType<ConfigFile> {
  return version === 1 ? configFileSchema : configFileSchemaV2;
}

// ── cli.json ──────────────────────────────────────────────────────────────────

export const cliArgSchema = z.strictObject({
  long: text.nullable(),
  short: z.string().length(1).nullable(),
  value_name: text.nullable(),
  help: z.string(),
  default: z.string().nullable(),
  possible_values: z.array(z.string()),
});
export type CliArg = z.infer<typeof cliArgSchema>;

export const cliSchema = z.strictObject({
  name: text,
  about: z.string(),
  args: z.array(cliArgSchema),
});
export type Cli = z.infer<typeof cliSchema>;

// ── themes.json ───────────────────────────────────────────────────────────────

export const themeSchema = z.strictObject({
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "expected a lower-case slug"),
  name: text,
  default: z.boolean(),
  foreground: hexColour,
  background: hexColour,
  cursor: hexColour,
  cursor_text: hexColour,
  selection_bg: hexColour,
  selection_fg: hexColour,
  ansi: z.array(hexColour).length(16),
});
export type Theme = z.infer<typeof themeSchema>;

export const themesSchema = z.array(themeSchema);

// ── keybindings.json ──────────────────────────────────────────────────────────

export const keyComboSchema = z.strictObject({
  key: text,
  ctrl: z.boolean(),
  shift: z.boolean(),
  alt: z.boolean(),
});
export type KeyCombo = z.infer<typeof keyComboSchema>;

export const keybindingSchema = z.strictObject({
  action: text,
  label: text,
  description: z.string(),
  defaults: z.array(keyComboSchema),
});
export type Keybinding = z.infer<typeof keybindingSchema>;

export const keybindingsSchema = z.array(keybindingSchema);

// ── changelog.json ────────────────────────────────────────────────────────────

export const changelogEntrySchema = z.strictObject({
  kind: text,
  area: text,
  summary: text,
  details: z.string().nullable(),
  migration: z.string().nullable(),
  platforms: z.array(text),
  prs: z.array(z.int().positive()),
  issues: z.array(z.int().positive()),
  advisories: z.array(text),
});
export type ChangelogEntry = z.infer<typeof changelogEntrySchema>;

export const releasedVersionSchema = z.strictObject({
  version: text,
  date: z.iso.date(),
  highlights: z.string(),
  entries: z.array(changelogEntrySchema),
});
export type ReleasedVersion = z.infer<typeof releasedVersionSchema>;

export const changelogSchema = z.strictObject({
  released: z.array(releasedVersionSchema),
  unreleased: z.array(changelogEntrySchema),
});
export type Changelog = z.infer<typeof changelogSchema>;

// ── assets.json ───────────────────────────────────────────────────────────────

export const assetSchema = z.strictObject({
  name: text,
  size: z.int().nonnegative(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/, "expected a lower-case SHA-256"),
  url: z.url({ protocol: /^https$/ }),
});
export type Asset = z.infer<typeof assetSchema>;

export const assetsSchema = z.array(assetSchema);

// ── vt/sequences.json and vt/sources.json ─────────────────────────────────────

export const VT_STATUSES = ["done", "partial", "stub", "missing"] as const;
export type VtStatus = (typeof VT_STATUSES)[number];

export const VT_IMPORTANCES = ["low", "medium", "not-planned"] as const;
export type VtImportance = (typeof VT_IMPORTANCES)[number];

export const vtReferenceSchema = z.strictObject({
  source: text,
  page: text.nullable(),
  section: text.nullable(),
  anchor: text.nullable(),
});
export type VtReference = z.infer<typeof vtReferenceSchema>;

export const vtGapSchema = z.strictObject({
  importance: z.enum(VT_IMPORTANCES),
  planned: text.nullable(),
});
export type VtGap = z.infer<typeof vtGapSchema>;

export const vtSequenceSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "expected a lower-case id"),
  family: text,
  mnemonic: text.nullable(),
  name: text,
  syntax: text,
  status: z.enum(VT_STATUSES),
  summary: text,
  description: z.string().nullable(),
  example: z.string().nullable(),
  concepts: z.array(text),
  references: z.array(vtReferenceSchema),
  gap: vtGapSchema.nullable(),
  number: z.int().nonnegative().nullable(),
  codes: text.nullable(),
});
export type VtSequence = z.infer<typeof vtSequenceSchema>;

export const vtSequencesSchema = z.array(vtSequenceSchema);

export const VT_SOURCE_KINDS = ["specification", "de-facto", "freminal"] as const;

export const vtSourceSchema = z.strictObject({
  id: text,
  title: text,
  kind: z.enum(VT_SOURCE_KINDS),
  url: z.url({ protocol: /^https$/ }),
});
export type VtSource = z.infer<typeof vtSourceSchema>;

export const vtSourcesSchema = z.array(vtSourceSchema);

// ── docs/*.md front matter ────────────────────────────────────────────────────

/**
 * A documentation page's front matter. freminal's `site-data` checks a strict
 * subset of YAML (`xtask/src/site_data/docs.rs`); this is the same contract as
 * read by a real YAML parser.
 */
export const docFrontMatterSchema = z.strictObject({
  title: z.string().trim().min(1),
  // Characters, as freminal counts them, not UTF-16 code units.
  description: z
    .string()
    .min(1)
    .refine((value) => [...value].length <= 200, "at most 200 characters"),
  order: z.int().nonnegative(),
});
export type DocFrontMatter = z.infer<typeof docFrontMatterSchema>;
