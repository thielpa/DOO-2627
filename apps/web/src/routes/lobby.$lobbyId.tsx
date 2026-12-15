import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Button } from "primereact/button";
import { Message } from "primereact/message";
import { ProgressSpinner } from "primereact/progressspinner";
import { useEffect } from "react";
import { api, unwrap } from "../lib/api";

export const Route = createFileRoute("/lobby/$lobbyId")({
  component: LobbyPage,
});

function LobbyPage() {
  const { lobbyId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const lobbyKey = ["lobby", lobbyId];
  const lobby = useQuery({
    queryKey: lobbyKey,
    queryFn: () => unwrap(api.api.matchmaking.lobbies[":id"].$get({ param: { id: lobbyId } })),
    refetchInterval: (query) =>
      !query.state.data || query.state.data.status === "SEARCHING" ? 2000 : false,
  });
  const cancel = useMutation({
    mutationFn: () =>
      unwrap(api.api.matchmaking.lobbies[":id"].cancel.$post({ param: { id: lobbyId } })),
    onSuccess: () => navigate({ to: "/", replace: true }),
    // An opponent may have joined meanwhile: the lobby then leads to the match.
    onError: () => queryClient.invalidateQueries({ queryKey: lobbyKey }),
  });
  const matchId = lobby.data?.matchId;

  useEffect(() => {
    if (matchId) navigate({ to: "/matches/$matchId", params: { matchId }, replace: true });
  }, [matchId, navigate]);

  return (
    <section className="flex flex-col items-center gap-4 py-12 text-center">
      {lobby.isError ? (
        <Message severity="error" text={lobby.error.message} />
      ) : lobby.data?.status === "CANCELLED" ? (
        <p className="text-lg">This search was cancelled.</p>
      ) : (
        <>
          <ProgressSpinner style={{ width: "3rem", height: "3rem" }} />
          <p className="text-lg">Searching for an opponent…</p>
          <p className="text-sm text-gray-500">
            You can leave this page; the match will show up in your list.
          </p>
          <Button
            label="Cancel search"
            severity="secondary"
            outlined
            loading={cancel.isPending}
            onClick={() => cancel.mutate()}
          />
          {cancel.isError && <Message severity="error" text={cancel.error.message} />}
        </>
      )}
      <Link to="/" className="text-indigo-600 underline">
        Back to my matches
      </Link>
    </section>
  );
}
