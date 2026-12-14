import { describe, expect, it } from "vitest";
import { ctrlForm, macForm, macFormSpoken } from "../keys";

const combo = (key: string, ctrl: boolean, shift: boolean, alt: boolean) => ({
  key,
  ctrl,
  shift,
  alt,
});

describe("key combinations", () => {
  it("are written Ctrl+Shift+Alt+key on Linux and Windows", () => {
    expect(ctrlForm(combo("T", true, true, false))).toBe("Ctrl+Shift+T");
    expect(ctrlForm(combo("Left", true, true, true))).toBe("Ctrl+Shift+Alt+Left");
    expect(ctrlForm(combo("F11", false, false, false))).toBe("F11");
  });

  it("map Ctrl to ⌘, Alt to ⌥ and Shift to ⇧ on macOS, in freminal's order", () => {
    expect(macForm(combo("T", true, true, false))).toBe("⌘⇧T");
    expect(macForm(combo("Left", true, true, true))).toBe("⌘⌥⇧Left");
    expect(macForm(combo("Tab", true, false, false))).toBe("⌘Tab");
  });

  it("spell the macOS form out for screen readers", () => {
    expect(macFormSpoken(combo("T", true, true, true))).toBe("Command Option Shift T");
  });
});
