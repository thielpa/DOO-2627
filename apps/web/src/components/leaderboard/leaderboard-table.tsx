import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "primereact/skeleton";
import { api, unwrap } from "../../lib/api";
import { LoadError } from "../load-error";

export function LeaderboardTable({ playerId }: { playerId: string }) {
  const leaderboard = useQuery({
    queryKey: ["leaderboard"],
    queryFn: () => unwrap(api.api.leaderboard.$get()),
  });

  if (leaderboard.isPending) {
    return (
      <div role="status" aria-label="Loading leaderboard" className="flex flex-col gap-2">
        <Skeleton height="2.5rem" />
        <Skeleton height="2.5rem" />
      </div>
    );
  }
  if (leaderboard.isError) {
    return <LoadError error={leaderboard.error} onRetry={() => leaderboard.refetch()} />;
  }

  const { top, me } = leaderboard.data;
  if (top.length === 0) {
    return (
      <p className="text-gray-500">Nobody has points yet. Play a match to get on the board!</p>
    );
  }
  const meInTop = top.some((entry) => entry.playerId === playerId);
  return (
    <div className="flex flex-col gap-4">
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-gray-200 text-sm text-gray-500">
            <th className="py-2 pr-4">Rank</th>
            <th className="py-2 pr-4">Player</th>
            <th className="py-2 text-right">Points</th>
          </tr>
        </thead>
        <tbody>
          {top.map((entry) => (
            <tr
              key={entry.playerId}
              aria-current={entry.playerId === playerId ? "true" : undefined}
              className={
                entry.playerId === playerId
                  ? "bg-indigo-50 font-semibold text-indigo-800"
                  : "border-b border-gray-100"
              }
            >
              <td className="py-2 pr-4">{entry.rank}</td>
              <td className="py-2 pr-4">{entry.username}</td>
              <td className="py-2 text-right">{entry.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {me && !meInTop && (
        <p className="rounded bg-indigo-50 p-3 text-indigo-800">
          Your rank: <strong>{me.rank}</strong> with <strong>{me.points}</strong> points
        </p>
      )}
      {!me && <p className="text-gray-500">You have no points yet, so you are not ranked.</p>}
    </div>
  );
}
