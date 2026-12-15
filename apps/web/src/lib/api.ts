import type { AppType } from "@languageduel/api";
import { type ClientResponse, hc, type InferResponseType } from "hono/client";

export const api = hc<AppType>("/", {
  init: { credentials: "include" },
});

export type MatchView = InferResponseType<(typeof api.api.matches)[":id"]["$get"], 200>;
export type MatchSummary = InferResponseType<typeof api.api.matches.$get, 200>[number];
export type QuestionView = InferResponseType<
  (typeof api.api.matches)[":id"]["questions"]["next"]["$post"],
  200
>;
export type AnswerResult = InferResponseType<
  (typeof api.api.matches)[":id"]["answers"]["$post"],
  200
>;
export type Answer = AnswerResult["solution"];
// Without the tag, because the question already knows its kind.
export type AnswerFields = Answer extends infer A
  ? A extends unknown
    ? Omit<A, "kind">
    : never
  : never;

export type MyBadges = InferResponseType<typeof api.api.me.badges.$get, 200>;
export type Leaderboard = InferResponseType<typeof api.api.leaderboard.$get, 200>;
export type PlayerLanguage = InferResponseType<typeof api.api.me.language.$get, 200>;

export async function unwrap<T>(request: Promise<ClientResponse<T>>): Promise<T> {
  const response = await request;
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Request failed with status ${response.status}`);
  }
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}
