import { describe, expect, it } from "bun:test";
import { DomainError, MAX_TEXT_LENGTH, TextEntry } from "../../../src/domain";

const accuracy = (accepted: string[], text: string) =>
  new TextEntry(accepted).accuracy({ kind: "TEXT_ENTRY", text });

describe("TextEntry", () => {
  it.each([
    ["schön", "schön", 1],
    ["schön", "Schoen", 1],
    ["schön", "schon", 1],
    ["Grüße", "Gruesse", 1],
    ["Grüße", "Grusse", 1],
    ["blue", "blu", 0.75],
    ["schön", "SCHÖN!", 1],
    ["Café", "cafe", 1],
    ["die Rechnung", "  die   rechnung ", 1],
    ["die Rechnung", "die Rechnug", 0.91],
    ["Brot", "Brott", 0.75],
    ["Rad", "Rat", 0],
    ["der Tisch", "den Tisch", 0],
    ["die Rechnung", "die Rchnug", 0],
    ["die Rechnung", "Rechnung", 0],
    ["die Rechnung", "", 0],
    ["Grüße", "Grüsse", 1],
    ["¿Dónde está la estación?", "donde esta la estacion", 1],
    ["Mañana", "manana", 1],
    ["Café crème", "cafe creme", 1],
    ["schön", "scho\u0308n", 1],
    ["I’d like", "I'd like", 1],
    ["Rechnung", "Rechnugn", 0],
  ])("measures %p typed as %p as %p", (solution, typed, expected) => {
    expect(accuracy([solution], typed)).toBe(expected);
  });

  it("only allows a typo from 4 letters on", () => {
    expect(accuracy(["Bus"], "Bis")).toBe(0);
    expect(accuracy(["Bahn"], "Bahm")).toBe(0.75);
  });

  it("takes the best of all accepted spellings", () => {
    expect(accuracy(["die Fahrkarte", "das Ticket"], "das Tiket")).toBe(0.89);
    expect(accuracy(["die Fahrkarte", "das Ticket"], "das Ticket")).toBe(1);
  });

  it("reads the typed text from a request", () => {
    const kind = new TextEntry(["Brot"]);

    expect(kind.readAnswer({ text: "Brot" })).toEqual({ kind: "TEXT_ENTRY", text: "Brot" });
    expect(() => kind.readAnswer({})).toThrow(DomainError);
    expect(() => kind.readAnswer({ text: "a".repeat(MAX_TEXT_LENGTH + 1) })).toThrow(DomainError);
  });

  it("shows nothing before answering and the first spelling as solution", () => {
    const kind = new TextEntry(["die Fahrkarte", "das Ticket"]);

    expect(kind.view()).toEqual({ kind: "TEXT_ENTRY" });
    expect(kind.solution()).toEqual({ kind: "TEXT_ENTRY", text: "die Fahrkarte" });
  });

  it("needs at least one non-blank spelling", () => {
    expect(() => new TextEntry([])).toThrow(DomainError);
    expect(() => new TextEntry([" ? "])).toThrow(DomainError);
  });
});
