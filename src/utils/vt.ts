/**
 * Presentation of freminal's escape-sequence reference (`vt/sequences.json`
 * and `vt/sources.json`): family and status names, grouping, counts, and
 * links into the sources.
 */

import type {
  VtImportance,
  VtReference,
  VtSequence,
  VtSource,
  VtStatus,
} from "./site-data/schemas";

/** Display names for the families freminal uses, in the order they are shown. */
const FAMILIES: ReadonlyArray<[family: string, label: string]> = [
  ["c0", "C0 control codes"],
  ["c1", "C1 control codes"],
  ["esc", "Escape sequences"],
  ["csi", "Control sequences (CSI)"],
  ["sgr", "Character attributes (SGR)"],
  ["ansi-mode", "ANSI modes"],
  ["dec-mode", "DEC private modes"],
  ["osc", "Operating system commands (OSC)"],
  ["dcs", "Device control strings (DCS)"],
  ["apc", "Application program commands (APC)"],
];

/** The heading for a family; an unknown family is shown by its id. */
export function familyLabel(family: string): string {
  return FAMILIES.find(([id]) => id === family)?.[1] ?? family.toUpperCase();
}

export const STATUS_LABELS: Record<VtStatus, string> = {
  done: "Supported",
  partial: "Partly supported",
  stub: "Recognised, no effect",
  missing: "Not supported",
};

export const IMPORTANCE_LABELS: Record<VtImportance, string> = {
  low: "Low",
  medium: "Medium",
  "not-planned": "Not planned",
};

/** One family's sequences, for the overview and the full table. */
export interface FamilyGroup {
  family: string;
  label: string;
  sequences: VtSequence[];
}

/**
 * Groups sequences by family, families in the fixed order above (unknown
 * families after them, alphabetically), and sequences in natural id order, so
 * `sgr-2` comes before `sgr-10`.
 */
export function groupByFamily(sequences: readonly VtSequence[]): FamilyGroup[] {
  const groups = new Map<string, VtSequence[]>();
  for (const sequence of sequences) {
    const group = groups.get(sequence.family) ?? [];
    group.push(sequence);
    groups.set(sequence.family, group);
  }

  const rank = (family: string): number => {
    const index = FAMILIES.findIndex(([id]) => id === family);
    return index === -1 ? FAMILIES.length : index;
  };

  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([family, members]) => ({
      family,
      label: familyLabel(family),
      sequences: [...members].sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true })),
    }));
}

/** How many sequences have each status. */
export function statusCounts(sequences: readonly VtSequence[]): Record<VtStatus, number> {
  const counts: Record<VtStatus, number> = { done: 0, partial: 0, stub: 0, missing: 0 };
  for (const sequence of sequences) {
    counts[sequence.status]++;
  }
  return counts;
}

/** The heading of a sequence's page: `CUP: Cursor Position`, or the name alone. */
export function sequenceTitle(sequence: VtSequence): string {
  return sequence.mnemonic === null ? sequence.name : `${sequence.mnemonic}: ${sequence.name}`;
}

/** A reference to a source, ready to link. */
export interface ResolvedReference {
  /** The source's title. */
  title: string;
  /** Where in the source: a page, `§7.2.15` or an anchor; `null` for the whole document. */
  detail: string | null;
  href: string;
}

/**
 * Resolves a reference against `vt/sources.json`, as freminal's own reference
 * renderer does: the target is the source's URL joined with the page, with
 * the anchor appended when there is no section number. Parentheses in an
 * anchor are percent-encoded, which some Markdown and HTML tools otherwise
 * mangle. Returns `null` for an unknown source (the loader refuses those).
 */
export function resolveReference(
  reference: VtReference,
  sources: readonly VtSource[],
): ResolvedReference | null {
  const source = sources.find((candidate) => candidate.id === reference.source);
  if (source === undefined) {
    return null;
  }

  const anchor = reference.anchor?.replace(/^#+/, "") ?? null;
  const page = reference.page?.replace(/\.html$/, "") ?? null;

  let href = source.url + (reference.page ?? "");
  if (reference.section === null && anchor !== null) {
    href += `#${anchor.replaceAll("(", "%28").replaceAll(")", "%29")}`;
  }

  const details = [
    ...(page === null ? [] : [page]),
    ...(reference.section === null ? [] : [`§${reference.section}`]),
    ...(reference.section === null && anchor !== null ? [`#${anchor}`] : []),
  ];

  return { title: source.title, detail: details.length === 0 ? null : details.join(" "), href };
}
