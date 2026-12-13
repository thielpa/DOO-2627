import { describe, expect, it } from "bun:test";
import { PlayerAnswer } from "../../src/domain";

const withAccuracy = (accuracy: number) =>
  new PlayerAnswer("p1", "q1", { kind: "TEXT_ENTRY", text: "die Rechnug" }, 1_000, accuracy);

describe("PlayerAnswer", () => {
  it("names the verdict from the accuracy", () => {
    expect(withAccuracy(1).verdict).toBe("CORRECT");
    expect(withAccuracy(0.91).verdict).toBe("ALMOST");
    expect(withAccuracy(0).verdict).toBe("WRONG");
  });

  it("counts an almost correct answer as correct until there are partial points", () => {
    expect(withAccuracy(0.91).isCorrect).toBe(true);
    expect(withAccuracy(0).isCorrect).toBe(false);
  });
});
