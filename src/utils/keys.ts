/**
 * Writes freminal's structured key combinations for people.
 *
 * freminal stores a shortcut as a key plus Ctrl, Shift and Alt flags. On
 * Linux and Windows it shows them as `Ctrl+Shift+T`; on macOS, Ctrl in a
 * binding is the Command key, and it shows `⌘⇧T`. Both forms follow
 * freminal's own `KeyCombo` display (`freminal-common/src/keybindings.rs`):
 * modifiers in the order Ctrl, Shift, Alt for the text form and ⌘, ⌥, ⇧ for
 * the symbols, then the key name exactly as the configuration file writes it.
 */

import type { KeyCombo } from "./site-data/schemas";

/** The Linux and Windows form, such as `Ctrl+Shift+T`. */
export function ctrlForm(combo: KeyCombo): string {
  return [
    ...(combo.ctrl ? ["Ctrl"] : []),
    ...(combo.shift ? ["Shift"] : []),
    ...(combo.alt ? ["Alt"] : []),
    combo.key,
  ].join("+");
}

/** The macOS form, such as `⌘⇧T`: Ctrl → ⌘, Alt → ⌥, Shift → ⇧. */
export function macForm(combo: KeyCombo): string {
  return `${combo.ctrl ? "⌘" : ""}${combo.alt ? "⌥" : ""}${combo.shift ? "⇧" : ""}${combo.key}`;
}

/**
 * The macOS form spelt out, for screen readers, which read the symbols
 * inconsistently: `Command Shift T`.
 */
export function macFormSpoken(combo: KeyCombo): string {
  return [
    ...(combo.ctrl ? ["Command"] : []),
    ...(combo.alt ? ["Option"] : []),
    ...(combo.shift ? ["Shift"] : []),
    combo.key,
  ].join(" ");
}
