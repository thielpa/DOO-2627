import { createFileRoute } from "@tanstack/react-router";
import { BadgeList } from "../components/badges/badge-list";

export const Route = createFileRoute("/badges")({
  component: BadgesPage,
});

function BadgesPage() {
  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-3xl font-bold">Badges</h1>
      <BadgeList />
    </section>
  );
}
