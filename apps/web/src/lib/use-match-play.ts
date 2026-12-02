import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Feedback } from "../components/match/answer-feedback";
import type { RoundPosition } from "../components/match/round-progress";
import { api, type QuestionView, unwrap } from "./api";

/** Server state and actions for playing one match. */
export function useMatchPlay(matchId: string) {
  const matchParam = { id: matchId };
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const match = useQuery({
    queryKey: ["match", matchId],
    queryFn: () => unwrap(api.api.matches[":id"].$get({ param: matchParam })),
    // Poll often while waiting for the opponent; during your own turn only to notice an expiry.
    refetchInterval: (query) => {
      const data = query.state.data;
      if (data?.status !== "STARTED") return false;
      return data.isYourTurn ? 60_000 : 3000;
    },
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["match", matchId] });

  const [startedRound, setStartedRound] = useState<number | null>(null);
  const current = match.data?.current;
  const needsStart =
    Boolean(current?.hasQuestionToAnswer) &&
    !current?.isQuestionShown &&
    current?.roundNumber !== startedRound;

  // Showing the question starts its clock on the server. Repeating the request returns the same
  // question, so it is safe as a query; it is removed after answering to fetch the next one.
  const questionKey = ["match", matchId, "question"];
  const question = useQuery({
    queryKey: questionKey,
    queryFn: () => unwrap(api.api.matches[":id"].questions.next.$post({ param: matchParam })),
    enabled: Boolean(current?.hasQuestionToAnswer) && !needsStart && !feedback,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
    // A rejection (e.g. the deadline passed) will not change by retrying.
    retry: false,
  });

  const chooseCategory = useMutation({
    mutationFn: (categoryId: string) =>
      unwrap(api.api.matches[":id"].category.$post({ param: matchParam, json: { categoryId } })),
    onSuccess: () => {
      setStartedRound(current?.roundNumber ?? null);
      refresh();
    },
    // The match may have changed meanwhile (e.g. expired); show its current state.
    onError: refresh,
  });
  const answer = useMutation({
    mutationFn: (input: {
      question: QuestionView;
      optionId: string | null;
      position: RoundPosition;
    }) =>
      unwrap(
        api.api.matches[":id"].answers.$post({
          param: matchParam,
          json: { questionId: input.question.id, optionId: input.optionId },
        }),
      ),
    onSuccess: (result, input) => {
      setFeedback({
        question: input.question,
        chosenOptionId: input.optionId,
        position: input.position,
        ...result,
      });
      queryClient.removeQueries({ queryKey: questionKey });
      refresh();
    },
    onError: refresh,
  });

  return {
    match,
    question,
    feedback,
    clearFeedback: () => setFeedback(null),
    needsStart,
    start: () => setStartedRound(current?.roundNumber ?? null),
    chooseCategory,
    answer,
    error: chooseCategory.error ?? answer.error ?? question.error,
    /** Clears the error and loads the match (and the failed question, if any) again. */
    retry: () => {
      chooseCategory.reset();
      answer.reset();
      if (question.isError) question.refetch();
      refresh();
    },
  };
}
