import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { api, type MatchSummary, unwrap } from "../../lib/api";

type Result = NonNullable<MatchSummary["result"]>;

const resultText: Record<Result, string> = {
  WON: "You won! 🎉",
  LOST: "You lost.",
  DRAW: "It's a draw.",
  NO_WINNER: "The match expired.",
};

/** Why an expired match ended as it did. */
const expiryReason: Partial<Record<Result, string>> = {
  WON: "Your opponent did not play in time.",
  LOST: "You did not play in time.",
  NO_WINNER: "Nobody answered a question before the deadline, so there is no winner.",
};

interface Props {
  matchId: string;
  status: MatchSummary["status"];
  result: Result;
}

export function MatchResult({ matchId, status, result }: Props) {
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <p className="text-2xl font-bold">{resultText[result]}</p>
      <EarnedPoints matchId={matchId} />
      {status === "EXPIRED" && (
        <p className="text-gray-600">
          <i className="pi pi-hourglass mr-2" />
          {expiryReason[result]}
        </p>
      )}
      <Link to="/" className="text-indigo-600 underline">
        Play again
      </Link>
    </div>
  );
}

function EarnedPoints({ matchId }: { matchId: string }) {
  const points = useQuery({
    queryKey: ["match", matchId, "points"],
    queryFn: () => unwrap(api.api.matches[":id"].points.$get({ param: { id: matchId } })),
  });
  if (points.data?.points == null) return null;
  return (
    <p className="text-lg font-semibold text-indigo-700">
      <i className="pi pi-star-fill mr-2" />+{points.data.points} points
    </p>
  );
}
