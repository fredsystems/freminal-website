/**
 * The generated reference pages under each channel's docs root, as the docs
 * index lists them. Every channel with data builds all of them.
 */

export interface ReferencePage {
  /** The path below the docs root, such as `/config`. */
  path: string;
  title: string;
  description: string;
}

export const REFERENCE_PAGES: readonly ReferencePage[] = [
  {
    path: "/vt",
    title: "VT reference",
    description: "Every escape sequence, control code and mode, with how much freminal supports.",
  },
  {
    path: "/config",
    title: "Configuration reference",
    description: "Every option of config.toml, with its type, default and description.",
  },
  {
    path: "/keybindings",
    title: "Keybindings",
    description: "Every action with its default shortcuts, for Linux, Windows and macOS.",
  },
  {
    path: "/themes",
    title: "Themes",
    description: "Every built-in colour theme, drawn in its real palette.",
  },
  {
    path: "/cli",
    title: "Command line",
    description: "Every command-line option, with its help text.",
  },
];
