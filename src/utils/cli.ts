/**
 * How the command-line reference writes freminal's arguments, following
 * clap's own `--help` conventions.
 */

import type { Cli, CliArg } from "./site-data/schemas";

/**
 * An argument as `--help` writes it: `-s, --long <VALUE>`, `--flag`,
 * `-e <COMMAND>`, or `<COMMAND>` for a positional argument.
 */
export function argSignature(arg: CliArg): string {
  const value = arg.value_name === null ? null : `<${arg.value_name}>`;
  const names = [
    ...(arg.short === null ? [] : [`-${arg.short}`]),
    ...(arg.long === null ? [] : [`--${arg.long}`]),
  ].join(", ");

  if (names === "") {
    return value ?? "";
  }
  return value === null ? names : `${names} ${value}`;
}

/** Whether an argument is positional: it has no name to type. */
export function isPositional(arg: CliArg): boolean {
  return arg.long === null && arg.short === null;
}

/** The usage line: `freminal [OPTIONS] [COMMAND]...` in clap's style. */
export function usageLine(cli: Cli): string {
  const options = cli.args.some((arg) => !isPositional(arg)) ? " [OPTIONS]" : "";
  const positionals = cli.args
    .filter(isPositional)
    .map((arg) => ` [${arg.value_name ?? "ARG"}]...`)
    .join("");
  return `${cli.name}${options}${positionals}`;
}

/** An HTML id for an argument, from its first name. */
export function argAnchor(arg: CliArg): string {
  const name = arg.long ?? arg.short ?? arg.value_name ?? "argument";
  return `arg-${name.toLowerCase().replace(/[^a-z0-9-]/g, "-")}`;
}
