/**
 * Small transforms for the configuration reference page.
 */

import type { Changelog, ConfigOption, ConfigSection } from "./site-data/schemas";

/** The HTML id of an option: `font-size` for `size` in `[font]`. */
export function optionAnchor(section: string, key: string): string {
  return `${section}-${key}`.replace(/[^A-Za-z0-9_-]/g, "-");
}

/**
 * The option as it would be written in `config.toml` with its default value,
 * such as `size = 12.0`, or `null` for an option that is unset by default.
 */
export function defaultLine(option: ConfigOption): string | null {
  return option.default === null ? null : `${option.key} = ${option.default}`;
}

/** How many options a set of sections has, for the page's lede. */
export function optionCount(sections: ReadonlyArray<{ options: readonly unknown[] }>): number {
  return sections.reduce((total, section) => total + section.options.length, 0);
}

/** The versions a channel's changelog lists as released. */
export function releasedVersions(changelog: Changelog): ReadonlySet<string> {
  return new Set(changelog.released.map((release) => release.version));
}

/** Where an option came from and where else it can be set (bundle `schema_version` 2). */
export interface OptionProvenance {
  /** The first release with the option, and whether that release is out yet. */
  since: { version: string; released: boolean };
  /**
   * Each place in the Settings window that sets the option, as the trail a
   * reader follows: `["Settings", tab]` or `["Settings", tab, group]`. Empty
   * when only the config file sets it.
   */
  settings: string[][];
  /** The option's path in the Home Manager module, or `null` when it has none. */
  homeManager: string | null;
}

/**
 * An option's provenance, or `null` for an option from a `schema_version` 1
 * bundle, which does not carry it: the page then shows nothing rather than
 * guessing. A `since` version missing from `released` is a release still to
 * come, available only in nightly builds.
 */
export function optionProvenance(
  option: ConfigOption,
  released: ReadonlySet<string>,
): OptionProvenance | null {
  if (!("since" in option)) {
    return null;
  }
  return {
    since: { version: option.since, released: released.has(option.since) },
    settings: option.settings.map((place) =>
      place.group === null ? ["Settings", place.tab] : ["Settings", place.tab, place.group],
    ),
    homeManager: option.home_manager,
  };
}

/** A section's path in the Home Manager module, or `null` (always for version 1 data). */
export function sectionHomeManager(section: ConfigSection): string | null {
  return "home_manager" in section ? section.home_manager : null;
}
