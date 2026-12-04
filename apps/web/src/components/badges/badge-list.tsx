import { useQuery } from "@tanstack/react-query";
import { ProgressBar } from "primereact/progressbar";
import { Skeleton } from "primereact/skeleton";
import { api, type MyBadges, unwrap } from "../../lib/api";
import { LoadError } from "../load-error";

type EarnedBadge = MyBadges["earned"][number];
type LockedBadge = MyBadges["locked"][number];

export function BadgeList() {
  const badges = useQuery({
    queryKey: ["badges"],
    queryFn: () => unwrap(api.api.me.badges.$get()),
  });

  if (badges.isPending) {
    return (
      <div role="status" aria-label="Loading badges" className="flex flex-col gap-2">
        <Skeleton height="4rem" />
        <Skeleton height="4rem" />
      </div>
    );
  }
  if (badges.isError) {
    return <LoadError error={badges.error} onRetry={() => badges.refetch()} />;
  }

  const { earned, locked } = badges.data;
  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Earned ({earned.length})</h2>
        {earned.length === 0 ? (
          <p className="text-gray-500">No badges yet. Win a match to get your first one!</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {earned.map((badge) => (
              <EarnedBadgeCard key={badge.id} badge={badge} />
            ))}
          </ul>
        )}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Locked ({locked.length})</h2>
        {locked.length === 0 ? (
          <p className="text-gray-500">You have earned every badge.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {locked.map((badge) => (
              <LockedBadgeCard key={badge.id} badge={badge} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function EarnedBadgeCard({ badge }: { badge: EarnedBadge }) {
  return (
    <li
      aria-label={`${badge.name}, earned`}
      className="flex items-center gap-4 rounded border border-amber-300 bg-amber-50 p-4"
    >
      <i className={`${badge.logo} text-3xl text-amber-600`} aria-hidden="true" />
      <div className="flex flex-col">
        <span className="font-semibold">{badge.name}</span>
        <span className="text-sm text-gray-600">{badge.description}</span>
        <span className="text-xs text-gray-500">
          Earned on {new Date(badge.earnedAt).toLocaleDateString()}
        </span>
      </div>
    </li>
  );
}

function LockedBadgeCard({ badge }: { badge: LockedBadge }) {
  const percent = Math.round(badge.progress * 100);
  return (
    <li
      aria-label={`${badge.name}, locked`}
      className="flex items-center gap-4 rounded border border-gray-200 bg-gray-50 p-4 text-gray-500"
    >
      <i className={`${badge.logo} text-3xl grayscale opacity-60`} aria-hidden="true" />
      <div className="flex flex-1 flex-col gap-1">
        <span className="font-semibold">{badge.name}</span>
        <span className="text-sm">{badge.description}</span>
        <ProgressBar value={percent} aria-label={`${badge.name} progress`} />
      </div>
    </li>
  );
}
