import { Button } from "primereact/button";

interface Props {
  roundNumber: number;
  categoryName: string | null;
  answeredCount: number;
  questionCount: number;
  onStart: () => void;
}

/** Shown before the player's next question, so its clock only starts when they are ready. */
export function TurnStart({
  roundNumber,
  categoryName,
  answeredCount,
  questionCount,
  onStart,
}: Props) {
  const hasStarted = answeredCount > 0;
  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <h2 className="text-xl font-semibold">
        Round {roundNumber}
        {categoryName && `: ${categoryName}`}
      </h2>
      <p className="text-gray-600">
        {hasStarted
          ? `${answeredCount} of ${questionCount} questions answered.`
          : `${questionCount} questions are waiting for you.`}{" "}
        The clock starts when you press {hasStarted ? "Continue" : "Start"}.
      </p>
      <Button label={hasStarted ? "Continue" : "Start"} icon="pi pi-play" onClick={onStart} />
    </div>
  );
}
