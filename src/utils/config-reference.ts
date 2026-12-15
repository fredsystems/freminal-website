/**
 * Small transforms for the configuration reference page.
 */

import type { ConfigOption } from "./site-data/schemas";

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
