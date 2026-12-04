import { AllOf, AnyOf, Badge, CorrectAnswers, PlayMatches, WinMatches } from "../../domain";

// Fixed IDs, so seeding again recognises the badges that exist already.
export const FIRST_WIN_ID = "62a6751b-9346-4ef2-a5bf-8319d4cedff0";
export const QUIZ_BRAIN_ID = "ec7bdc94-91b3-4b9e-8bb2-7dc7352732ab";
export const ALLROUNDER_ID = "9304a07d-5cb7-4609-9e39-46853fcf36fd";
export const BUSY_OR_BRILLIANT_ID = "83106b52-7979-4d5a-9ec1-0856ae7196b8";

/** The badges every installation has; there is no admin action to add more. */
export const badgesToSeed: readonly Badge[] = [
  new Badge(FIRST_WIN_ID, "First win", "pi pi-trophy", new WinMatches(1)),
  new Badge(QUIZ_BRAIN_ID, "Quiz brain", "pi pi-lightbulb", new CorrectAnswers(20)),
  new Badge(
    ALLROUNDER_ID,
    "Allrounder",
    "pi pi-star",
    new AllOf(new WinMatches(5), new CorrectAnswers(50)),
  ),
  new Badge(
    BUSY_OR_BRILLIANT_ID,
    "Busy or brilliant",
    "pi pi-bolt",
    new AnyOf(new PlayMatches(10), new CorrectAnswers(30)),
  ),
];
