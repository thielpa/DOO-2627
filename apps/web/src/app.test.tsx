import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { MatchSummary, MatchView, MyBadges } from "./lib/api";
import { createAppRouter } from "./router";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

type Handler = (init?: RequestInit) => unknown;

/** Stubs fetch with responses per "METHOD /path" and records the requests. */
function stubApi(routes: Record<string, Handler>) {
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), "http://localhost").pathname;
    const handler = routes[`${init?.method ?? "GET"} ${path}`];
    if (handler) {
      const value = handler(init);
      return value instanceof Response ? value : Response.json(value);
    }
    if ((init?.method ?? "GET") === "GET" && path === "/auth/me") {
      return Response.json({ id: "player-1", username: "alice" });
    }
    if ((init?.method ?? "GET") === "GET" && path === "/api/me/language") {
      return Response.json({ language: "DE" });
    }
    if ((init?.method ?? "GET") === "GET" && path === "/api/matches") return Response.json([]);
    if ((init?.method ?? "GET") === "GET" && path === "/api/friend-challenges") {
      return Response.json({ incoming: [], outgoing: [] });
    }
    if ((init?.method ?? "GET") === "GET" && path === "/api/me/daily-quest") {
      return Response.json({ validOn: "2026-12-04", quests: [] });
    }
    if ((init?.method ?? "GET") === "GET" && path === "/api/leaderboard") {
      return Response.json({ top: [], me: null });
    }
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function renderAt(path: string, authenticated = true) {
  if (authenticated) {
    localStorage.setItem(
      "languageduel.player",
      JSON.stringify({ id: "player-1", username: "alice" }),
    );
  }
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(
    // No automatic retries, so error states show right away.
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

it("loads the player's language and persists a new selection", async () => {
  const fetch = stubApi({ "PUT /api/me/language": () => ({ language: "EN" }) });
  renderAt("/");

  const picker = (await screen.findByLabelText("Practice language")) as HTMLSelectElement;
  expect(picker.value).toBe("DE");
  fireEvent.change(picker, { target: { value: "EN" } });

  expect(await screen.findByText("Practice language updated.")).toBeInTheDocument();
  expect(
    fetch.mock.calls.some(
      ([input, init]) => String(input).includes("/api/me/language") && init?.method === "PUT",
    ),
  ).toBe(true);
});

const summary: MatchSummary = {
  id: "m1",
  status: "STARTED",
  difficulty: "MEDIUM",
  language: "DE",
  startedAt: "2026-11-05T10:00:00.000Z",
  opponentUsername: "bob",
  isYourTurn: true,
  turnDeadline: new Date(Date.now() + 5 * 60 * 60 * 1000 + 60_000).toISOString(),
  yourScore: 2,
  opponentScore: 1,
  result: null,
};

const rounds: MatchView["rounds"] = [1, 2, 3].map((number) => ({
  number,
  status: number === 1 ? "STARTED" : "UPCOMING",
  categoryName: null,
  yourCorrectCount: null,
  opponentCorrectCount: null,
}));

const question = {
  id: "q1",
  text: 'What is "das Brot" in English?',
  timeLimitMs: 20_000,
  remainingMs: 20_000,
  kind: "MULTIPLE_CHOICE",
  options: [
    { id: "o1", text: "bread" },
    { id: "o2", text: "butter" },
  ],
};

it("lists my matches and sends session credentials without a player ID header", async () => {
  const fetch = stubApi({ "GET /api/matches": () => [summary] });
  renderAt("/");

  expect(await screen.findByText("Your turn")).toBeInTheDocument();
  expect(fetch.mock.calls[0]?.[1]?.credentials).toBe("include");
  const headers = new Headers(fetch.mock.calls[0]?.[1]?.headers);
  expect(headers.has("X-Player-Id")).toBe(false);
});

it("shows daily quest progress, claims a completed quest, and refreshes quest and score state", async () => {
  let claimed = false;
  let points = 10;
  const quests = () => ({
    validOn: "2026-12-04",
    quests: [
      {
        id: "quest-play",
        name: "Play 3 matches",
        target: 3,
        rewardPoints: 50,
        progress: 3,
        status: claimed ? "CLAIMED" : "COMPLETED",
      },
      {
        id: "quest-win",
        name: "Win 1 match",
        target: 1,
        rewardPoints: 30,
        progress: 0,
        status: "IN_PROGRESS",
      },
      {
        id: "quest-answers",
        name: "Answer 10 questions correctly",
        target: 10,
        rewardPoints: 40,
        progress: 4,
        status: "IN_PROGRESS",
      },
    ],
  });
  const fetch = stubApi({
    "GET /api/me/daily-quest": () => quests(),
    "GET /api/leaderboard": () => ({ top: [], me: { rank: 4, points } }),
    "POST /api/quests/quest-play/claim": () => {
      claimed = true;
      points += 50;
      return { questId: "quest-play", status: "CLAIMED", pointsAwarded: 50 };
    },
  });
  renderAt("/");

  expect(await screen.findByText("Play 3 matches")).toBeInTheDocument();
  expect(screen.getByText("Progress: 3 / 3")).toBeInTheDocument();
  expect(screen.getByText("Progress: 4 / 10")).toBeInTheDocument();
  expect(screen.getByText("Your points: 10")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Claim" }));

  expect(await screen.findByText("Reward claimed: +50 points.")).toBeInTheDocument();
  expect(await screen.findByText("Your points: 60")).toBeInTheDocument();
  expect(screen.getByText("Claimed")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Claim" })).toBeNull();
  expect(
    fetch.mock.calls.filter(
      ([input]) => new URL(String(input), "http://localhost").pathname === "/api/me/daily-quest",
    ),
  ).toHaveLength(2);
  expect(
    fetch.mock.calls.filter(
      ([input]) => new URL(String(input), "http://localhost").pathname === "/api/leaderboard",
    ),
  ).toHaveLength(2);
});

it("shows a retryable error when the daily quest request fails", async () => {
  stubApi({
    "GET /api/me/daily-quest": () =>
      Response.json({ error: "Quest service unavailable" }, { status: 503 }),
  });
  renderAt("/");

  expect(await screen.findByText("Quest service unavailable")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
});

it("logs in or creates a player and sends credentials to the backend", async () => {
  let player: { id: string; username: string } | null = null;
  const fetch = stubApi({
    "GET /auth/me": () =>
      player ? player : Response.json({ error: "Authentication required" }, { status: 401 }),
    "POST /auth/login": (init) => {
      expect(JSON.parse(String(init?.body))).toEqual({
        username: "new-player",
        password: "pass123",
      });
      player = { id: "player-2", username: "new-player" };
      return player;
    },
  });
  renderAt("/login", false);

  fireEvent.change(await screen.findByLabelText("Username"), {
    target: { value: "new-player" },
  });
  fireEvent.change(await screen.findByLabelText("Password"), { target: { value: "pass123" } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));

  expect(await screen.findByText("new-player")).toBeInTheDocument();
  const loginCall = fetch.mock.calls.find(
    ([input, init]) =>
      new URL(String(input), "http://localhost").pathname === "/auth/login" &&
      init?.method === "POST",
  );
  expect(loginCall?.[1]?.credentials).toBe("include");
  expect(localStorage.getItem("languageduel.player")).toContain("new-player");
});

it("shows the backend's invalid-credentials error", async () => {
  stubApi({
    "GET /auth/me": () => Response.json({ error: "Authentication required" }, { status: 401 }),
    "POST /auth/login": () =>
      Response.json({ error: "Invalid username or password" }, { status: 401 }),
  });
  renderAt("/login", false);

  fireEvent.change(await screen.findByLabelText("Username"), { target: { value: "alice" } });
  fireEvent.change(await screen.findByLabelText("Password"), { target: { value: "wrong" } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));

  expect(await screen.findByText("Invalid username or password")).toBeInTheDocument();
});

it("restores identity from a valid cookie when local storage is empty", async () => {
  const fetch = stubApi({ "GET /auth/me": () => ({ id: "player-1", username: "alice" }) });
  renderAt("/", false);

  expect(await screen.findByText("alice")).toBeInTheDocument();
  expect(localStorage.getItem("languageduel.player")).toContain("alice");
  expect(fetch).toHaveBeenCalledWith(
    expect.stringContaining("/auth/me"),
    expect.objectContaining({ credentials: "include" }),
  );
});

it("clears expired local identity and redirects protected pages to login", async () => {
  stubApi({
    "GET /auth/me": () => Response.json({ error: "Authentication required" }, { status: 401 }),
  });
  renderAt("/matches/m1");

  expect(
    await screen.findByRole("heading", { name: "Welcome to Languageduel" }),
  ).toBeInTheDocument();
  expect(localStorage.getItem("languageduel.player")).toBeNull();
});

it("logs out through the backend and clears the displayed identity", async () => {
  let authenticated = true;
  const fetch = stubApi({
    "GET /auth/me": () =>
      authenticated
        ? { id: "player-1", username: "alice" }
        : Response.json({ error: "Authentication required" }, { status: 401 }),
    "POST /auth/logout": () => {
      authenticated = false;
      return new Response(null, { status: 204 });
    },
  });
  renderAt("/");

  fireEvent.click(await screen.findByRole("button", { name: "Log out" }));

  expect(
    await screen.findByRole("heading", { name: "Welcome to Languageduel" }),
  ).toBeInTheDocument();
  expect(localStorage.getItem("languageduel.player")).toBeNull();
  const logoutCall = fetch.mock.calls.find(
    ([input, init]) =>
      new URL(String(input), "http://localhost").pathname === "/auth/logout" &&
      init?.method === "POST",
  );
  expect(logoutCall?.[1]?.credentials).toBe("include");
});

it("shows retry on session-check server errors without clearing cached identity", async () => {
  localStorage.setItem(
    "languageduel.player",
    JSON.stringify({ id: "player-1", username: "alice" }),
  );
  const fetch = vi.fn(async () => Response.json({ error: "Unavailable" }, { status: 503 }));
  vi.stubGlobal("fetch", fetch);
  renderAt("/");

  expect(await screen.findByText(/couldn't check your session/)).toBeInTheDocument();
  expect(localStorage.getItem("languageduel.player")).toContain("alice");
  expect(screen.queryByText("alice")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
});

const incomingChallenge = {
  id: "challenge-1",
  challengerPlayerId: "player-2",
  challengerUsername: "bob",
  challengedPlayerId: "player-1",
  challengedUsername: "alice",
  status: "PENDING" as const,
  createdAt: "2026-11-15T12:00:00.000Z",
  respondedAt: null,
};

it("shows incoming and outgoing challenge usernames and statuses", async () => {
  const outgoingChallenge = {
    ...incomingChallenge,
    id: "challenge-2",
    challengerPlayerId: "player-1",
    challengerUsername: "alice",
    challengedPlayerId: "player-3",
    challengedUsername: "carol",
    status: "DECLINED" as const,
  };
  stubApi({
    "GET /api/friend-challenges": () => ({
      incoming: [incomingChallenge],
      outgoing: [outgoingChallenge],
    }),
  });
  renderAt("/");

  expect(
    await screen.findByText(
      (_content, element) =>
        element?.tagName === "P" && element.textContent === "bob challenged alice",
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      (_content, element) =>
        element?.tagName === "P" && element.textContent === "alice challenged carol",
    ),
  ).toBeInTheDocument();
  expect(screen.getByText("PENDING")).toBeInTheDocument();
  expect(screen.getByText("DECLINED")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Decline" })).toBeInTheDocument();
});

it("invites by the exact username and refreshes the lists", async () => {
  let outgoing: (typeof incomingChallenge)[] = [];
  const fetch = stubApi({
    "GET /api/friend-challenges": () => ({ incoming: [], outgoing }),
    "POST /api/friend-challenges": (init) => {
      expect(JSON.parse(String(init?.body))).toEqual({ username: "CaseSensitive" });
      outgoing = [
        {
          ...incomingChallenge,
          challengerPlayerId: "player-1",
          challengerUsername: "alice",
          challengedPlayerId: "player-2",
          challengedUsername: "CaseSensitive",
        },
      ];
      return outgoing[0];
    },
  });
  renderAt("/");

  fireEvent.change(await screen.findByLabelText("Invite by username"), {
    target: { value: "CaseSensitive" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));

  expect(await screen.findByText("Invitation sent.")).toBeInTheDocument();
  expect(
    await screen.findByText(
      (_content, element) =>
        element?.tagName === "P" &&
        element.textContent?.replace(/\s+/g, " ").trim() === "alice challenged CaseSensitive",
    ),
  ).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith(
    expect.stringContaining("/api/friend-challenges"),
    expect.objectContaining({ method: "POST", credentials: "include" }),
  );
});

it("accepts an incoming challenge and navigates to the returned match", async () => {
  const fetch = stubApi({
    "GET /api/friend-challenges": () => ({ incoming: [incomingChallenge], outgoing: [] }),
    "POST /api/friend-challenges/challenge-1/accept": () => ({
      challenge: { ...incomingChallenge, status: "ACCEPTED" },
      matchId: "match-from-challenge",
    }),
    "GET /api/matches/match-from-challenge": () => ({
      ...summary,
      id: "match-from-challenge",
      rounds,
      current: null,
    }),
  });
  renderAt("/");

  fireEvent.click(await screen.findByRole("button", { name: "Accept" }));

  await vi.waitFor(() =>
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/matches/match-from-challenge"),
      expect.objectContaining({ credentials: "include" }),
    ),
  );
});

it("declines an incoming challenge and refreshes the invitation lists", async () => {
  let incoming = [incomingChallenge];
  stubApi({
    "GET /api/friend-challenges": () => ({ incoming, outgoing: [] }),
    "POST /api/friend-challenges/challenge-1/decline": () => {
      incoming = [];
      return { ...incomingChallenge, status: "DECLINED" };
    },
  });
  renderAt("/");

  fireEvent.click(await screen.findByRole("button", { name: "Decline" }));

  expect(await screen.findByText("Invitation declined.")).toBeInTheDocument();
  expect(await screen.findByText("No incoming invitations.")).toBeInTheDocument();
});

it("lets the chooser pick a category", async () => {
  const fetch = stubApi({
    "GET /api/matches/m1": () => ({
      ...summary,
      rounds,
      current: {
        roundNumber: 1,
        isPlayerChooser: true,
        categories: [{ id: "food", name: "Food" }],
        hasQuestionToAnswer: false,
        isQuestionShown: false,
        answeredCount: 0,
        questionCount: 3,
      },
    }),
    "POST /api/matches/m1/category": () => null,
  });
  renderAt("/matches/m1");

  fireEvent.click(await screen.findByRole("button", { name: "Food" }));
  expect(screen.queryByRole("table")).not.toBeInTheDocument();

  await vi.waitFor(() =>
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/matches/m1/category"),
      expect.objectContaining({ method: "POST", body: JSON.stringify({ categoryId: "food" }) }),
    ),
  );
});

it("reveals the correct answer after answering", async () => {
  const fetch = stubApi({
    "GET /api/matches/m1": () => ({
      ...summary,
      rounds,
      current: {
        roundNumber: 1,
        isPlayerChooser: true,
        categories: null,
        hasQuestionToAnswer: true,
        isQuestionShown: true,
        answeredCount: 0,
        questionCount: 3,
      },
    }),
    "POST /api/matches/m1/questions/next": () => question,
    "POST /api/matches/m1/answers": () => ({
      verdict: "WRONG",
      given: { kind: "MULTIPLE_CHOICE", optionId: "o2" },
      solution: { kind: "MULTIPLE_CHOICE", optionId: "o1" },
    }),
  });
  renderAt("/matches/m1");

  fireEvent.click(await screen.findByRole("button", { name: "butter" }));

  expect(await screen.findByText("Wrong")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Next question" })).toBeInTheDocument();
  // Only the choice is sent; the server measures the time needed.
  expect(fetch).toHaveBeenCalledWith(
    expect.stringContaining("/api/matches/m1/answers"),
    expect.objectContaining({
      body: JSON.stringify({
        questionId: "q1",
        answer: { optionId: "o2" },
      }),
    }),
  );
  expect(screen.getByText("bread")).toHaveClass("border-green-600");
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

function stubQuestion(shown: object, result: object) {
  return stubApi({
    "GET /api/matches/m1": () => ({
      ...summary,
      rounds,
      current: {
        roundNumber: 1,
        isPlayerChooser: true,
        categories: null,
        hasQuestionToAnswer: true,
        isQuestionShown: true,
        answeredCount: 0,
        questionCount: 3,
      },
    }),
    "POST /api/matches/m1/questions/next": () => shown,
    "POST /api/matches/m1/answers": () => result,
  });
}

it("sends a typed answer and shows an almost correct one with the solution", async () => {
  const fetch = stubQuestion(
    {
      id: "q2",
      text: 'Translate: "the bill"',
      timeLimitMs: 20_000,
      remainingMs: 20_000,
      kind: "TEXT_ENTRY",
    },
    {
      verdict: "ALMOST",
      given: { kind: "TEXT_ENTRY", text: "die Rechnug" },
      solution: { kind: "TEXT_ENTRY", text: "die Rechnung" },
    },
  );
  renderAt("/matches/m1");

  const field = await screen.findByRole("textbox", { name: "Your answer" });
  expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();
  fireEvent.change(field, { target: { value: "die Rechnug" } });
  fireEvent.click(screen.getByRole("button", { name: "Submit" }));

  expect(await screen.findByText("Almost, still counts")).toBeInTheDocument();
  expect(screen.getByText("die Rechnug")).toBeInTheDocument();
  expect(screen.getByText("die Rechnung")).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith(
    expect.stringContaining("/api/matches/m1/answers"),
    expect.objectContaining({
      body: JSON.stringify({ questionId: "q2", answer: { text: "die Rechnug" } }),
    }),
  );
});

it("lets me put words in order, take one back, and send the sentence", async () => {
  const fetch = stubQuestion(
    {
      id: "q3",
      text: 'Put in order: "I am looking for the hotel."',
      timeLimitMs: 20_000,
      remainingMs: 20_000,
      kind: "WORD_ORDER",
      words: ["das", "Hotel", "Ich", "suche"],
    },
    {
      verdict: "CORRECT",
      given: { kind: "WORD_ORDER", words: ["Ich", "suche", "das", "Hotel"] },
      solution: { kind: "WORD_ORDER", words: ["Ich", "suche", "das", "Hotel"] },
    },
  );
  renderAt("/matches/m1");

  const words = await screen.findByLabelText("Words");
  const sentence = screen.getByLabelText("Your sentence");
  for (const word of ["Ich", "das", "suche"]) {
    fireEvent.click(within(words).getByRole("button", { name: word }));
  }
  // "das" was placed too early: put it back.
  fireEvent.click(within(sentence).getByRole("button", { name: "das" }));
  expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();
  for (const word of ["das", "Hotel"]) {
    fireEvent.click(within(words).getByRole("button", { name: word }));
  }
  fireEvent.click(screen.getByRole("button", { name: "Submit" }));

  expect(await screen.findByText("Correct!")).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith(
    expect.stringContaining("/api/matches/m1/answers"),
    expect.objectContaining({
      body: JSON.stringify({
        questionId: "q3",
        answer: { words: ["Ich", "suche", "das", "Hotel"] },
      }),
    }),
  );
});

it("waits for Start before showing the first question of my turn", async () => {
  const fetch = stubApi({
    "GET /api/matches/m1": () => ({
      ...summary,
      rounds: [{ ...rounds[0], categoryName: "Food" }],
      current: {
        roundNumber: 1,
        isPlayerChooser: false,
        categories: null,
        hasQuestionToAnswer: true,
        isQuestionShown: false,
        answeredCount: 0,
        questionCount: 3,
      },
    }),
    "POST /api/matches/m1/questions/next": () => question,
  });
  renderAt("/matches/m1");

  expect(await screen.findByText("Round 1: Food")).toBeInTheDocument();
  // Showing the question starts its clock, so it must not be requested before Start.
  expect(fetch).not.toHaveBeenCalledWith(
    expect.stringContaining("/questions/next"),
    expect.anything(),
  );

  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  expect(await screen.findByRole("button", { name: "butter" })).toBeInTheDocument();
});

it("shows the scores while waiting for the opponent", async () => {
  stubApi({
    "GET /api/matches/m1": () => ({
      ...summary,
      isYourTurn: false,
      rounds,
      current: {
        roundNumber: 1,
        isPlayerChooser: true,
        categories: null,
        hasQuestionToAnswer: false,
        isQuestionShown: false,
        answeredCount: 0,
        questionCount: 3,
      },
    }),
  });
  renderAt("/matches/m1");

  expect(await screen.findByText("Waiting for your opponent…")).toBeInTheDocument();
  expect(screen.getByRole("table")).toBeInTheDocument();
  expect(screen.getByRole("columnheader", { name: "bob" })).toBeInTheDocument();
});

it("lets me cancel the search for an opponent", async () => {
  const fetch = stubApi({
    "GET /api/matchmaking/lobbies/l1": () => ({ id: "l1", status: "SEARCHING", matchId: null }),
    "POST /api/matchmaking/lobbies/l1/cancel": () => new Response(null, { status: 204 }),
  });
  renderAt("/lobby/l1");

  fireEvent.click(await screen.findByRole("button", { name: "Cancel search" }));

  expect(await screen.findByLabelText("Practice language")).toBeInTheDocument();
  expect(
    fetch.mock.calls.some(
      ([input, init]) =>
        String(input).includes("/api/matchmaking/lobbies/l1/cancel") && init?.method === "POST",
    ),
  ).toBe(true);
});

const finished = (id: string, status: "COMPLETED" | "EXPIRED", result: MatchSummary["result"]) => ({
  ...summary,
  id,
  status,
  result,
  isYourTurn: false,
  turnDeadline: null,
});

it("groups my matches into running and finished, with the time left and expiry tags", async () => {
  stubApi({
    "GET /api/matches": () => [
      finished("m2", "EXPIRED", "WON"),
      finished("m3", "EXPIRED", "NO_WINNER"),
      { ...summary, id: "m4", isYourTurn: false },
      summary,
      finished("m5", "COMPLETED", "DRAW"),
    ],
  });
  renderAt("/");

  const running = await screen.findByRole("heading", { name: "Running" });
  const runningItems = within(running.parentElement as HTMLElement).getAllByRole("link");
  // Your turn first.
  expect(runningItems.map((item) => item.textContent)).toEqual([
    expect.stringContaining("Your turn"),
    expect.stringContaining("Waiting for opponent"),
  ]);
  expect(runningItems[0]).toHaveTextContent("5 h left");

  const finishedSection = screen.getByRole("heading", { name: "Finished" }).parentElement;
  expect(within(finishedSection as HTMLElement).getByText("Won (timeout)")).toBeInTheDocument();
  expect(within(finishedSection as HTMLElement).getByText("Expired")).toBeInTheDocument();
  expect(within(finishedSection as HTMLElement).getByText("Draw")).toBeInTheDocument();
});

it("lets me retry when my matches could not be loaded", async () => {
  let isApiDown = true;
  stubApi({
    "GET /api/matches": () =>
      isApiDown ? Response.json({ error: "Database unavailable" }, { status: 500 }) : [summary],
  });
  renderAt("/");

  expect(await screen.findByText("Database unavailable")).toBeInTheDocument();
  isApiDown = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Your turn")).toBeInTheDocument();
});

it("shows the progress within the round and finishes it with the last question", async () => {
  stubApi({
    "GET /api/matches/m1": () => ({
      ...summary,
      rounds,
      current: {
        roundNumber: 2,
        isPlayerChooser: false,
        categories: null,
        hasQuestionToAnswer: true,
        isQuestionShown: true,
        answeredCount: 2,
        questionCount: 3,
      },
    }),
    "POST /api/matches/m1/questions/next": () => question,
    "POST /api/matches/m1/answers": () => ({
      verdict: "CORRECT",
      given: { kind: "MULTIPLE_CHOICE", optionId: "o1" },
      solution: { kind: "MULTIPLE_CHOICE", optionId: "o1" },
    }),
  });
  renderAt("/matches/m1");

  expect(await screen.findByText("Round 2 · Question 3 of 3")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "bread" }));

  expect(await screen.findByText("Correct!")).toBeInTheDocument();
  expect(screen.getByText("Round 2 · Question 3 of 3")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
});

it("explains why an expired match was lost", async () => {
  stubApi({
    "GET /api/matches/m1": () => ({
      ...finished("m1", "EXPIRED", "LOST"),
      rounds,
      current: null,
    }),
  });
  renderAt("/matches/m1");

  expect(await screen.findByText("You lost.")).toBeInTheDocument();
  expect(screen.getByText("You did not play in time.")).toBeInTheDocument();
  expect(screen.getByText("Lost (timeout)")).toBeInTheDocument();
});

it("shows the points earned on the result screen", async () => {
  stubApi({
    "GET /api/matches/m1": () => ({
      ...finished("m1", "COMPLETED", "WON"),
      rounds,
      current: null,
    }),
    "GET /api/matches/m1/points": () => ({ points: 85 }),
  });
  renderAt("/matches/m1");

  expect(await screen.findByText("You won! 🎉")).toBeInTheDocument();
  expect(await screen.findByText("+85 points")).toBeInTheDocument();
});

it("shows the difficulty of the match", async () => {
  stubApi({
    "GET /api/matches/m1": () => ({ ...summary, isYourTurn: false, rounds, current: null }),
  });
  renderAt("/matches/m1");

  expect(await screen.findByText("Medium")).toBeInTheDocument();
});

it("shows the server's reason when a move is rejected", async () => {
  stubApi({
    "GET /api/matches/m1": () => ({
      ...summary,
      rounds,
      current: {
        roundNumber: 1,
        isPlayerChooser: true,
        categories: [{ id: "food", name: "Food" }],
        hasQuestionToAnswer: false,
        isQuestionShown: false,
        answeredCount: 0,
        questionCount: 3,
      },
    }),
    "POST /api/matches/m1/category": () =>
      Response.json({ error: "The turn deadline has passed" }, { status: 409 }),
  });
  renderAt("/matches/m1");

  fireEvent.click(await screen.findByRole("button", { name: "Food" }));

  expect(await screen.findByText("The turn deadline has passed")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
});

const badges: MyBadges = {
  earned: [
    {
      id: "b1",
      name: "First win",
      logo: "pi pi-trophy",
      description: "Win 1 match",
      earnedAt: "2026-11-05T10:00:00.000Z",
    },
  ],
  locked: [
    {
      id: "b3",
      name: "Allrounder",
      logo: "pi pi-star",
      description: "Win 5 matches and Answer 50 questions correctly",
      progress: 0.2,
    },
  ],
};

it("links to the badges and leaderboard pages from the header", async () => {
  stubApi({});
  renderAt("/");

  expect(await screen.findByRole("link", { name: "Badges" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Leaderboard" })).toBeTruthy();
});

it("shows earned badges and locked badges with their progress", async () => {
  stubApi({ "GET /api/me/badges": () => badges });
  renderAt("/badges");

  const earned = await screen.findByRole("listitem", { name: "First win, earned" });
  expect(within(earned).getByText("Win 1 match")).toBeTruthy();
  const locked = screen.getByRole("listitem", { name: "Allrounder, locked" });
  expect(within(locked).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("20");
});

it("shows the leaderboard with my row highlighted", async () => {
  stubApi({
    "GET /api/leaderboard": () => ({
      top: [
        { rank: 1, playerId: "player-2", username: "bob", points: 120 },
        { rank: 2, playerId: "player-1", username: "alice", points: 50 },
      ],
      me: { rank: 2, points: 50 },
    }),
  });
  renderAt("/leaderboard");

  const table = within(await screen.findByRole("table"));
  expect(table.getByText("alice").closest("tr")?.getAttribute("aria-current")).toBe("true");
  expect(table.getByText("bob").closest("tr")?.getAttribute("aria-current")).toBeNull();
  expect(screen.queryByText(/Your rank/)).toBeNull();
});

it("shows my rank below the leaderboard when I am outside the top", async () => {
  stubApi({
    "GET /api/leaderboard": () => ({
      top: [{ rank: 1, playerId: "player-2", username: "bob", points: 120 }],
      me: { rank: 31, points: 5 },
    }),
  });
  renderAt("/leaderboard");

  expect(await screen.findByText(/Your rank/)).toBeTruthy();
  expect(screen.getByText("31")).toBeTruthy();
});

it("tells a player without points that they are not ranked", async () => {
  stubApi({
    "GET /api/leaderboard": () => ({
      top: [{ rank: 1, playerId: "player-2", username: "bob", points: 120 }],
      me: null,
    }),
  });
  renderAt("/leaderboard");

  expect(await screen.findByText(/not ranked/)).toBeTruthy();
});
