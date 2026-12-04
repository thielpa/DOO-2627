import { createFileRoute } from "@tanstack/react-router";
import { LeaderboardTable } from "../components/leaderboard/leaderboard-table";

export const Route = createFileRoute("/leaderboard")({
  component: LeaderboardPage,
});

function LeaderboardPage() {
  const { player } = Route.useRouteContext();
  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-3xl font-bold">Leaderboard</h1>
      {player && <LeaderboardTable playerId={player.id} />}
    </section>
  );
}
