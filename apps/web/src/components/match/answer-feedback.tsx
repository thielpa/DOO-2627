import { Button } from "primereact/button";
import { Card } from "primereact/card";
import type { Answer, AnswerResult, QuestionView } from "../../lib/api";
import { type RoundPosition, RoundProgress } from "./round-progress";

export interface Feedback extends AnswerResult {
  question: QuestionView;
  position: RoundPosition;
}

const VERDICT_COLOR: Record<AnswerResult["verdict"], string> = {
  CORRECT: "text-green-700",
  ALMOST: "text-amber-700",
  WRONG: "text-red-700",
};

function headlineOf({ verdict, given }: Feedback): string {
  if (verdict === "CORRECT") return "Correct!";
  if (verdict === "ALMOST") return "Almost, still counts";
  return given ? "Wrong" : "Time is up";
}

function optionStyle(optionId: string, correctId: string, chosenId: string | null): string {
  if (optionId === correctId) return "border-green-600 bg-green-50";
  if (optionId === chosenId) return "border-red-600 bg-red-50";
  return "border-gray-200";
}

function textOf(answer: Answer | null): string {
  switch (answer?.kind) {
    case undefined:
      return "—";
    case "MULTIPLE_CHOICE":
      return answer.optionId;
    case "TEXT_ENTRY":
      return answer.text;
    case "WORD_ORDER":
      return answer.words.join(" ");
  }
}

export function AnswerFeedback({ feedback, onNext }: { feedback: Feedback; onNext: () => void }) {
  const { question, given, verdict, solution, position } = feedback;
  const isLastOfRound = position.questionNumber >= position.questionCount;

  return (
    <Card title={question.text}>
      <RoundProgress position={position} isAnswered />
      <p className={`mb-4 text-lg font-semibold ${VERDICT_COLOR[verdict]}`}>
        {headlineOf(feedback)}
      </p>
      {question.kind === "MULTIPLE_CHOICE" && solution.kind === "MULTIPLE_CHOICE" ? (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {question.options.map((option) => (
            <li
              key={option.id}
              className={`rounded border-2 p-2 text-center ${optionStyle(
                option.id,
                solution.optionId,
                given?.kind === "MULTIPLE_CHOICE" ? given.optionId : null,
              )}`}
            >
              {option.text}
            </li>
          ))}
        </ul>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-gray-600">Your answer</dt>
          <dd className={VERDICT_COLOR[verdict]}>{textOf(given)}</dd>
          <dt className="text-gray-600">Correct answer</dt>
          <dd className="font-semibold text-green-700">{textOf(solution)}</dd>
        </dl>
      )}
      <Button
        label={isLastOfRound ? "Continue" : "Next question"}
        icon="pi pi-arrow-right"
        iconPos="right"
        className="mt-4"
        onClick={onNext}
      />
    </Card>
  );
}
