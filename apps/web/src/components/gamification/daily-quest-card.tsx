import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "primereact/button";
import { Message } from "primereact/message";
import { Skeleton } from "primereact/skeleton";
import { api, unwrap } from "../../lib/api";
import { LoadError } from "../load-error";

export const dailyQuestQueryKey = ["daily-quest"] as const;

export function DailyQuestCard() {
  const queryClient = useQueryClient();
  const quests = useQuery({
    queryKey: dailyQuestQueryKey,
    queryFn: () => unwrap(api.api.me["daily-quest"].$get()),
  });
  const leaderboard = useQuery({
    queryKey: ["leaderboard"],
    queryFn: () => unwrap(api.api.leaderboard.$get()),
  });
  const claim = useMutation({
    mutationFn: (id: string) =>
      unwrap(api.api.quests[":id"].claim.$post({ param: { id } })),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: dailyQuestQueryKey }),
        queryClient.invalidateQueries({ queryKey: ["leaderboard"] }),
      ]);
    },
  });

  return (
    <section className="rounded-lg border border-indigo-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-semibold">Daily quests</h2>
        {leaderboard.isSuccess && (
          <p aria-live="polite" className="text-sm text-gray-600">
            Your points: {leaderboard.data.me?.points ?? 0}
          </p>
        )}
      </div>

      {quests.isPending ? (
        <div role="status" aria-label="Loading daily quests" className="flex flex-col gap-3">
          <Skeleton height="4rem" />
          <Skeleton height="4rem" />
          <Skeleton height="4rem" />
        </div>
      ) : quests.isError ? (
        <LoadError error={quests.error} onRetry={() => void quests.refetch()} />
      ) : quests.data.quests.length === 0 ? (
        <p className="text-gray-500">There are no daily quests available today.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {quests.data.quests.map((quest) => (
            <li key={quest.id} className="rounded border border-gray-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-medium">{quest.name}</h3>
                <span className="text-sm text-amber-700">{quest.rewardPoints} points</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-gray-600">
                <span>
                  Progress: {Math.min(quest.progress, quest.target)} / {quest.target}
                </span>
                <span>{statusLabel(quest.status)}</span>
              </div>
              <progress
                className="mt-2 h-2 w-full accent-indigo-600"
                max={quest.target}
                value={Math.min(quest.progress, quest.target)}
                aria-label={`${quest.name} progress`}
              />
              {quest.status === "COMPLETED" && (
                <Button
                  label="Claim"
                  icon="pi pi-star"
                  size="small"
                  className="mt-3"
                  loading={claim.isPending && claim.variables === quest.id}
                  disabled={claim.isPending}
                  onClick={() => claim.mutate(quest.id)}
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {claim.isSuccess && (
        <Message
          severity="success"
          className="mt-3"
          text={`Reward claimed: +${claim.data.pointsAwarded} points.`}
        />
      )}
      {claim.isError && <Message severity="error" className="mt-3" text={claim.error.message} />}
      {leaderboard.isError && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-sm text-gray-600">Your points could not be refreshed.</span>
          <Button
            label="Retry points"
            size="small"
            text
            onClick={() => void leaderboard.refetch()}
          />
        </div>
      )}
    </section>
  );
}

function statusLabel(status: "IN_PROGRESS" | "COMPLETED" | "CLAIMED"): string {
  switch (status) {
    case "IN_PROGRESS":
      return "In progress";
    case "COMPLETED":
      return "Completed";
    case "CLAIMED":
      return "Claimed";
  }
}
