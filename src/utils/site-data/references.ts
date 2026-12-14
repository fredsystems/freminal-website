/**
 * The generated reference pages under each channel's docs root, as the docs
 * index lists them. Every channel with data builds all of them.
 */

export interface ReferencePage {
  /** The path below the docs root, such as `/reference/configuration`. */
  path: string;
  title: string;
  description: string;
}

export const REFERENCE_PAGES: readonly ReferencePage[] = [];
