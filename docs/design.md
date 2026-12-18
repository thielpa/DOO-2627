# Design Report — Languageduel

## 1. Project overview

**Quizduel** is a multiplayer quiz game for practising languages. Players create an account,
choose a game mode, and compete in matches by answering questions by category and difficulty. The
game is designed to support four modes: Solo (random opponent), Solo with Friend, Teams, and
Tournament. Players earn scores, badges and daily quest rewards, and the design lets them invite
friends, form teams and share results.
Players do not need to be online at the same time as their opponent: a match is played in turns,
and each player has a deadline for their turn.

Implemented so far (iteration 4): accounts with a choice of language (German or English), 1vs1
matches against a random opponent of the same language or a challenged friend, with categories,
turn deadlines and match expiry, three question types (multiple choice, typed answer, word order from
change scenario 4.2), in-app notifications when it is a player's turn or a match ends (change scenario 4.3), and
gamification with scores, a leaderboard, badges, daily quests and reward claims.

Not implemented yet: the Teams and Tournament modes, the Social context (friend requests, a friend
list and sharing results; a challenge is sent to any player by username), push notifications
through an external provider (notifications are in-app only), the cache, and real-time play
(change scenario 4.1). Login uses the app's own sessions instead of an external identity provider.

| Concern  | Choice                                                          |
| -------- | --------------------------------------------------------------- |
| Frontend | React SPA (TanStack Router and Query, PrimeReact)               |
| Backend  | Hono on Bun, TypeScript                                         |
| Database | PostgreSQL, mapped with MikroORM (`EntitySchema`)               |
| Cache    | Redis / Valkey (planned, for live match state and leaderboards) |

---

## 2. Domain discovery and modeling

### 2.1 EventStorming results

![EventStorming board](./Eventstorming.png)

> Full board: [`docs/Eventstorming.pdf`](./Eventstorming.pdf)

The board covers the problem domain from a player choosing a language to the end of a match or
tournament, plus rewards and social features. It records the intended domain flow, so it includes
planned contexts and events as well as implemented ones. Not every process described here is
already available in the application.

Events with a clock (🕒) in the corner are **time-based**: no command causes them, they happen
because time passes (_question time expired_, _turn deadline passed_, _friend request deadline
passed_). A policy reacts to each of them. Login and account creation are left out on purpose:
they belong to the solution (authentication), not to the quiz domain.

#### Bounded contexts and boundaries

| Bounded context | Aggregates on the board       | Classes in 2.2                                     | Responsibility                                         |
| --------------- | ----------------------------- | -------------------------------------------------- | ------------------------------------------------------ |
| Account/Profile | Player Profile                | `Player`                                           | who the player is and which language they learn        |
| Matchmaking     | Lobby, Invitation, Tournament | `Lobby`, `MatchInvitation`, `Tournament`           | bringing players together until a match can start      |
| Match           | Match                         | `Match`                                            | playing rounds and questions, with turns and deadlines |
| Gamification    | Rewards                       | `Reward` (`Badge`, `DailyQuest`), `RewardProgress` | scores, leaderboard, badges and daily quests           |
| Social          | Player Invitation             | `FriendRequest`, `SocialShare`                     | friends and sharing results                            |
| Notification    | (Notification Provider)       | `Notification`, `Delivery`                         | telling players about their turn and finished matches  |

In 2.2 and in the code, the `MatchInvitation` of a challenge is implemented as `FriendChallenge`.

Why the boundaries are drawn there:

- **Matchmaking ends where Match starts:** Every Matchmaking flow (random opponent, friend
  challenge, teams, tournament) ends in an event that leads to _Start Match_. After that, the
  match no longer cares how its players were found, so new game modes only affect Matchmaking.
- **Gamification only reacts:** It is triggered by _match completed_ and never changes a match.
  Scoring rules and rewards can change without touching how a match is played.
- **Social is separate from Matchmaking**, although both invite someone. A friend request builds
  a lasting relationship, and a game invitation only leads to one match (see the discoveries
  below).
- **Tournament stays in Matchmaking:** A tournament decides who plays whom and when, and each game
  is still an ordinary match. Only the policy after _match completed_ leads back to it.
- **Notification only reacts, like Gamification:** On the board the notifications are sent by an
  external system. Scenario 4.3 made them a context of their own, which listens to _turn passed_,
  _match completed_ and _match expired_ and never changes a match.
- **Questions are not a context on the board:** They are only read during play (_Choose
  category_, _Draw Question_) and no event changes them. In 2.2 they became their own Catalog
  package, because several contexts read them.

#### Main processes

1. **Finding opponents:** The player selects a game mode. A policy then starts the matching flow:
   search for a random player, challenge a friend (who has to accept), or invite players and
   form teams. Every flow ends with _Start Match_.
2. **Playing a match:** The players agree on a difficulty level, which starts the first round. A
   category is chosen, and the opponent gets a "question ready" notification. This is an in-app
   notification when the turn passes, and also when the match is completed or expires (see 4.3);
   an external push provider is not integrated. A question is drawn and
   answered, then the solution is revealed and the round is completed. If the question time
   expires, the answer is marked wrong. If a round is left, the next one starts. Otherwise the
   match is completed. If the turn deadline passes, the match expires.
3. **Running a tournament (planned):** Players join, receive a tournament group and get matches assigned.
   After each completed match, a policy ends the tournament, moves it to the elimination phase
   or assigns the next match.
4. **Earning rewards:** An admin creates badges and daily quests. After a completed match, the
   score is calculated (the leaderboard changes) and the badge and quest conditions are checked.
   A completed daily quest has to be claimed by the player.
5. **Making friends:** A player invites a friend, who gets notified. The friend accepts, or the
   request expires after 48 h. Players can also share their results on social media.

#### Key discoveries and how they shaped the domain model

Most of the classes in 2.2 come from questions that only came up while laying out the events in
time order.

- **Something exists before the match does:** Choosing a game mode and finding an opponent
  happen before there is a match with rounds and questions, so these events cannot belong to
  `Match`. That led to the **`Lobby`** aggregate: it holds the game mode and goes from
  `SEARCHING` to `READY` once enough players joined, and only then is a match started
  ([`lobby.ts:71-82`](../apps/api/src/domain/matchmaking/lobby.ts#L71-L82)). A player who stops
  waiting moves it from `SEARCHING` to `CANCELLED`
  ([`lobby.ts:85-93`](../apps/api/src/domain/matchmaking/lobby.ts#L85-L93)).
- **The 48 h friend request expiry:** The time-based event _friend request deadline passed_ needs
  a policy that expires the request unless it was accepted before. To decide this, the request
  has to know its own deadline and whether it was answered, so **`FriendRequest`** got a status
  and an expiry date (modelled in 2.2, not implemented yet).
- **Turn deadlines:** In turn-based play the opponent may never answer. The time-based event
  _turn deadline passed_ and the command _Expire Match_ showed that a match can end without being
  completed. That led to the `EXPIRED` match state
  ([`match-state.ts:106`](../apps/api/src/domain/match/match-state.ts#L106)) and to the
  `OverdueMatch` specification that finds such matches
  ([`overdue-match.ts:11`](../apps/api/src/domain/match/overdue-match.ts#L11)). The same thinking
  applies within a round: _question time expired_ leads to _answer marked wrong_, so a missed
  question still counts as an answer.
- **Tournament phases:** _Joined tournament_, _tournament group received_, _elimination phase
  reached_ and _tournament ended_ follow a fixed order, and the policy after _match completed_
  depends on the current phase. That led to the **`Tournament`** phase (`REGISTRATION`,
  `GROUP_PHASE`, `ELIMINATION`, `ENDED`) and to the two owned parts `TournamentGroup` and
  `EliminationStage`, because the two phases are structured differently (modelled in 2.2, not
  implemented yet).
- **Progress towards a reward is its own thing:** After _match completed_, the policy checks badge
  and daily quest conditions, and _daily quest completed_ is followed later by a separate _reward
  claimed_. The progress belongs neither to the player nor to the reward definition, which an
  admin creates once for everyone. That led to **`RewardProgress`**, which counts progress per
  player and reward and goes from `IN_PROGRESS` to `COMPLETED` to `CLAIMED`
  ([`reward-progress.ts:66`](../apps/api/src/domain/gamification/reward-progress.ts#L66),
  [`reward-progress.ts:85-92`](../apps/api/src/domain/gamification/reward-progress.ts#L85-L92)).

#### Assumptions and open questions

Assumptions made during the workshop:

- **Matches are turn-based.** Players do not have to be online at the same time. This is why the
  board needs turn deadlines and "question ready" notifications. Real-time play came later as a
  change scenario (4.1).
- **Both players agree on the difficulty level** before the first round starts.
- **A question that is not answered in time counts as wrong**, not as skipped.
- **A friend request is valid for 48 h.**

Questions that came up, and how far they are answered:

- **Who wins an expired match?** Decided during implementation: the opponent of the player who
  missed the deadline, but only if anyone had answered a question. Otherwise nobody wins
  ([`match-state.ts:113-116`](../apps/api/src/domain/match/match-state.ts#L113-L116)).
- **What happens on a tie?** A match with equal scores has no winner
  ([`match-state.ts:101`](../apps/api/src/domain/match/match-state.ts#L101)). How ties are broken
  within a tournament group is still open.
- **Do game invitations expire like friend requests?** The board has no deadline for a challenge
  or a team invitation that nobody answers. Still open.
- **Which social media platforms are supported?** The board has no external system for sharing
  results yet. Still open.

Gaps in the board itself:

- **How is the difficulty level chosen?** _Difficulty level chosen_ has no command in front of
  it, so the board does not say how the players agree. It is not implemented: every match starts
  as `EASY` ([`start-match.ts:24`](../apps/api/src/application/start-match.ts#L24)). Instead of
  letting the players agree, the difficulty could later be derived from the players' ratings.
- **What starts a daily quest?** _Daily quest started_ has no command or policy that triggers it.
- **Which aggregate checks the reward conditions?** The two _Check conditions…_ commands have no
  aggregate on the board. In the model, `RewardProgress` does it.

### 2.2 Domain model

> Full diagram: [`docs/DomainModel.pdf`](./DomainModel.pdf) (source:
> [`DomainModel.drawio`](./DomainModel.drawio))

The model has one package per bounded context from 2.1, plus a **Catalog** package for the questions, which
several contexts read.

**Main concepts**

- **Matchmaking** brings players together: a **Lobby** finds a random opponent, a
  **MatchInvitation** challenges a friend or invites to a team. **Team** and **Tournament** are
  the planned multi-player modes.
- **Quiz Match** is where the game is played: a **Match** consists of **Round**s, in each round one
  player chooses a **Category** and both answer the same three **Question**s.
- **Catalog** holds what is asked: every **Category** belongs to one language, and a
  question has exactly one **QuestionType** (**MultipleChoice**, **TextEntry** or **WordOrder**),
  which also sets its time limit (see 4.2 and 5.7).
- **Gamification** rewards playing: a **Score** is earned for a match or a claimed reward, and
  **RewardProgress** tracks a player's way towards a **Badge** or **DailyQuest**.
- **Notification** tells a player about their match: a **Notification** says that it is their
  turn, or that the match was completed or expired. It reaches the player through one
  **Delivery** per channel (in the app; e-mail is planned) and stays unread until the player
  reads it. How notifications are stored and sent is described in 4.3.

**Rules the diagram cannot show**

- **An answer only counts in time.** The time limit runs from the moment the match shows the
  question (`showQuestion()`), which is why showing it is a domain operation and not just a
  screen. Within the limit, the question's type measures the `accuracy` of the answer, and an
  almost correct answer (e.g. one typo in a typed word) still earns the point. If the time runs
  out, the answer counts as wrong and nothing is given (hence `given 0..1`).
- **Players take turns, not at the same time.** In each round the chooser picks the category and
  answers first, then the opponent answers the same questions. The chooser alternates between
  rounds. Exactly one player is `on turn` while a match runs, and nobody once it is over.
- **Missing the deadline loses the match.** The match expires, and the opponent of the player who
  `missed deadline` wins, unless nobody has answered yet. Answers in an expired match earn no
  points (the winner still gets the win bonus), and the player who missed the deadline gets no
  reward progress from it, so abandoning matches does not pay off.
- **Fair play.** A question is never asked twice in a match, and a player sees the opponent's
  results of a round only once both players finished it.
- **Finding a random opponent.** A searching player joins an open lobby of the same game mode and
  language or opens one; with two `players` the lobby is `READY` and starts the match. A player
  still waiting can stop searching, which moves the lobby to `CANCELLED`. A challenge between
  friends starts a match directly, without a lobby. Once real-time play (4.1) exists, the
  challenger will also choose its `playMode`; today every match is played in turns.
- **A match is played in one language.** A player has one active language at a time and can
  change it. A new match takes the player's language: random matchmaking only pairs players
  searching in the same language, and a friend challenge is played in the challenger's language.
  A match only asks questions from categories of its language.
- **A player is told about each event once.** Each turn change and each end of a match leads to
  exactly one notification for the player concerned, even if it is reported more than once.

**Why these decisions?**

- **`Match` is the aggregate root of `Round` and `PlayerAnswer`.** Rounds and answers only change
  through the match, so it can enforce whose turn it is and the deadline.
- **One `turnDeadline` on `Match`, not one per `Round`.** The deadline (24 hours) belongs to the
  turn, not to the round: within a round it is first the chooser's and then the opponent's. Since
  only one player is ever on turn, one deadline that moves with the turn is enough. A question
  shown just before it can still be answered within its time limit.
- **`gameMode` and `playMode` on both `Lobby` and `Match`.** The lobby holds what players are
  _looking for_, the match what is _being played_. Not every match comes from a lobby
  (`Lobby starts 0..1 Match`): a friend challenge starts one directly and brings its own
  `playMode`. The lobby needs the modes to pair players who want the same kind of match; the match
  needs them for its rules after matchmaking is over, e.g. a `SOLO_FRIEND` match gives no win
  bonus, because friends could arrange the result (see 5.2), and a `REAL_TIME` match is not
  played in turns.
- **`Catalog` as its own package.** Questions and categories are read by the match, but they are
  maintained independently of any match.
- **Plain associations, not compositions, between contexts.** A `Score` outlives its match and
  may not belong to one at all (a claimed reward).
- **`Reward` is abstract.** `Badge` and `DailyQuest` are both earned through progress, but
  differently: a badge by a condition such as "win 10 matches", a daily quest by reaching a
  target of a given `kind` on one day.
- **Concepts, not code.** The model describes the problem space, so it has no ids, technical
  fields or operations that only exist for the API or the database. `Reward` and `QuestionType`
  are abstract concepts: every reward is a badge or a daily quest, and every question type is
  multiple choice, text entry or word order. Likewise, a `Notification` names its `recipient`
  and the match it is `about`; how it is stored and retried (4.3) is not part of the model.
- **`Tournament` owns `TournamentGroup` and `EliminationStage`.** The two phases have different
  structures. It is called a _stage_ so that it is not confused with a quiz `Round`.
- **No `PlayerConnection`.** Whether a player is connected in real-time play (4.1) is not
  something players see as part of the game, but a technical concern of the Real-Time Gateway.

**Changes across iterations**

| Iteration (end) | Changes to the domain model                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 (2026-10-25)  | First model from the EventStorming: one package per bounded context.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 1 (2026-11-08)  | Real-time scenario (4.1): `PlayMode` on `Lobby` and `Match`, `PlayerConnection` with `ConnectionStatus`. `startedAt` and `deadline` on `Round` for the turn deadline.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2 (2026-11-22)  | Aligned with the 1vs1 MVP: `Catalog` as its own package, `Lobby` `players`, `Round` `chosen by` a player, `Round.shownAt`, `PlayerAnswer.isCorrect`, and the operations of `Match`. New **Notification** package for change scenario 4.3 (`Notification`, `Delivery`, the three match events and their enums).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 3 (2026-12-06)  | No change to the diagram; this iteration documented patterns and code smells (sections 5 and 6).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 4 (2026-12-20)  | **Turns:** one `turnDeadline` on `Match` instead of deadlines on `Round`; `on turn`, `missed deadline` and `winner` (instead of the operation `winner()`).<br>**Matchmaking:** `playMode` on `MatchInvitation`, which `starts` a match.<br>**Clean-up:** `PlayerConnection` removed (not a domain concept), `EliminationRound` renamed `EliminationStage`, visibility markers removed.<br>**Gamification**, aligned with the implementation: `ScoreReason`, `QuestKind`, claiming (`claim()`, `RewardStatus.CLAIMED`), `Badge.condition`.<br>**Question types** (4.2): `Question` owns one abstract `QuestionType` (`MultipleChoice`, `TextEntry`, `WordOrder`), which also holds the time limit. The `AnswerOption`s belong to `MultipleChoice`. `PlayerAnswer` stores the `given` `Answer` and its `accuracy` instead of `isCorrect` and `selected`.<br>**Languages:** `language` on `Lobby` and `Category`.<br>**Notification** reduced to problem-space concepts: `recipient` and `about` instead of ids, no event-contract classes, no delivery status or retry fields. |

---

## 3. High-level architecture

> Full diagram: [`docs/ComponentDiagram.pdf`](./ComponentDiagram.pdf) (source:
> [`ComponentDiagram.drawio`](./ComponentDiagram.drawio))

The component diagram describes the target architecture. The implemented runtime is one Hono/Bun
API and a React SPA backed by PostgreSQL/MikroORM. No Redis/Valkey cache, WebSocket gateway or
external identity provider is currently wired. Login uses the Player repository, Bun Argon2id
password hashing and database-backed sessions. The remaining systems in the diagram are future
architecture, not current runtime components.

The diagram groups the target architecture into four subsystems:

1. **Client:** the current `React Web App (SPA)` talks to the API over REST/HTTP. WebSocket support
   for real-time matches is planned.
2. **Server / API:** the current backend is one Hono/Bun deployable with domain modules inside it;
   the separate `Real-Time Gateway` in the diagram is planned (see 4.1).
3. **Persistence & Cache:** the current `Main Database` is PostgreSQL through MikroORM. Redis /
   Valkey appears in the target diagram but is not currently used.
4. **External systems (planned):** an `Identity Provider`, a `Notification Provider` and a
   `Social Media Platform` (for sharing results) appear in the target diagram. Login currently uses
   the local Player and Session model, and no external provider is integrated.

The dashed black frame is the **system boundary**: the client, the server and the persistence are
inside, because we build and run them. The external systems are outside and are only reached
through an interface over HTTPS.

**How to read a component.** Each rounded box inside a component is one capability from the
EventStorming board: its name, the commands it handles and, after a •, the domain events it raises.
The fill colour shows the subdomain. The legend of the diagram explains the same.

| Module            | Responsibilities                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------- |
| Account / Profile | Username/password login, database sessions, choose language. Aggregate: Player.                         |
| Matchmaking       | Random search and friend challenges. Teams/tournaments are planned. Aggregates: Lobby, FriendChallenge. |
| Match / Gameplay  | Asynchronous 1vs1 rounds, turn deadlines, expiry and completion.                                        |
| Catalog           | Categories and questions per language, with three question types (4.2). Read by Match.                  |
| Gamification      | Scores, leaderboard, badges, daily quests and reward claims.                                            |
| Social            | No separate Social context is implemented; result sharing and general friend requests are planned.      |
| Real-Time Gateway | Planned: live match session (WebSocket), presence and reconnection.                                     |
| Notification      | Turns match events into stored notifications, delivers them per channel, serves the bell (see 4.3).     |

| From              | To                    | Trigger                                                           |
| ----------------- | --------------------- | ----------------------------------------------------------------- |
| Matchmaking       | Account / Profile     | reads the Player: language for a search, username for a challenge |
| Matchmaking       | Match / Gameplay      | match created (random search or accepted friend challenge)        |
| Match / Gameplay  | Gamification          | match completed or expired → score, badges, daily quests          |
| Real-Time Gateway | Match / Gameplay      | planned: answer received in a live match                          |
| Notification      | Notification Provider | planned push and e-mail delivery                                  |
| Match / Gameplay  | Notification          | turn passed, match completed or expired (domain events, 4.3)      |
| React Web App     | Notification          | polls `GET /api/notifications` every 5 s (4.3)                    |
| Account / Profile | Identity Provider     | planned: external login (today local username and password)       |
| Social            | Gamification          | planned: reads the score of a finished match to share it          |
| Social            | Social Media Platform | planned: share a result                                           |

The in-app notifications go through the Notification context. The external Notification Provider
stays planned for e-mail or push; it would be reached by a future sender of that context (4.3).

The arrow between Account / Profile and Matchmaking is a real call, not the UI flow: the
Matchmaking use cases read the `Player` (its language for a random search, a username for a friend
challenge). Matchmaking sends no notification today; a new friend challenge appears in the list on
the start page. A "challenge received" notification would be a new type in the Notification
context, triggered by an event from Matchmaking, so Matchmaking would not call the Notification
Interface itself (4.3).

The API is layered (see [architecture.md](architecture.md)); the modules are folders inside the
layers (e.g. `domain/match`, `domain/matchmaking`).

**Why these decisions?**

- **One module per bounded context, in one deployable.** Each module has one domain concern from
  the EventStorming, without the network calls and deployment of separate services.
- **Database and cache behind interfaces.** The storage technology can change without changing
  the modules.
- **Hono / Bun and React.** One language (TypeScript) in the frontend and the backend. Hono is used
  only in the `http` module, so the domain stays free of frameworks.

---

## 4. Future change scenarios: coupling, cohesion, and design decisions

### 4.1 Scenario 1 — Real-time play (Iteration 1)

_Written on 2026-11-06._

> **"Players can play against each other in real time, not only in alternating rounds."**

#### 4.1.1 Change scenario and design context

Today, each player plays at their own time and gets a notification when it is their turn. In the
new scenario, a second play mode is added: **real time**.

- Players are online at the same time.
- Everyone sees the same question at the same moment, with a timer controlled by the server.
- When everyone has answered, or the time is over, the result is shown and the next question
  starts.
- If a player stays offline for too long, the match expires: the Real-Time Gateway notices it and
  tells the Match, so presence itself stays out of the domain.

The **turn-based mode stays**, because players do not need to be online at the same time as their
opponent.

**Why this change is plausible.**

- A player has 24 hours for each turn, so a turn-based match of several rounds takes days. Friend
  Challenges are played between people who know each other and are often online at the same
  time; for them, waiting a day for each turn is the main obstacle to finishing a match.
- Answering under the same timer at the same moment trains fast recall, which is the skill a
  language learner needs in a conversation. In turn-based play each player answers alone, so
  speed hardly matters to the result.
- The model already records the time each player needed (`PlayerAnswer.timeNeeded`), but a
  speed comparison is only fair if both players see the question at the same moment.
- It uses well-known technology (WebSocket).

**Parts of the system affected.** Traced through the domain model (2.2) and the components (3):

| Part                                        | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Lobby`                                     | New attribute `playMode`. The selection rule `OpenLobbyFor` (6.1) gets the play mode as well, so a real-time player is never paired with a turn-based one. The status flow `SEARCHING` → `READY` → `STARTED` does not change.                                                                                                                                                                                                                                      |
| `Match`                                     | New attribute `playMode`, taken from the lobby. In turn-based mode `whoseTurn` and the 24 h turn deadline work as today. In real-time mode there is no turn: both players answer the same question, no `TurnPassed` is raised, and the question time limit replaces the turn deadline. `OverdueMatch` (5.1) only selects turn-based matches. The states of 5.4 stay: when the Real-Time Gateway reports a player offline for too long, the match calls `expire()`. |
| `Round`                                     | Small. `chooserId` stays, because one player still chooses the category. `shownAt` is one timestamp for "the player whose turn it is"; in real time the question is shown to both players at once, so the same timestamp is valid for both. A round is complete when both players have answered all its questions, which `hasAnsweredAll` already checks.                                                                                                          |
| `PlayerAnswer`                              | None. `timeNeeded` and the accuracy already exist; a speed bonus would read `timeNeeded` (see the open points).                                                                                                                                                                                                                                                                                                                                                    |
| Domain events                               | No new event is needed for the other contexts. `MatchCompleted` and `MatchExpired` stay the same; `TurnPassed` is only raised in turn-based matches.                                                                                                                                                                                                                                                                                                               |
| Match / Gameplay Service                    | New policies for real-time mode: all answered → next question, time over → next question, offline too long → expire.                                                                                                                                                                                                                                                                                                                                               |
| Matchmaking Service                         | The player chooses the play mode; the lobby passes it on to the match.                                                                                                                                                                                                                                                                                                                                                                                             |
| New: Real-Time Gateway                      | WebSocket sessions, presence and reconnection. Technical, so not part of the domain model.                                                                                                                                                                                                                                                                                                                                                                         |
| Client (React Web App)                      | A live connection, a timer controlled by the server, and a play-mode choice.                                                                                                                                                                                                                                                                                                                                                                                       |
| Notification, Gamification, Social, Account | None. Notification gets no `TurnPassed` from real-time matches and therefore sends no turn notifications for them; Gamification reacts to `MatchCompleted` as before.                                                                                                                                                                                                                                                                                              |

**Situation before the change.** The Match / Gameplay Service contains match control (start,
expire, complete), round play (choose category, show question, save answer) and the policies
(start the next round, expire when the deadline passes). The Matchmaking Service creates the
match; the Match Service notifies the opponent and calls the Gamification Service when the match
ends. Its cohesion is high: it only handles matches (functional cohesion). However, all policies
assume turns and notifications.

**Alternatives analysed.**

- **A. Everything in the Match Service.** The Match Service itself opens WebSocket connections,
  controls live timers and detects presence.
- **B. New Real-Time Gateway component + `PlayMode` in the domain.** A dedicated component handles
  the live connection. The Match Service keeps the rules and only gets new policies for real-time
  mode.
- **C. Separate service for real-time matches.** A full "Real-Time Match Service" with its own
  rules and model, next to the current Match Service.

#### 4.1.2 Coupling and cohesion analysis

The analysis follows Khononov.

**Integrations per alternative.**

- **A. Everything in the Match Service.**
  - _A1, real-time policies ↔ match rules._ **Strength:** functional. The new policies (all
    answered → next question, offline too long → expire) work on the same rounds, score and end of
    match as the turn-based ones, so a change of these rules changes both. **Distance:** the same
    component. **Volatility:** high, because the real-time rules (offline time, speed score) are
    still open. Strong and close: cohesion.
  - _A2, match rules ↔ WebSocket and presence._ **Strength:** low. A game rule does not need to
    know how an answer arrived, and the connection handling does not need to know the rules.
    **Distance:** the same component. **Volatility:** high on both sides: the rules are open, and
    the transport (WebSocket library, reconnection, presence) is new to the project. Weak but
    close: two unrelated things that change for different reasons sit in one component, which is
    local complexity.
- **B. Real-Time Gateway + `PlayMode`.**
  - _B1, real-time policies ↔ match rules._ As in A1: functional, in the same component, high
    volatility. The policies sit in the Match module next to the rules they use: cohesion.
  - _B2, Gateway → Match Service._ **Strength:** contract. The Gateway calls a few use cases of the
    Match module (show question, answer) and listens to its domain events; it does not know
    `Match`, `Round` or the game rules. **Distance:** another component, so this is a dependency
    across a component boundary. **Volatility:** low for the contract. The transport technology is
    the part most likely to change, and it stays inside the Gateway, so the use cases and events
    it depends on change rarely. Weak and far: loose coupling.
- **C. Separate real-time service.**
  - _C1, real-time service ↔ turn-based service._ **Strength:** functional. Both implement score,
    rounds and end of match, so a rule change has to be made in both. **Distance:** separate
    services, deployed apart. **Volatility:** high, for the same open rules as in A1. Strong, far
    and volatile: global complexity.
  - _C2, both services ↔ database and cache._ **Strength:** intrusive. Both write the same match
    tables, so each depends on the other's data layout. **Distance:** separate services.
    **Volatility:** high, because every model change of one service reaches the other. Global
    complexity.
  - _C3, Matchmaking → both services._ **Strength:** contract. Matchmaking only calls "create
    match" on one of the two services. **Distance:** separate services. **Volatility:** low.
    Loose coupling.

| Integration                         | Strength                      | Distance         | Volatility | Result                    |
| ----------------------------------- | ----------------------------- | ---------------- | ---------- | ------------------------- |
| A1 Real-time policies ↔ match rules | functional                    | same component   | high       | Balanced (cohesion)       |
| A2 Match rules ↔ WebSocket/presence | low (little shared knowledge) | same component   | rules high | **Local complexity**      |
| B1 Real-time policies ↔ match rules | functional                    | same component   | high       | Balanced (cohesion)       |
| B2 Gateway → Match Service          | contract                      | other module     | low        | Balanced (loose coupling) |
| C1 Real-time ↔ turn-based service   | functional (duplicated rules) | separate service | high       | **Global complexity**     |
| C2 Both services ↔ database/cache   | intrusive (same tables)       | separate service | high       | **Global complexity**     |
| C3 Matchmaking → both services      | contract                      | separate service | low        | Balanced (loose coupling) |

**Summary.**

| Criterion                     | A                        | B        | C                          |
| ----------------------------- | ------------------------ | -------- | -------------------------- |
| Balance                       | Local complexity (A2)    | Balanced | Global complexity (C1, C2) |
| Testing rules without network | Hard                     | Good     | Medium                     |
| Effort                        | Low at first, high later | Medium   | High                       |
| Risk to what already exists   | High                     | Low      | Low                        |

#### 4.1.3 Alternatives, decision, and consequences

The alternatives A–C are described in 4.1.1 and compared in 4.1.2.

> **Alternative B was chosen:** create the **Real-Time Gateway** component and add the
> **`PlayMode`** concept (`TURN_BASED` or `REAL_TIME`) to the domain.

**Justification.**

1. **Strong coupling stays close (B1).** The real-time policies share the match rules and live
   next to them in the Match module.
2. **Weak coupling across the distance (B2).** The Gateway only uses the Match module's use cases
   and events, and the Match module does not know WebSocket. A change of transport technology only
   affects the Gateway.
3. **No duplicated rules.** Score, rounds and end of match stay in one component. The
   Gamification Service is still called only by the Match Service.
4. **Turn-based mode is protected.** Notifications, deadlines and match expiration do not change.

**Accepted costs.**

- One more component to maintain and monitor.
- The Match Service now has two families of policies (turn-based and real-time). If they grow,
  they can be split into strategies in the code.
- Reconnection and network failures must be handled, which was not needed before.

**Open points.**

- Rule for a speed-based score (the `timeNeeded` attribute of `PlayerAnswer` already allows it,
  but the rule is not defined).
- Maximum offline time before the match expires.
- Behaviour when the connection drops: expire the match or go back to turn-based mode.

**Effect on the diagrams.**

| Decision                                                  | Where it appears                                     |
| --------------------------------------------------------- | ---------------------------------------------------- |
| `PlayMode` in `Lobby` and `Match`                         | `DomainModel.drawio`                                 |
| Real-Time Gateway, `WebSocket` interface and dependencies | `ComponentDiagram.drawio`                            |
| `async:` and `real-time:` policies                        | `ComponentDiagram.drawio` (Match / Gameplay Service) |

**Implementation status: open.**

### 4.2 Scenario 2 — New question types (Iteration 2)

_Written on 2026-11-20._

> **"Players practise a language with different kinds of questions, not only by choosing one of
> four options."**

#### 4.2.1 Change scenario and design context

Today every question is multiple choice: a text and four options, one of them correct. In the new
scenario, more **question types** are added:

- **Multiple choice** (as today): choose one of the options.
- **Text entry:** type the translation; several spellings can be accepted.
- **Word order:** put the given words in the right order to form a sentence.

Rounds, score and turn-based play **do not change**. Every question still has a time limit, but
its length depends on the type (typing takes longer than choosing). A round can mix types. An
answer is now measured as an accuracy from 0 to 1, so a typed answer with a typo is _almost_
correct; until there are partial points, it still earns the full point.

**Why this change is plausible.**

- The product is about practising languages. Choosing from options trains recognition only;
  typing and ordering words train active recall and grammar.
- Language apps usually offer all of these, and more types follow (listening, matching pairs).

**Parts of the system affected.**

| Part                                           | Impact                                         |
| ---------------------------------------------- | ---------------------------------------------- |
| Catalog (`Question`, `AnswerOption`)           | High: the answer rules depend on the type      |
| Match (`Match.answer`, `PlayerAnswer`)         | Small: `Answer` instead of option id, accuracy |
| Application (`ShowQuestion`, `AnswerQuestion`) | Medium: question view and solution per type    |
| Persistence, seed and HTTP API                 | Medium: new columns and answer body            |
| Client (React Web App)                         | High: one input and feedback view per type     |
| Matchmaking, Gamification, Social, Account     | None                                           |

**Situation before the change** (links point to commit `ffe3868`, before the implementation).

Every question is multiple choice: a `Question` has exactly four
`AnswerOption`s, one of them correct. The question decides whether an answer is correct:
[`isCorrectAnswer`](https://github.com/thielpa/DOO-2627/blob/ffe386892406d9e4b5fddb50920396395ad8e169/apps/api/src/domain/catalog/question.ts#L42-L53) checks that the chosen
option is the correct one and that it was given within the time limit. The Match asks the question
and does not look at the content of the answer. A given answer is the id of the chosen option
(`optionId`). It is sent by the [client](https://github.com/thielpa/DOO-2627/blob/ffe386892406d9e4b5fddb50920396395ad8e169/apps/web/src/components/match/question-card.tsx#L50-L60),
passed through the API and the use case to
[`Match.answer`](https://github.com/thielpa/DOO-2627/blob/ffe386892406d9e4b5fddb50920396395ad8e169/apps/api/src/domain/match/match.ts#L212-L240), and stored in
[`PlayerAnswer`](https://github.com/thielpa/DOO-2627/blob/ffe386892406d9e4b5fddb50920396395ad8e169/apps/api/src/domain/match/player-answer.ts#L6). After answering, the client is
told the id of the correct option.

**Alternatives analysed.**

- **A. Type field and conditionals.** `Question` gets a `type` and nullable fields per type; every
  place that needs the type uses `switch (question.type)`.
- **B. Question types as objects (Strategy).** `Question` _has_ a `QuestionType` (`MultipleChoice`,
  `TextEntry`, `WordOrder`) that checks an answer and builds its view and solution. An
  `Answer` value object replaces `optionId`; `Question` keeps the time rule.
- **C. Subclasses of `Question`.** One subclass per type.

#### 4.2.2 Coupling and cohesion analysis

The analysis follows Khononov, as in 4.1.

**Current state.**

- _`Match` → `Question`:_ the Match only asks the question whether an answer is correct, so the
  match rules are already independent of the type.
- _`optionId` ↔ every layer:_ "an answer is the id of one of four options" is a primitive that
  travels from the client through API, use case and Match into the database (_Primitive
  Obsession_, Fowler, _Refactoring_). Every layer depends on the multiple-choice type.
- _`isCorrectAnswer`:_ mixes the time limit (a game rule, the same for every type) with the option
  check (a rule of the type).

**Integrations per alternative.**

- **A. Type field and conditionals.**
  - _A1, `Question` ↔ rules of all types:_ the types share almost nothing, but sit in one class.
  - _A2, `switch` places ↔ set of types:_ use cases, API and client each must know every type; a
    new type changes all of them (_Repeated Switches_, Fowler).
- **B. Question types as objects.**
  - _B1, `QuestionType` ↔ its own rules:_ check, view and solution of a type are in one class.
  - _B2, `Match` → `Question`:_ the Match passes the `Answer` on without looking into it.
- **C. Subclasses of `Question`.**
  - _C1, subclass ↔ base `Question`:_ each subclass inherits state and the time rule.
  - _C2, class hierarchy ↔ ORM mapping:_ every subclass needs its own mapping and columns.

In every alternative the client needs one input view per type; this is the feature itself.

A second axis of variation is likely to follow: listening questions would play audio as prompts.
With B the prompt becomes a second object next to the `QuestionType`.

| Integration                        | Strength                      | Distance             | Volatility | Result                    |
| ---------------------------------- | ----------------------------- | -------------------- | ---------- | ------------------------- |
| A1 `Question` ↔ rules of all types | low (little shared knowledge) | same class           | high       | **Local complexity**      |
| A2 `switch` places ↔ set of types  | functional                    | other layers, client | high       | **Global complexity**     |
| B1 `QuestionType` ↔ its own rules  | functional                    | same class           | high       | Balanced (cohesion)       |
| B2 `Match` → `Question`            | contract                      | other module         | low        | Balanced (loose coupling) |
| C1 Subclass ↔ base `Question`      | intrusive (inherited state)   | same module          | high       | Balanced, but rigid       |
| C2 Class hierarchy ↔ ORM mapping   | model                         | infrastructure       | high       | **Unbalanced**            |

**Summary.**

| Criterion                        | A                                    | B                      | C                     |
| -------------------------------- | ------------------------------------ | ---------------------- | --------------------- |
| Balance                          | Local and global complexity (A1, A2) | Balanced               | Unbalanced (C2)       |
| Adding a type                    | Change every `switch`                | One class, client view | Subclass and mapping  |
| Second axis (prompt: text/audio) | More `switch`es                      | Second object          | Class per combination |
| Risk to multiple choice          | High                                 | Low                    | Medium                |

#### 4.2.3 Alternatives, decision, and consequences

The alternatives A–C are described in 4.2.1 and compared in 4.2.2.

> **Alternative B was chosen:** question types as objects (_Strategy_, GoF, see 5.7) and an `Answer`
> [value object](https://martinfowler.com/bliki/ValueObject.html) (Evans, see 5.8) instead of `optionId`.

**Justification.**

1. **Strong coupling stays close (B1).** Everything about a type is in one class.
2. **Weak coupling across the distance (B2).** A new type does not touch the Match, its events or
   the use cases.

**Accepted costs.**

- More small classes, and a type-specific answer format shared between API and client.
- The client still changes for every type.
- Text entry can reject a correct answer whose spelling is not in the catalog, so the catalog must
  list common variants (the matching rules are in 5.7).

**Effect on the diagrams.** These changes are made in `DomainModel.drawio` and
`ComponentDiagram.drawio` (thick blue border):

| Decision                                                                                  | Where it appears                          |
| ----------------------------------------------------------------------------------------- | ----------------------------------------- |
| `Question` ◆ 1 `QuestionType` (abstract) with `MultipleChoice`, `TextEntry`, `WordOrder`  | `DomainModel.drawio` (Catalog)            |
| `AnswerOption` (4) owned by `MultipleChoice` instead of `Question`                        | `DomainModel.drawio` (Catalog)            |
| `Answer` value object in `PlayerAnswer`; association `selected` to `AnswerOption` removed | `DomainModel.drawio` (Quiz Match)         |
| `Match.answer(AnswerOption)` becomes `Match.answer(Answer)`                               | `DomainModel.drawio` (Quiz Match)         |
| Catalog Service: question types (multiple choice, text entry, word order)                 | `ComponentDiagram.drawio` (own component) |

No new component and no new dependency: the change stays inside the Catalog Service, the Match /
Gameplay Service and the client.

**Implementation status: implemented.** The design is described as patterns in 5.7 (Strategy for
the question types) and 5.8 (answers as value objects). The main places in the code:

| Part                                | Code                                                                                                                                                                                                                                                 |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Common interface of a question type | [`QuestionType`](../apps/api/src/domain/catalog/question-type/question-type.ts#L11)                                                                                                                                                                  |
| The three types                     | [`MultipleChoice`](../apps/api/src/domain/catalog/question-type/multiple-choice.ts#L13), [`TextEntry`](../apps/api/src/domain/catalog/question-type/text-entry.ts#L11), [`WordOrder`](../apps/api/src/domain/catalog/question-type/word-order.ts#L7) |
| Given answer and its accuracy       | [`Answer`](../apps/api/src/domain/catalog/question-type/answer.ts#L5), [`PlayerAnswer`](../apps/api/src/domain/match/player-answer.ts#L5), [`Match.answer`](../apps/api/src/domain/match/match.ts#L229)                                              |
| Storage of the type as JSON         | [`QuestionTypeType`](../apps/api/src/infrastructure/persistence/schemas/question-type.type.ts#L55), [`Migration20261212120000_QuestionTypes`](../apps/api/src/infrastructure/persistence/migrations/Migration20261212120000_QuestionTypes.ts)        |
| Input per type in the web client    | [`AnswerInput`](../apps/web/src/components/match/answer-input.tsx#L12)                                                                                                                                                                               |
| Tests                               | [`test/domain/question-type`](../apps/api/test/domain/question-type), [`player-answer.test.ts`](../apps/api/test/domain/player-answer.test.ts)                                                                                                       |

### 4.3 Scenario 3 — In-app notifications (Iteration 2)

_Written on 2026-11-17._

> **"A player is told, inside the app, when something happens in their matches (their turn, a
> finished match, an expired match), even if the player is not looking at that match."**

#### 4.3.1 Change scenario and design context

In iteration 1 the notification was only a `<<use>>` dependency on the external
Notification Interface. In the new scenario the **Notification** bounded context is implemented:

- The domain events of the match (`TurnPassed`, `MatchCompleted`, `MatchExpired`) create
  a **Notification** for each affected player.
- Each Notification has one **Delivery** per channel. Today only `IN_APP` deliveries are
  created; `EMAIL` is a declared channel without a sender.
- The web client shows a bell with an unread counter and learns about new notifications by
  polling.

**Why this change is plausible.**

- Matches are played turn by turn, and the players do not need to be online at the same time (see
  1). A player has 24 hours for a turn (`TURN_DEADLINE_HOURS`). After that, the expiry job ends
  the match: the player who missed the deadline loses, unless nobody has answered yet
  (`MatchExpired` with `missedByPlayerId`). Without a notification,
  a player can lose a match only because they did not know it was their turn.
- The component diagram of iteration 1 already has an external Notification Provider for e-mail
  or push. So new channels are expected, and the context must accept them without changing the
  rules that decide who is notified.
- The Match and Notification contexts must be able to change independently, so the contract
  between them must be explicit and small.

**Parts of the system affected.** Traced through the domain model and the components:

| Part                                                                                    | Change                                                                                                                                                                      |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Match`, `Round`, `PlayerAnswer`                                                        | None. `Match` already raises `TurnPassed`, `MatchCompleted` and `MatchExpired`. `Round` and `PlayerAnswer` are not read: the events carry what the notifications need.      |
| `Lobby`, `FriendChallenge`, `Player`, `Category`, `Question`                            | None. Notification refers to players and matches by ID only, and does not show category or question data.                                                                   |
| `Score`, `RewardProgress` (Gamification)                                                | None. Gamification subscribes to the same events on its own; the two contexts do not know each other.                                                                       |
| Event contract (`domain/shared/events`)                                                 | None. The handlers read only `eventId`, `matchId`, `playerIds`, `winnerId`, `missedByPlayerId` and, for a turn, `fromPlayerId`, `toPlayerId`, `roundNumber` and `deadline`. |
| New: `Notification` (aggregate root), `Delivery`, `NotificationType`, `DeliveryChannel` | New Notification context: domain, three handlers, relay job, `DeliverySender` port and `InAppSender`, repository.                                                           |
| Composition root (`main.ts`)                                                            | Three subscriptions to the event dispatcher and the start of the relay job.                                                                                                 |
| Backend API (HTTP)                                                                      | New routes `GET /api/notifications` and `POST /api/notifications/:id/read`.                                                                                                 |
| Client (React Web App)                                                                  | New bell component, polling hook (`useNotifications`) and a link in the header.                                                                                             |
| Database                                                                                | New tables `notification` and `notification_delivery`; no change to existing tables.                                                                                        |

**Situation before the change.** There was no notification code. The component diagram of
iteration 1 only had `<<use>>` arrows from Match and Social to an external Notification Interface,
and nothing behind them was built. A player saw that it was their turn only when they opened the
match list, so they could miss a turn and lose the match by expiry.

**Alternatives analysed.**

- **A. Direct calls.** The Match use cases (or a handler in the match transaction) call the
  provider for e-mail or push themselves.
- **B. Notification context with event subscription, transactional outbox and polling.** The
  context subscribes to the domain events, stores the Notification and its Deliveries in the
  transaction of the match, and a relay sends them afterwards. The client polls a small REST API.
- **C. Separate notification service with a message broker and push to the client.** Events go
  through a broker (e.g. RabbitMQ or Kafka), and the client holds a WebSocket or SSE connection.

#### 4.3.2 Coupling and cohesion analysis

The analysis follows Khononov, as in 4.1.

**Integrations per alternative.**

- **A. Direct calls.**
  - _A1, `AnswerQuestion` and `ExpireOverdueMatches` → provider._ **Strength:** functional. The
    match use cases would build the message, choose the address and channel, and decide when to
    retry, so they and the provider adapter change together. **Distance:** external system (the
    Notification Provider of the component diagram). **Volatility:** high. The provider is not
    chosen yet and e-mail is only planned, so every decision about it would reach the match code.
    Strong, far and volatile: global complexity.
  - _A2, match transaction → provider availability._ **Strength:** functional. A move saved by
    `AnswerQuestion` and its message must both happen or both fail, but the HTTP call to the
    provider cannot join the PostgreSQL transaction. **Distance:** external system.
    **Volatility:** high, because the provider can be slow or down at any time. A provider failure
    would either fail the player's move or lose the notification of their turn.
- **B. Notification context with outbox and polling.**
  - _B1, `notifyOnTurnPassed`, `notifyOnMatchCompleted`, `notifyOnMatchExpired` → events in
    `domain/shared/events`._ **Strength:** contract. The handlers read only the event fields listed
    in "Parts of the system affected", never `Match`, `Round` or the game rules. **Distance:**
    another module in the same deployable. **Volatility:** low. `TurnPassed`, `MatchCompleted` and
    `MatchExpired` existed before the Notification context; the only later change added
    `difficulty` and `scoringMode` for Gamification, which the handlers did not notice. Weak and
    stable over a module boundary: loose coupling.
  - _B2, `NotificationRecorder` ↔ `Notification`, `Delivery` and the `notification_delivery`
    outbox._ **Strength:** functional. Who is told what (`Notification.create`) and the state of
    each delivery (`PENDING` → `SENT` or `FAILED`) change together. **Distance:** the same module
    (`domain/notification` and `application/notification`). **Volatility:** high; a new type such
    as "friend challenge received" or the `EMAIL` channel changes both. Strong but close: this is
    cohesion, and such a change stays in the Notification module.
  - _B3, `RelayPendingDeliveries` → `DeliverySender`._ **Strength:** contract. The relay calls
    `send({ idempotencyKey, notification })` and only compares `channel`; it does not know how
    `InAppSender` works. **Distance:** the same module. **Volatility:** high, because `EmailSender`
    is the next channel. The volatile part sits behind the port, so the relay does not change when
    it is added.
  - _B4, `useNotifications` → `GET /api/notifications` and `POST /api/notifications/:id/read`._
    **Strength:** contract. The hook knows two routes, the JSON `{ items, unreadCount, cursor }`
    and an opaque cursor, not the tables or the domain classes. **Distance:** another deployable
    (browser and API). **Volatility:** medium. Polling may later become SSE or WebSocket, but that
    change stays between `useNotifications` and `notificationRoutes`.
- **C. Separate service with a broker.**
  - _C1, Match → broker → Notification service._ **Strength:** contract, the same events as in
    B1. **Distance:** another deployable, over the network. **Volatility:** low. Balanced like
    B1, but it adds a broker and a second service to run.
  - _C2, `match` table ↔ broker._ **Strength:** functional. The move and the message must be
    saved together (dual write). **Distance:** two separate systems. **Volatility:** high, because
    the broker can be down. This is global complexity again, and it is only solved with an outbox
    in the match database, which is the core of B.

| Integration                      | Strength   | Distance         | Volatility | Result                              |
| -------------------------------- | ---------- | ---------------- | ---------- | ----------------------------------- |
| A1 Match → provider              | functional | external system  | high       | **Global complexity**               |
| A2 Match transaction → provider  | functional | external system  | high       | **Global complexity**               |
| B1 Handlers → event contract     | contract   | other module     | low        | Balanced (loose coupling)           |
| B2 Handlers ↔ Notification model | functional | same module      | high       | Balanced (cohesion)                 |
| B3 Relay → `DeliverySender`      | contract   | same module      | high       | Balanced (volatility behind a port) |
| B4 Client → REST API             | contract   | other deployable | medium     | Balanced (loose coupling)           |
| C1 Match → broker → Notification | contract   | separate service | low        | Balanced, high infra cost           |
| C2 Match database ↔ broker       | functional | separate system  | high       | **Global complexity** (dual write)  |

**Summary.**

| Criterion                              | A                          | B                             | C                              |
| -------------------------------------- | -------------------------- | ----------------------------- | ------------------------------ |
| Balance                                | Global complexity (A1, A2) | Balanced                      | Dual write needs an outbox too |
| Notification sent if and only if saved | No                         | Yes (same transaction)        | Only with an outbox            |
| Effort and new infrastructure          | Low at first, high later   | Medium, no new infrastructure | High (broker, push gateway)    |
| Test without network                   | Hard                       | Good                          | Medium                         |

**Cohesion.** The "before" column describes the planned design of iteration 1 (the `<<use>>`
arrows), because no notification code existed.

| Criterion                          | Before (planned direct calls)              | After (Notification context)                               |
| ---------------------------------- | ------------------------------------------ | ---------------------------------------------------------- |
| Responsibility of Match            | Rules, and it would also send the messages | Only rules; it publishes events                            |
| Responsibility of Notification     | Does not exist                             | Create, store, deliver and read notifications (functional) |
| Reasons for Notification to change | -                                          | New channel, new notification type, delivery policy        |
| Rule "who is told what"            | Each service would decide when to notify   | One place maps events to recipients                        |

#### 4.3.3 Alternatives, decision, and consequences

The alternatives A–C are described in 4.3.1 and compared in 4.3.2.

> **Alternative B was chosen:** a **Notification context** that subscribes to the domain events of
> the Match context, stores each Notification with its Deliveries as a **transactional outbox**,
> and is read by the client through a **polling API with a cursor**.

**Justification.**

1. **Strong coupling stays close (B2).** The rules for recipients and the delivery state change
   together, and they are in one module.
2. **Weak coupling across the distance (B1, B4).** Notification depends only on the event contract
   and the client only on a small REST interface.
3. **The volatile parts are contained (B3, B4).** A new channel is a new adapter behind
   `DeliverySender`; a new transport for the client changes only `useNotifications` and the route.
   Neither change reaches the Match context.
4. **Sent if and only if saved.** The outbox rows are written in the transaction of the match; no
   distributed transaction is needed.
5. **No new infrastructure.** The relay is a polling job on the existing database. C remains
   possible later: only the transport changes.

**Pattern references.** The context is built around the _Transactional Outbox_
([microservices.io](https://microservices.io/patterns/data/transactional-outbox.html)). Its terms
are used in the code and diagrams: _Sender_ (the code that changes the state), _Database_,
_Message outbox_ (a table that stores the messages) and _Message relay_ (a process that reads the
outbox and publishes). The pattern guarantees that messages are sent if and only if the
transaction commits. The relay has two known implementations, _Polling publisher_ and
_Transaction log tailing_; because it "may publish a message more than once", consumers must be
idempotent. The smaller implementation decisions (D1 to D9), each with the options considered, are
recorded in [`decisions/notification.md`](decisions/notification.md); among them, the client polls
the REST API at a fixed interval with a cursor (D7, D8).

**Patterns used.** The patterns of the Notification context are described in section 5:

| Pattern              | Problem it solves here                                               | Section |
| -------------------- | -------------------------------------------------------------------- | ------- |
| Transactional Outbox | Save the match change and its notifications together, never one only | 5.9     |
| Polling Publisher    | Move the rows from the outbox to the channels without new infra      | 5.9     |

The context also builds on two patterns that are only cited here, not described again. It
subscribes to the _Domain Events_ ([Fowler](https://martinfowler.com/eaaDev/DomainEvent.html);
Evans, _Domain-Driven Design_) that the Match context publishes through the
[`InProcessEventDispatcher`](../apps/api/src/infrastructure/events/in-process-event-dispatcher.ts#L18-L24).
`Notification` is an _Aggregate_ with its `Delivery` rows, stored by a _Repository_
([Fowler, Aggregate](https://martinfowler.com/bliki/DDD_Aggregate.html);
[Fowler, Repository](https://martinfowler.com/eaaCatalog/repository.html)), as in 2.2.

**Accepted costs.**

- Delivery is **eventually consistent**: a notification appears after the next relay cycle (about
  1 s) and the next client poll (up to 5 s).
- Duplicates are possible at the relay, so consumers and senders must be idempotent.
- Polling creates constant (small) traffic, one request per open tab every 5 s.
- The handlers run in the request of the match: if one fails, the move fails.

**Open points.**

- Retention of old notifications and a limit of the table size.
- When to add the `EMAIL` channel, and a backoff policy for it.
- When to replace polling by SSE or WebSocket.
- Several relays: cursor lookback ([D9](decisions/notification.md)).

**Effect on the diagrams.**

| Decision                                                                              | Where it appears                                        |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `Notification`, `Delivery`, `NotificationType`, `DeliveryChannel`                     | `DomainModel.drawio` (package Notification)             |
| Notification Service (handlers, repository / outbox, message relay, `DeliverySender`) | `ComponentDiagram.drawio`                               |
| Match → events → Notification handlers → outbox → relay                               | `ComponentDiagram.drawio`                               |
| Web client → `GET /api/notifications`, `POST /api/notifications/:id/read`             | `ComponentDiagram.drawio` (Notifications API interface) |

The old arrows Match → Notification Interface and Social → Notification Interface were kept but
rerouted. The external Notification Interface is reused (future `EmailSender`).

**Implementation status: implemented** (code in 5.9, diagrams as listed above).

---

## 5. Existing design pattern instances

### 5.1 One overdue rule for the match and the database — Specification

#### Problem in context

The expiry job needs every overdue match from the database, and the match itself has to reject
moves after the deadline. Both must use the same rule: "a running match whose turn deadline has
passed". Before, this rule was written twice: in the domain, in `Match.isOverdue`
(`status === "STARTED" && deadline !== null && now >= deadline`), and as a copy in SQL, in the
MikroORM repository's `findOverdueIds` (`{ _status: "STARTED", _turnDeadline: { $lte: now } }`).
This is [_Duplicate Code_](https://refactoring.guru/smells/duplicate-code): the same knowledge written down twice.

- A change of the rule (e.g. a grace period, paused matches, or another rule for a real-time
  `PlayMode`, see 4.1) had to be made in two places.
- The tests could not catch a forgotten SQL change, because they use the in-memory repository,
  which called the domain rule.
- If the SQL finds _too many_ matches, nothing goes wrong: `ExpireOverdueMatches` checks each match
  again after locking it
  ([`expireIfOverdue`](../apps/api/src/application/expire-overdue-matches.ts#L26)). If it finds
  _too few_, those matches never expire, and nothing reports it.

#### The pattern: selection and implementation

**Pattern and rationale.** [_Specification_](https://martinfowler.com/apsupp/spec.pdf) (Evans and
Fowler, "Specifications", 1997; Evans, _Domain-Driven Design_, 2003, ch. 9).
The rule becomes an object of its own with `isSatisfiedBy(candidate)`. It can be used to check one
object and to select objects from a repository. For overdue matches, `OverdueMatch` defines the
domain predicate `isSatisfiedBy(candidate)`. `Match.isOverdue()` delegates to that specification
when checking one Match, and the in-memory repository calls `isSatisfiedBy()` when selecting
matches. The MikroORM repository does not call the predicate; it translates the specification's
state and time criteria (`state`, `now`) into a database query. The repository method takes the
specification instead of a date, so the rule a caller selects by is visible in its signature.
The matchmaking and catalog selection rules are also represented by specifications (see 6.1).

**Deviations from Evans and Fowler.** Their specifications share one interface and can be combined
with `and`, `or` and `not` (_Composite Specification_). `OverdueMatch` and the selection
specifications of 6.1 have separate, typed contracts and no combinators, because no caller
combines them. The combinable form is used for the badge conditions (5.3).

**Mapping to the implementation.**

| Pattern role                | Concrete implementation                                                                                                                      | Explanation                                                                                                                                                                                                                  |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Specification               | [`OverdueMatch`](../apps/api/src/domain/match/overdue-match.ts#L11-L25)                                                                      | A value object holding the moment (`now`) and the required state (`StartedState`).                                                                                                                                           |
| `isSatisfiedBy`             | [`OverdueMatch.isSatisfiedBy`](../apps/api/src/domain/match/overdue-match.ts#L18-L24)                                                        | The domain predicate for an individual match.                                                                                                                                                                                |
| Candidate                   | [`Match`](../apps/api/src/domain/match/match.ts#L27) via its getters `status` and `turnDeadline`                                             |                                                                                                                                                                                                                              |
| Check of one object         | [`Match.isOverdue`](../apps/api/src/domain/match/match.ts#L143-L145)                                                                         | Delegates to the specification; it is used to reject moves ([`requirePlayableRound`](../apps/api/src/domain/match/match.ts#L373-L380)) and to expire ([`expireIfOverdue`](../apps/api/src/domain/match/match.ts#L254-L255)). |
| Selection from a repository | [`MatchRepository.findIdsSatisfying`](../apps/api/src/domain/match/repositories.ts#L11)                                                      | Takes the specification instead of a date.                                                                                                                                                                                   |
| Selection in memory         | [`InMemoryMatchRepository.findIdsSatisfying`](../apps/api/test/support/in-memory-repositories.ts#L110-L112)                                  | Evaluates `isSatisfiedBy` directly.                                                                                                                                                                                          |
| Translation into a query    | [`MikroOrmMatchRepository.findIdsSatisfying`](../apps/api/src/infrastructure/persistence/repositories/mikro-orm-match.repository.ts#L25-L34) | Translates the specification's state and time criteria into `status = 'STARTED' AND turn_deadline <= now`; `MatchStateType` (5.4) turns the state into its name. A `NULL` deadline never matches `<=`.                       |
| Client                      | [`ExpireOverdueMatches`](../apps/api/src/application/expire-overdue-matches.ts#L15)                                                          | `findIdsSatisfying(new OverdueMatch(this.now()))`                                                                                                                                                                            |

**Illustration:**

```mermaid
classDiagram
  direction LR
  class OverdueMatch {
    +state = StartedState
    +now: Date
    +isSatisfiedBy(match: Match) bool
  }
  class Match {
    +isOverdue(now) bool
  }
  class MatchRepository {
    <<interface>>
    +findIdsSatisfying(spec: OverdueMatch) string[]
  }
  class MikroOrmMatchRepository
  class InMemoryMatchRepository
  class ExpireOverdueMatches
  Match ..> OverdueMatch : isOverdue delegates
  MatchRepository ..> OverdueMatch
  MikroOrmMatchRepository ..|> MatchRepository
  InMemoryMatchRepository ..|> MatchRepository
  MikroOrmMatchRepository ..> OverdueMatch : state, now → SQL
  InMemoryMatchRepository ..> OverdueMatch : isSatisfiedBy
  ExpireOverdueMatches --> MatchRepository
  ExpireOverdueMatches ..> OverdueMatch : creates
```

#### Consequences and alternatives

- **+** The rule exists once in the domain. Changing it means changing `OverdueMatch` and, if the
  criteria change, its translation in one class.
- **+** The rule has a name and its own tests, independent of the match flow.
- **−** The translation into SQL still has to match `isSatisfiedBy`. A test against Postgres would
  make this safe.
- **−** One more class, and the repository interface depends on it.

_Alternatives:_ documenting the SQL as a prefilter that may find too many but never too few
(the rule would still exist twice), and a contract test that runs the same cases against the
Postgres repository and against the domain.

The lobby and question selection rules use the same pattern; section 6.1 describes that
refactoring, its tests and the same limitation (the queries are not run against PostgreSQL).

### 5.2 Scoring rules chosen by the kind of match — Strategy

#### Problem in context

When a match is over, Gamification gives each player points: points per correct answer, plus a
win bonus for the winner. That fits a match against a random opponent. Between friends the win
bonus could be farmed with arranged games, so a friend challenge only gives the points per correct
answer. The rule therefore depends on the kind of match, and the one who creates the match knows
which rule applies. Written as conditionals on the game mode in Gamification, every new rule and
every new kind of match would change the same method. Tournaments, which should let their creator
choose the rule, and a bonus for fast answers are planned (see the consequences).

#### The pattern: selection and implementation

**Pattern and rationale.** [_Strategy_](https://refactoring.guru/design-patterns/strategy) (GoF).
Each scoring rule is a class behind the common interface `ScoringStrategy`. The **context** is
`FinishedMatch`: it is created with one strategy, holds it and delegates `pointsFor` to it, passing
itself as the argument (GoF: "the context can pass itself as an argument to Strategy operations").
Unlike a State object, the strategy does not change during the object's life. It is chosen from
outside, once, when the match is created.

**Deviations from GoF.** In GoF, "clients usually create and pass a ConcreteStrategy object to the
context". Here the client that makes the choice (matchmaking, friend challenge) does not hand
over an object but a name, `ScoringMode`.

**Mapping to the implementation.**

| Pattern role        | Concrete implementation                                                                                                                                                                                                                                                                                                           | Explanation                                                                                                                                                       |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Strategy            | [`ScoringStrategy`](../apps/api/src/domain/gamification/scoring-strategy.ts#L16-L18)                                                                                                                                                                                                                                              | `pointsFor(match, playerId)`                                                                                                                                      |
| Concrete strategies | [`RankedScoring`](../apps/api/src/domain/gamification/scoring-strategy.ts#L21-L25), [`FriendlyScoring`](../apps/api/src/domain/gamification/scoring-strategy.ts#L28-L32)                                                                                                                                                          | Ranked adds the win bonus, friendly does not; both use the points per answer ([`answerPoints`](../apps/api/src/domain/gamification/scoring-strategy.ts#L40-L42)). |
| Context             | [`FinishedMatch`](../apps/api/src/domain/gamification/finished-match.ts#L9): field [`scoring`](../apps/api/src/domain/gamification/finished-match.ts#L15), [`from(event, scoring?)`](../apps/api/src/domain/gamification/finished-match.ts#L23-L39), [`pointsFor`](../apps/api/src/domain/gamification/finished-match.ts#L58-L60) | Created with a strategy, holds it and delegates to it. Knows only the interface.                                                                                  |

**Illustration:**

```mermaid
classDiagram
  direction LR
  class FinishedMatch {
    -scoring: ScoringStrategy
    +pointsFor(playerId) int
  }
  class ScoringStrategy {
    <<interface>>
    +pointsFor(match, playerId) int
  }
  class SCORING_BY_MODE {
    RANKED: RankedScoring
    FRIENDLY: FriendlyScoring
  }
  FinishedMatch o--> ScoringStrategy : delegates
  ScoringStrategy <|.. RankedScoring
  ScoringStrategy <|.. FriendlyScoring
  FinishedMatch ..> SCORING_BY_MODE : from(event) looks up scoringMode
```

#### Consequences and alternatives

- **+** The rule is chosen where the knowledge is: by whoever creates the match. A tournament can
  choose ranked or friendly scoring without any change in Gamification. Friendly matches use
  `FriendlyScoring`; a future match type can select another strategy.
- **−** Because the choice crosses a context boundary as a name, a lookup table is still needed to
  restore the object. It lives next to the strategies, in the domain,
  because which object stands behind a mode is a game rule, not a technical choice.
- **−** For two rules that differ only in the bonus, a flag would be shorter today. The pattern
  only pays off once the planned rules (speed bonus, tournaments) exist.

_Alternatives:_ a conditional on the game mode in Gamification (shorter now, but Gamification would
decide for every kind of match, and a tournament could not choose).

### 5.3 Badge conditions as objects, nested like a tree — Specification and Composite

#### Problem in context

A badge is earned when a player has reached a goal: e.g. "win a match", "answer 20 questions
correctly", "win 5 matches _and_ answer 50 questions correctly", "play 10 matches _or_ answer 30
questions correctly". New badges should be added without changing the code that evaluates them,
and the web app must show how far along a player is for every badge in progress. A rule written as a
`switch` over badge kinds inside `RewardProgress` or `Badge` would change for every new goal, could
not be combined, and could not be stored as data. The rule also has to be kept in the database,
because badges are seeded rows, not code.

#### The pattern: selection and implementation

**Pattern and rationale.** Two patterns work together. Evans and Fowler describe this combination
themselves as _Composite Specification_ in their paper.

- [_Specification_](https://martinfowler.com/apsupp/spec.pdf) (Evans and Fowler; Evans, _Domain-Driven
  Design_, ch. 9): the rule is an object
  with `isSatisfiedBy(candidate)`. Here the candidate is the player's `RewardCounts` (matches played,
  matches won, correct answers). Besides the yes/no answer, every badge condition reports its
  `progress` from 0 to 1, which the "locked" (progress) list of the web app shows. The generic
  `Specification<T>` interface is used by badge conditions only (the other specifications are in
  5.1 and 6.1).
- [_Composite_](https://refactoring.guru/design-patterns/composite) (GoF): `AllOf` and `AnyOf` hold
  child conditions and are checked like a single one, so clients cannot tell a leaf from a tree and
  trees can nest. `AllOf` is satisfied when every child is and shows the progress of its
  furthest-behind child; `AnyOf` is satisfied when some child is and shows its furthest-ahead
  child.

`Badge` implements the `Reward` contract of Gamification: `appliesTo` is always true, and
`isCompletedBy(counts)` asks its condition. `RewardProgress` keeps the counts and does not know
that badges have conditions, so daily quests can implement `Reward` differently.

**Deviations from original patterns.** First, the leaves and the composites share one interface,
`Condition`, which plays the _Component_ role. It is a `Specification<RewardCounts>` with two more
members: `kind`, so that the tree can be saved, and `describe`, which gives the text shown in the
web app. Second, the composites get their children in the constructor and have no `add` or
`remove`, because a condition never changes after it is created.

**Mapping to the implementation.**

| Pattern role           | Concrete implementation                                                                                                                                                                                                                                | Explanation                                                                                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Specification          | [`Specification<T>`](../apps/api/src/domain/gamification/badge/specification.ts#L5-L9)                                                                                                                                                                 | `isSatisfiedBy(candidate)` and `progress(candidate)`.                                                                                                                                         |
| Component              | [`Condition`](../apps/api/src/domain/gamification/badge/conditions.ts#L8-L12)                                                                                                                                                                          | A `Specification<RewardCounts>` that can be stored (`kind`) and described.                                                                                                                    |
| Leaves                 | [`WinMatches`](../apps/api/src/domain/gamification/badge/conditions.ts#L36-L50), [`CorrectAnswers`](../apps/api/src/domain/gamification/badge/conditions.ts#L52-L66), [`PlayMatches`](../apps/api/src/domain/gamification/badge/conditions.ts#L68-L82) | "At least `n` of one count"; they share [`CountCondition`](../apps/api/src/domain/gamification/badge/conditions.ts#L15-L34).                                                                  |
| Composites             | [`AllOf`](../apps/api/src/domain/gamification/badge/conditions.ts#L108-L123), [`AnyOf`](../apps/api/src/domain/gamification/badge/conditions.ts#L126-L141)                                                                                             | Hold child conditions; `every` / `some` for the check, lowest / highest child for the progress.                                                                                               |
| Client                 | [`Badge`](../apps/api/src/domain/gamification/badge/badge.ts#L7-L34)                                                                                                                                                                                   | Holds one condition and delegates `isCompletedBy` to it.                                                                                                                                      |
| Use of the check       | [`RewardProgress.evaluate`](../apps/api/src/domain/gamification/reward-progress.ts#L66-L78)                                                                                                                                                            | Adds the match to the counts and completes the reward when `reward.isCompletedBy(counts)`.                                                                                                    |
| Storing the tree       | [`BadgeConditionType`](../apps/api/src/infrastructure/persistence/schemas/gamification/badge-condition.type.ts#L56-L73)                                                                                                                                | One `jsonb` column; a map from `kind` to class ([`CONDITION_BY_KIND`](../apps/api/src/infrastructure/persistence/schemas/gamification/badge-condition.type.ts#L18-L24)) rebuilds the objects. |
| The four seeded badges | [`badgesToSeed`](../apps/api/src/infrastructure/persistence/seed-badges.ts#L10)                                                                                                                                                                        | Built from the real domain objects, so no JSON is written by hand.                                                                                                                            |

**Illustration:**

```mermaid
classDiagram
  direction LR
  class Specification~T~ {
    <<interface>>
    +isSatisfiedBy(candidate) bool
    +progress(candidate) number
  }
  class Condition {
    <<interface>>
    +kind
    +describe() string
  }
  class WinMatches
  class CorrectAnswers
  class PlayMatches
  class AllOf {
    +children: Condition[]
  }
  class AnyOf {
    +children: Condition[]
  }
  class Badge {
    +condition: Condition
    +isCompletedBy(counts) bool
  }
  Specification <|-- Condition
  Condition <|.. WinMatches
  Condition <|.. CorrectAnswers
  Condition <|.. PlayMatches
  Condition <|.. AllOf
  Condition <|.. AnyOf
  AllOf o--> Condition : children
  AnyOf o--> Condition : children
  Badge --> Condition : delegates
```

#### Consequences and alternatives

- **+** A new badge is a new row with a tree of existing conditions; a new kind of goal is one new
  class and one entry in the map of `BadgeConditionType`. No evaluation code changes.
- **+** The check and the progress come from the same object, so the list of locked badges cannot
  disagree with the moment a badge is earned.
- **+** Conditions are tested alone, without matches or a database.
- **−** The conditions only see `RewardCounts`. A rule about something else (e.g. a category) needs
  another count or a Reward that uses `appliesTo`.

_Alternatives:_ a `switch` over a badge kind in `Badge` (shorter for four badges, but every new
goal edits it and nothing can be combined), and one column per rule (no nesting).

### 5.4 What a match allows depends on its status — State

#### Problem in context

A match goes through four statuses: `UPCOMING`, then `STARTED`, then `COMPLETED` or `EXPIRED`. What
a player may do, and how the result is decided, depends on the status:

- Only an upcoming match can be started.
- Choosing a category, showing a question and answering are only allowed while the match runs.
- Only a running match can be completed or expire.
- A completed match is won by the higher score. An expired one is won by the player who did _not_
  miss the deadline, whatever the scores.

Before, `Match` made these decisions with conditionals on its status string, spread over several
methods (_Switch Statements_). Section 6.2 lists where they were, their consequences, and the
refactoring that led to this pattern.

#### The pattern: selection and implementation

**Pattern and rationale.** [_State_](https://refactoring.guru/design-patterns/state) (GoF): `Match`
holds a state object, one class per status, and delegates every status-dependent decision to it.
Each state defines its own transitions, so an illegal transition throws. Actions are forbidden by
default (e.g. `complete` or `expire`), so a state overrides only what it allows. The queries
`isOver` and `winner` are abstract, so every state must answer them. The database keeps the plain
`status` column and converts it to and from the state object.

**Deviations from GoF.** In GoF a state object changes the state of its context itself. Here a
transition returns the successor state, and `Match` assigns it. The states hold no data and no
reference to the match; a query that needs the match, such as `winner(match)`, gets it as an
argument.

**Mapping to the implementation.**

| Pattern role    | Concrete implementation                                                                                                                                                                                                                                                                          | Explanation                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Context         | [`Match._state`](../apps/api/src/domain/match/match.ts#L30)                                                                                                                                                                                                                                      | Its behaviour depends on the status and delegates it to the state. |
| State           | [`MatchState`](../apps/api/src/domain/match/match-state.ts#L14-L43)                                                                                                                                                                                                                              | Declares the status-dependent operations.                          |
| Concrete States | [`UpcomingState`](../apps/api/src/domain/match/match-state.ts#L45-L59), [`StartedState`](../apps/api/src/domain/match/match-state.ts#L61-L87), [`CompletedState`](../apps/api/src/domain/match/match-state.ts#L89-L104), [`ExpiredState`](../apps/api/src/domain/match/match-state.ts#L106-L117) | Each class implements a status.                                    |
| Transition      | [`start`](../apps/api/src/domain/match/match-state.ts#L56-L58), [`complete`](../apps/api/src/domain/match/match-state.ts#L80-L82), [`expire`](../apps/api/src/domain/match/match-state.ts#L84-L86)                                                                                               | The state returns its successor.                                   |

**Illustration:**

```mermaid
stateDiagram-v2
  direction LR
  [*] --> UPCOMING : Match.create
  UPCOMING --> STARTED : start()
  STARTED --> COMPLETED : complete()
  STARTED --> EXPIRED : expire()
  COMPLETED --> [*]
  EXPIRED --> [*]
```

```mermaid
classDiagram
  direction TB
  class Match {
    -_state: MatchState
  }
  class MatchState {
    <<abstract>>
    +isOver() bool*
    +winner(match) string*
    +start() MatchState
    +currentRound(rounds) Round
    +playableRound(rounds) Round
    +complete() MatchState
    +expire() MatchState
  }
  class UpcomingState {
    +isOver() bool
    +winner(match) string
    +start() MatchState
  }
  class StartedState {
    +isOver() bool
    +winner(match) string
    +currentRound(rounds) Round
    +playableRound(rounds) Round
    +complete() MatchState
    +expire() MatchState
  }
  class CompletedState {
    +isOver() bool
    +winner(match) string
  }
  class ExpiredState {
    +isOver() bool
    +winner(match) string
  }
  Match --> MatchState
  MatchState <|-- UpcomingState
  MatchState <|-- StartedState
  MatchState <|-- CompletedState
  MatchState <|-- ExpiredState
```

#### Consequences and alternatives

- **+** The rules of one status are in one class. The rule "An expired match is won by the player
  who did not miss the deadline" is only in
  [`ExpiredState.winner`](../apps/api/src/domain/match/match-state.ts#L113-L116), and the score
  comparison only in
  [`CompletedState.winner`](../apps/api/src/domain/match/match-state.ts#L97-L103).
- **+** `Match` has no status guards any more. Every move (choose a category, show a question,
  answer) goes through [`requireCurrentRound`](../apps/api/src/domain/match/match.ts#L382-L384), so
  a move on an upcoming or finished match is rejected in one place. `start()` on a running match or
  `complete()` on an expired one throws a `CONFLICT` from the base class, because those states do
  not override the method.
- **+** A new status such as `FORFEITED` (from 6.2) is a `ForfeitedState` with `isOver` and
  `winner`, a `forfeit()` in `StartedState`, and an entry in
  [`STATE_BY_STATUS`](../apps/api/src/infrastructure/persistence/schemas/match-state.type.ts#L12-L17).
  The compiler reports a missing query or map entry. A forgotten action
  throws instead of silently doing nothing. The existing states do not change.
- **−** Five classes (the base class and four states) replace the conditionals. `UpcomingState`
  and `StartedState` only answer `false`/`null` to the queries. The pattern pays off with the next status, not yet now.
- **−** The transitions are spread over the state classes. The state diagram above is the only
  place where they can be seen together.
- **−** The persistence needs a custom type
  ([`MatchStateType`](../apps/api/src/infrastructure/persistence/schemas/match-state.type.ts#L19-L37))
  to convert the column to a state and back, and `OverdueMatch` now holds a `StartedState` instead of
  the string `"STARTED"`. An unknown value in the column only fails when the match is loaded.

_Alternatives:_

- Keep the `if`s on the status string: the least code, but the smell stays, and a new status such
  as `FORFEITED` would have to be added to `start`, `isOver`, `activeRound` and `winner` by hand,
  where a missed place is a bug that nothing reports.
- An exhaustive `switch` on the `MatchStatus` union with a `never` check in each method: the
  compiler then reports a forgotten case as well, without new classes. The rules stay sorted by
  method instead of by status, so the rules of one status are still spread over `Match`, and the
  _Switch Statements_ smell (6.2) stays.

### 5.5 One transaction rule for all use cases — Decorator

#### Problem in context

Almost every use case that changes data has to run in one database transaction: either the whole
move is saved, or nothing is. Before the refactoring, each of these use cases took a `Transaction` in its
constructor and wrapped its whole body in `this.transaction.run(async () => { ... })`. That was
the same three lines in ten classes (see 6.6 for the exact places).

- The use case classes mixed two things: the game rule they implement and the technical decision
  "this runs in a transaction".
- Forgetting the wrapper in a new use case would not fail any test that uses the in-memory
  repositories, but in production the changes would no longer be saved together.
- Changing the policy, e.g. retrying on a serialization error, would mean editing every use case.

There is one exception: `ExpireOverdueMatches` needs one transaction _per match_, so that one
broken match does not stop the others from expiring. A single rule for all use cases must
therefore still allow a use case to handle transactions itself.

#### The pattern: selection and implementation

**Pattern and rationale.** [_Decorator_](https://refactoring.guru/design-patterns/decorator)
(GoF, structural): a wrapper object has the same interface as the object it wraps, forwards the
call and adds behaviour before and after it. Here the added behaviour is "run inside a
transaction". `Transactional` has the same `execute(...)` method as a use case, so the HTTP routes
and event handlers call it like the use case itself and do not know that a transaction is
involved. The wrapping happens once, in the composition root, which is the place that already
decides how the application is put together.

We chose Decorator instead of the alternatives below mainly because it keeps the use case
classes unchanged apart from deleting the wrapper, and because the exception
(`ExpireOverdueMatches`) is simply a use case that is _not_ wrapped.

**Deviations from GoF.**

- GoF has an abstract `Decorator` class between the component and the concrete decorators. We
  have only one decorator, so we left it out; GoF names this case ("there's no need to define an
  abstract Decorator class when you only need to add one responsibility").
- The use cases do not declare `implements Executable`. TypeScript checks the shape structurally,
  so any class with a matching `execute` can be wrapped.

**Mapping to the implementation.**

| Pattern role        | Concrete implementation                                                                                                                                                    | Explanation                                                                                                                                                                   |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Component           | [`Executable<Args, Result>`](../apps/api/src/application/transactional.ts#L4-L6)                                                                                           | The interface both the use cases and the decorator have: `execute(...args)`.                                                                                                  |
| Concrete components | e.g. [`ChooseCategory`](../apps/api/src/application/choose-category.ts), [`AnswerQuestion`](../apps/api/src/application/answer-question.ts), `InviteFriend`, `ClaimReward` | Only contain the use case logic; no `Transaction` dependency any more.                                                                                                        |
| Decorator           | [`Transactional`](../apps/api/src/application/transactional.ts#L9-L18)                                                                                                     | Holds the wrapped use case and the `Transaction`.                                                                                                                             |
| Added behaviour     | [`Transactional.execute`](../apps/api/src/application/transactional.ts#L15-L17)                                                                                            | `transaction.run(() => useCase.execute(...args))`; result and errors are passed through unchanged.                                                                            |
| Client / wiring     | [`createUseCases`](../apps/api/src/application/index.ts#L140-L186)                                                                                                         | Wraps ten use cases plus `EnsureDailyQuests`, and the notification  use cases in `createNotificationUseCases`; `ExpireOverdueMatches` stays unwrapped and keeps its own loop. |

**Illustration:**

```mermaid
classDiagram
  direction LR
  class Executable~Args, Result~ {
    <<interface>>
    +execute(...args) Promise~Result~
  }
  class Transactional {
    -useCase: Executable
    -transaction: Transaction
    +execute(...args) Promise~Result~
  }
  class ChooseCategory {
    +execute(...)
  }
  class AnswerQuestion {
    +execute(...)
  }
  class Transaction {
    <<interface>>
    +run(work) Promise
  }
  Executable <|.. Transactional
  Executable <|.. ChooseCategory
  Executable <|.. AnswerQuestion
  Transactional o--> Executable : wraps
  Transactional --> Transaction : run
```

#### Consequences and alternatives

- **+** The transaction rule is written once. A use case class now only says what happens in the
  game; deciding the transaction boundary is part of wiring the application.
- **+** The decorator can be tested on its own
  ([`transactional.test.ts`](../apps/api/test/application/transactional.test.ts): forwards
  arguments and result, runs exactly once inside the transaction, passes errors on).
- **+** A second policy (e.g. logging or retry) can be added as another decorator around the
  same use case without touching it.
- **−** Reading a use case class no longer shows that it runs in a transaction; you have to look
  at `createUseCases`. Forgetting to wrap a new use case there is still possible.
- **−** One more indirection when debugging a call.

_Alternatives:_

- **Keep `transaction.run` in every use case.** Most explicit, but it is the duplication we
  wanted to remove.
- **A transaction middleware in the HTTP layer.** One place as well, but the event handlers and
  the expiry job do not go through HTTP, and the HTTP layer would decide about persistence.
- **An abstract `UseCase` base class** with a template method that opens the transaction and
  calls an abstract `doExecute`. This forces every use case into one inheritance hierarchy, and
  `ExpireOverdueMatches` would have to work around its own base class. Composition keeps it
  optional.

### 5.6 Count-based badge conditions — Template Method

#### Problem in context

Three badge conditions count something: "win _n_ matches", "answer _n_ questions correctly",
"play _n_ matches". They differ only in _which_ counter they read from `RewardCounts` and in their
wording. The steps around it are the same for all three: the condition is met when the count
reaches _n_, and the progress shown in the badge list is `count / n`, capped at 1. If every class
wrote these steps itself, a change such as a different progress formula would have to be made
three times, and a fourth condition could get it wrong.

The same problem existed in our first daily quest implementation
([`ffe3868`](https://github.com/thielpa/DOO-2627/commit/ffe386892406d9e4b5fddb50920396395ad8e169)):
the abstract [`DailyQuest`](https://github.com/thielpa/DOO-2627/blob/72c29bcceaeec65ed8ba89d94e96fd30e11121b1/apps/api/src/domain/gamification/quest/daily-quest.ts#L41-L57)
fixed `isCompletedBy` and `progressOf` and called an abstract `measure(counts)`, implemented by
`PlayMatchesQuest`, `WinMatchesQuest` and `CorrectAnswersQuest`. That was also a Template Method.
It was removed by the refactoring in 6.5, because the quest subclasses mirrored the badge
subclasses;
the badge conditions keep the pattern.

#### The pattern: selection and implementation

**Pattern and rationale.**
[_Template Method_](https://refactoring.guru/design-patterns/template-method) (GoF, behavioural):
the base class defines the fixed steps of an algorithm and leaves one step to its subclasses.
`CountCondition` fixes `isSatisfiedBy` and `progress`; both call the abstract `countOf(counts)`.
Each subclass only says which counter it reads and how it describes itself. The subclasses do not
change the comparison or the progress formula, so all count conditions behave the same way.

**Deviations from GoF.** GoF separates _primitive operations_, which subclasses must implement, from
_hooks_, which they may override. `CountCondition` has only primitive operations (`countOf`,
`describe`) and no hooks. GoF also suggests making the template method non-overridable; TypeScript
has no `final`, so this is only a convention here.

**Mapping to the implementation.**

| Pattern role        | Concrete implementation                                                                                                                                                                                                                                | Explanation                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Abstract class      | [`CountCondition`](../apps/api/src/domain/gamification/badge/conditions.ts#L15-L34)                                                                                                                                                                    | Not exported; only the three subclasses below can be created.                                            |
| Template methods    | [`isSatisfiedBy`](../apps/api/src/domain/gamification/badge/conditions.ts#L27-L29), [`progress`](../apps/api/src/domain/gamification/badge/conditions.ts#L31-L33)                                                                                      | `countOf(counts) >= n` and `min(1, countOf(counts) / n)`.                                                |
| Primitive operation | [`countOf`](../apps/api/src/domain/gamification/badge/conditions.ts#L24) (and `describe`)                                                                                                                                                              | The step the subclasses fill in.                                                                         |
| Concrete classes    | [`WinMatches`](../apps/api/src/domain/gamification/badge/conditions.ts#L36-L50), [`CorrectAnswers`](../apps/api/src/domain/gamification/badge/conditions.ts#L52-L66), [`PlayMatches`](../apps/api/src/domain/gamification/badge/conditions.ts#L68-L82) | Read `matchesWon`, `correctAnswers` and `matchesPlayed`.                                                 |
| Client              | [`Badge.isCompletedBy` / `progressOf`](../apps/api/src/domain/gamification/badge/badge.ts#L26-L33)                                                                                                                                                     | Calls the condition without knowing which subclass, or whether it is a leaf or an `AllOf`/`AnyOf` (5.3). |

**Illustration:**

```mermaid
classDiagram
  direction TB
  class Condition {
    <<interface>>
    +isSatisfiedBy(counts) bool
    +progress(counts) number
    +describe() string
  }
  class CountCondition {
    <<abstract>>
    +n: number
    +isSatisfiedBy(counts) bool
    +progress(counts) number
    #countOf(counts)* number
  }
  Condition <|.. CountCondition
  CountCondition <|-- WinMatches
  CountCondition <|-- CorrectAnswers
  CountCondition <|-- PlayMatches
  note for CountCondition "isSatisfiedBy: countOf(counts) >= n\nprogress: min(1, countOf(counts) / n)"
```

#### Consequences and alternatives

- **+** The threshold and progress rule is written once; a new count condition (e.g. "win 3
  matches in a row" once that counter exists) only implements `countOf` and `describe`.
- **+** It fits together with the Composite in 5.3: `CountCondition` subclasses are the leaves of
  the condition tree.
- **−** Inheritance: every count condition is a class, even though it only differs in one field.
- **−** The base class constructor also validates `n`, so the subclasses depend on that detail.

_Alternatives:_ one class `CountCondition(counter, n)` that takes the counter name as data. This
is what the daily quests use now (6.5). For badges we kept the subclasses, because each
condition is persisted with its `kind` and has its own wording in `describe()`, and changing the
stored badge conditions would have needed a data migration for little gain.

### 5.7 Each question type shows, reads and measures answers its own way — Strategy

#### Problem in context

Scenario 4.2 adds text-entry and word-order questions next to multiple choice. Every question,
whatever its type, goes through the same steps in a round: it is shown, the player answers, the
answer is measured, and the solution is revealed. Each type does every one of these steps
differently:

| Step                    | Multiple choice                         | Text entry                                                               | Word order                         |
| ----------------------- | --------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------- |
| Show the question       | the text and 4 options, without the key | only the text                                                            | the text and the words, sorted A–Z |
| Read the player's input | an `optionId` of this question          | a typed text of at most 200 characters                                   | the words in the player's order    |
| Measure the answer      | right option or not (1 or 0)            | word by word, one typo per word of 4+ letters ("die Rechnug" gives 0.91) | exactly the right order or not     |
| Reveal the solution     | the correct option                      | the first accepted spelling                                              | the sentence                       |
| Time limit              | 10 s                                    | 20 s                                                                     | 20 s                               |

Before, the only type was hard-wired: `Question` owned exactly four options, and an answer was an
`optionId` in every layer
([_Primitive Obsession_](https://refactoring.guru/smells/primitive-obsession)). With a type field
and conditionals (alternative A in 4.2), the table above would be spread over four `switch`
statements in three layers (HTTP, application and domain): in `ShowQuestion` (the view), in the HTTP route (reading the input), in
`Question` (measuring) and in `AnswerQuestion` (the solution). `Question` would also carry nullable
fields that make sense for only one type each (options, spellings, words). A fourth type would
change all four places, and a forgotten `case` would only show up at runtime. The Match, however,
does not care about any of this: to count the score it only needs to know how good an answer was.

#### The pattern: selection and implementation

**Pattern and rationale.** [_Strategy_](https://refactoring.guru/design-patterns/strategy) (GoF), as
decided in 4.2.3. Refactoring.guru names two situations for it, and both match the problem:

- "Use the Strategy when you have a lot of similar classes that only differ in the way they execute
  some behavior." The three types run the same steps (the rows of the table), but each runs them in
  its own way (the columns).
- "Use the pattern when your class has a massive conditional statement". These are the four
  `switch` statements of alternative A.

Refactoring.guru's example is a navigator app: each routing algorithm (road, walking, public
transport) gets its own class behind one interface instead of making the navigator class bigger with
every new algorithm. Here, each column of the table becomes a class behind the interface
`QuestionType`, and each row becomes one of its methods. The **context** is `Question`: it has
exactly one type and delegates to it. It keeps what all types share: the text, the category and the
time rule (no answer or a late one is worth nothing). The Match does not see the type at all: it
passes the player's answer to the question and stores it with the accuracy that comes back, whatever
the type.

Each type has a `kind`, its name (`"MULTIPLE_CHOICE"`, `"TEXT_ENTRY"`, `"WORD_ORDER"`). The
answers themselves are small value objects that carry the same `kind` as a tag, e.g.
`{kind: "TEXT_ENTRY", text}`, so an answer says which type it belongs to. Section 5.8 explains why
they are value objects.

The client does not send the type: it sends only the fields, e.g. `{optionId}`, because the
question already knows its type. The type of the question reads the fields and adds the tag
(`readAnswer`). Tagged, the answer is stored in `PlayerAnswer` and returned to the client as
`given` and `solution`, so the feedback view can tell the types apart by `kind`, like the question
views.

Each type defines its answer and view next to it, and the strategy is generic over both:
`MultipleChoice implements QuestionType<ChosenOption, MultipleChoiceView>` only ever gets a
`ChosenOption`, so no type has to ask which answer it was given. That check is done once, by the
context: `Question.accuracy` compares the answer's `kind` with its own type's `kind` (HTTP 409 if
they differ) before it delegates. Each type does two things with its answer:

1. `readAnswer` reads the fields from the request (e.g. `text` is a string of at most 200 characters).
   The HTTP route only checks that there is an answer and does not know any type, so a new type does
   not add a `case` there (no [_Switch Statements_](https://refactoring.guru/smells/switch-statements) smell). A field that cannot be read is
   `DomainError("INVALID")`, HTTP 400.
2. `accuracy` checks that the answer fits the question (the option belongs to it, the words are
   exactly its tiles; HTTP 409 otherwise) and measures it. Only the type knows the question's data.

**Mapping to the implementation.**

| Pattern role        | Concrete implementation                                                                                                                                                                                                                                          | Explanation                                                        |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Strategy            | [`QuestionType<TAnswer, TView>`](../apps/api/src/domain/catalog/question-type/question-type.ts#L11-L21)                                                                                                                                                          | One member per row of the table.                                   |
| Concrete strategies | [`MultipleChoice`](../apps/api/src/domain/catalog/question-type/multiple-choice.ts#L13-L53), [`TextEntry`](../apps/api/src/domain/catalog/question-type/text-entry.ts#L11-L93), [`WordOrder`](../apps/api/src/domain/catalog/question-type/word-order.ts#L7-L53) | One per column. Each validates its own data in the constructor.    |
| Context             | [`Question`](../apps/api/src/domain/catalog/question.ts#L16): field `type`, [`readAnswer`](../apps/api/src/domain/catalog/question.ts#L30-L34), [`accuracy`](../apps/api/src/domain/catalog/question.ts#L36-L43)                                                 | Checks the answer's `kind`, delegates, then applies the time rule. |

**Illustration:**

```mermaid
classDiagram
  direction LR
  class Question {
    +type: QuestionType
    +readAnswer(input) Answer
    +accuracy(answer, timeNeededMs) number
  }
  class QuestionType~TAnswer, TView~ {
    <<interface>>
    +kind
    +timeLimitMs
    +view() TView
    +readAnswer(fields) TAnswer
    +solution() TAnswer
    +accuracy(answer: TAnswer) number
  }
  class Match {
    +answer(playerId, question, answer, now) PlayerAnswer
  }
  Question *--> QuestionType : delegates
  QuestionType <|.. MultipleChoice
  QuestionType <|.. TextEntry
  QuestionType <|.. WordOrder
  Match ..> Question : accuracy
```

#### Consequences and alternatives

- **+** A new type (e.g. listening) is one file (class, answer and view), one entry in
  `AnyQuestionType`, its mapping entry and its client view. The Match, its events and the use cases
  do not change.
- **+** The rules of one type are in one class and can be tested without a match.
- **−** The client still needs one input and one feedback view per type (accepted in 4.2.3).
- **−** The mapping in `QuestionTypeType` has to know every question type, like the one for badge
  conditions. Loading is checked by the compiler (a `Record` over all kinds), but saving is an
  `instanceof` chain, so a type missing there only fails at runtime, the same weakness this section
  holds against alternative A.
- **−** A new type needs a new answer, so the types and the answers form two parallel sets, as in
  [_Parallel Inheritance Hierarchies_](https://refactoring.guru/smells/parallel-inheritance-hierarchies).
  The pairing is essential, because the types take differently shaped data (an option, a text,
  words), so the smell stays, but it is contained: each answer is in the same file as its type,
  bound to it as the type parameter `TAnswer` and tagged with the type's own `kind`
  (`MultipleChoice["kind"]`), and the union `Answer` is derived from `AnyQuestionType`. A type
  without a matching answer does not compile. Fowler's refactoring (move methods and fields until
  one hierarchy disappears) does not apply, because the answers have no methods to move.

_Alternatives:_ see 4.2.1. A type field with `switch`es (A) or subclasses of `Question` (C).

_Further patterns, considered and rejected because they would not solve a problem here:_

- **Factory Method** (a creator class per type that builds the answer). `readAnswer` already is an
  operation of the strategy, and the answer is a plain value without behaviour, so there is no
  product hierarchy for a creator to choose from. A separate creator would decouple nothing.
- **Template Method** (a shared `evaluate` frame in an abstract base class). The only shared
  steps are "no answer" and "too late", which is the time rule `Question` already owns.
- **Chain of Responsibility for typed answers.** The check would be a chain of handlers that
  accept, reject or pass on (exact, normalized, one typo). The rules are fixed and are not
  configured per question, and once the word-by-word comparison makes wrong articles fail by
  itself, no handler has to stop the chain. One method of about 20 lines does the same.

### 5.8 An answer without identity, shared safely — Value Object

#### Problem in context

Before, an answer was the
[`optionId`](https://github.com/thielpa/DOO-2627/blob/ffe386892406d9e4b5fddb50920396395ad8e169/apps/api/src/domain/match/player-answer.ts#L6)
of the chosen
[`AnswerOption`](https://github.com/thielpa/DOO-2627/blob/ffe386892406d9e4b5fddb50920396395ad8e169/apps/api/src/domain/catalog/answer-option.ts#L1-L7)
(commit `ffe3868`). Text entry and word order have no
option to point to, so the answer needs a type of its own. Three questions decide its shape:

1. **Does it need an identity?** Two players who type "die Rechnug" gave the same answer. Nobody
   ever asks _which_ answer it was: no use case looks one up, changes it or points to it. It only
   exists inside a `PlayerAnswer` of the `Match` aggregate.
2. **Can it be shared safely?** In one request the same object goes from `readAnswer` through
   `Match.answer` and `Question.accuracy` into `PlayerAnswer.given` and back to the client.
   `PlayerAnswer` relies on _the stored accuracy is the accuracy of the stored answer_. If any of
   these places changed the answer after it was measured, nothing would notice.
3. **How is it stored?** As loose fields on `PlayerAnswer` (`optionId?`, `text?`, `words?`), most
   would be empty and nothing would say which belong together.

#### The pattern: selection and implementation

**Pattern and rationale.** [_Value Object_](https://martinfowler.com/bliki/ValueObject.html) (Evans,
_Domain-Driven Design_, 2003, ch. 5): "An
object that represents a descriptive aspect of the domain with no conceptual identity is called a
VALUE OBJECT." Each of Evans' rules answers one question:

- **No identity** (1): "Don't give it any identity and avoid the design complexities necessary to
  maintain ENTITIES." `Answer` has no id and it is only an attribute of the `PlayerAnswer` it
  belongs to.
- **Immutable** (2): "In order for an object to be shared safely, it must be immutable." All fields
  are `readonly`, so every place uses the same object without copying and `accuracy` always
  belongs to `given`.
- **A conceptual whole** (3): "The attributes that make up a VALUE OBJECT should form a conceptual
  whole." The `kind` tag and the fields form one answer, e.g. `{kind: "WORD_ORDER", words}`, so
  `PlayerAnswer` has one attribute `given` instead of three nullable ones. It is stored "in the
  table of the ENTITY that owns it": as JSON inside the match row, with no table and no id column.

**Deviations from Evans.** Evans says to "give it related functionality". `Answer` has none, because
reading, measuring and revealing an answer all need the question's data, so they belong to the type
(5.7). An `Answer` is therefore a plain `readonly` type, not a class, which the client and the JSON
column use as it is. TypeScript cannot stop code from writing an answer as a literal, but input from
the client only enters the domain through `readAnswer`, which checks it. Answers loaded from the
database are not checked again, because only `readAnswer` wrote them.

**Mapping to the implementation.**

| Pattern role  | Concrete implementation                                                                                                                                                                                                                                                                                                    | Explanation                                                                                                                             |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Value Object  | [`Answer`](../apps/api/src/domain/catalog/question-type/answer.ts#L5): [`ChosenOption`](../apps/api/src/domain/catalog/question-type/multiple-choice.ts#L7), [`TypedText`](../apps/api/src/domain/catalog/question-type/text-entry.ts#L8), [`OrderedWords`](../apps/api/src/domain/catalog/question-type/word-order.ts#L4) | No id, all fields `readonly`, `kind` and fields in one object.                                                                          |
| Owning entity | [`PlayerAnswer`](../apps/api/src/domain/match/player-answer.ts#L5-L13), attribute [`given`](../apps/api/src/domain/match/player-answer.ts#L9); stored by [`PlayerAnswerSchema.given`](../apps/api/src/infrastructure/persistence/schemas/match.schema.ts#L13)                                                              | Identified by player and question ([`Round.hasAnswered`](../apps/api/src/domain/match/round.ts#L49-L51)). It stores the answer as JSON. |

**Illustration:**

```mermaid
classDiagram
  direction LR
  class PlayerAnswer {
    +given: Answer | null
    +accuracy: number
  }
  class Answer {
    <<union, value object>>
  }
  class ChosenOption {
    +kind = "MULTIPLE_CHOICE"
    +optionId: string
  }
  class TypedText {
    +kind = "TEXT_ENTRY"
    +text: string
  }
  class OrderedWords {
    +kind = "WORD_ORDER"
    +words: string[]
  }
  Match *-- PlayerAnswer : via Round
  PlayerAnswer *-- Answer : given
  Answer <|-- ChosenOption
  Answer <|-- TypedText
  Answer <|-- OrderedWords
  QuestionType ..> Answer : reads and measures
```

#### Consequences and alternatives

- **+** No id, table or lifecycle for something nobody looks up: storing the match stores its answers.
- **+** One object flows from `readAnswer` to the response, and the stored accuracy always belongs to
  the stored answer.
- **+** Plain JSON: API, client and database use it without mapping.
- **−** Immutability is only checked by the compiler (`readonly`), not at runtime.
- **−** Answer logic is not in the answer but in the types.

_Alternatives:_

- **Answer as an entity** (own table and id). Evans: attaching identity to objects that do not need
  it can "add analytical work, and muddle the model by making all objects look the same."
- **Loose fields on `PlayerAnswer`.** The [_Primitive Obsession_](https://refactoring.guru/smells/primitive-obsession)
  from before, extended to three types.
- **Answer classes with behaviour.** An answer cannot measure itself without the question's data
  (see the deviations above).

### 5.9 Telling the player without tying delivery to the match transaction — Transactional Outbox with Polling Publisher

#### Problem in context

When a turn passes, the player whose turn it is must be notified. The notification may only exist
if the match change was saved (else the player is told about something that did not happen), and a
saved match change must not lose its notification. A call to an external system inside the
transaction cannot be rolled back, and a call after the commit can be lost if the process dies.
Writing to the database and to a channel are two writes with no common transaction (a _dual
write_).

#### The pattern: selection and implementation

**Pattern and rationale.**
[_Transactional Outbox_](https://microservices.io/patterns/data/transactional-outbox.html)
(Richardson, _Microservices Patterns_, Manning 2018, ch. 3): the message is stored in a table of
the same database, in the same transaction as the state change; a _Message relay_ later reads the
table and publishes. We use the
[_Polling Publisher_](https://microservices.io/patterns/data/polling-publisher.html) variant of
the relay: a job that queries the table at an interval. It needs no new infrastructure, unlike
_transaction log tailing_.

**Deviations from the pattern.**

- Richardson's outbox is a generic message table. Here the outbox rows are the `Delivery` entities
  of the domain model, so a message also has a state and an attempt count.
- The relay does not publish to a message broker but calls the sender of each channel directly.

**Mapping to the implementation.**

| Pattern role      | Concrete implementation                                                                                                                                                                                                                                                                                                                                                                                           | Explanation                                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Sender            | [`notifyOnTurnPassed`](../apps/api/src/application/notification/notify-on-turn-passed.ts#L5-L19), [`notifyOnMatchCompleted`](../apps/api/src/application/notification/notify-on-match-completed.ts#L5-L20), [`notifyOnMatchExpired`](../apps/api/src/application/notification/notify-on-match-expired.ts#L8-L24), via [`NotificationRecorder.record`](../apps/api/src/application/notification/notify.ts#L23-L42) | Handlers run in the match transaction and write the Notification and its `PENDING` Deliveries.         |
| Message outbox    | Table `notification_delivery`, rows with status `PENDING` ([schema](../apps/api/src/infrastructure/persistence/schemas/notification.schema.ts#L42-L72)); a [partial index](../apps/api/src/infrastructure/persistence/schemas/notification.schema.ts#L66-L71) serves the relay query                                                                                                                              | The outbox is part of the model: a `Delivery` is a message with state and attempt count.               |
| Message relay     | [`RelayPendingDeliveries.execute`](../apps/api/src/application/notification/relay-pending-deliveries.ts#L27-L50)                                                                                                                                                                                                                                                                                                  | One cycle: claim a batch, one attempt each, record the result; one transaction (`Transactional`, 5.5). |
| Polling publisher | [`startNotificationRelayJob`](../apps/api/src/jobs/notification-relay-job.ts#L13-L33), started in [`main.ts`](../apps/api/src/main.ts#L51-L55); [`claimPendingDeliveries`](../apps/api/src/infrastructure/persistence/repositories/mikro-orm-notification.repository.ts#L101-L110) uses `FOR UPDATE SKIP LOCKED`                                                                                                  | Interval `NOTIFICATION_RELAY_INTERVAL_MS` (1000); a `running` flag prevents overlapping cycles.        |
| Retry policy      | [`Delivery.recordFailure`](../apps/api/src/domain/notification/delivery.ts#L67-L76)                                                                                                                                                                                                                                                                                                                               | Fixed interval: one attempt per cycle; after 5 attempts the delivery is `FAILED`.                      |

**Illustration:**

```mermaid
sequenceDiagram
  participant UC as :AnswerQuestion
  participant D as :InProcessEventDispatcher
  participant H as :notifyOnTurnPassed
  participant R as :NotificationRepository
  participant J as :RelayJob
  participant S as :InAppSender
  critical transaction of the match move
    UC->>+D: dispatch([TurnPassed])
    D->>+H: handle(TurnPassed)
    H->>+R: addIfAbsent(Notification + Delivery PENDING)
    R-->>-H: true
    H-->>-D: done
    D-->>-UC: done
  end
  loop every NOTIFICATION_RELAY_INTERVAL_MS
    critical transaction of one relay cycle
      J->>+R: claimPendingDeliveries(batch) FOR UPDATE SKIP LOCKED
      R-->>-J: deliveries
      J->>S: send(idempotencyKey = Delivery.id)
      J->>R: save(delivery SENT or attempts+1)
    end
  end
```

#### Consequences and alternatives

- **+** A notification exists if and only if the match change was committed, without a
  distributed transaction.
- **+** A failing or slow channel never fails a player's move; the relay retries.
- **+** One path for every channel, including the in-app one.
- **−** Eventual consistency: a delay of one relay cycle (about 1 s) before the notification is
  visible.
- **−** At-least-once: the relay may send a message twice, so senders must use the idempotency key
  (the `Delivery.id`). On the input side, the handlers insert with
  `INSERT ... ON CONFLICT (event_id, recipient_id) DO NOTHING`
  ([`addIfAbsent`](../apps/api/src/infrastructure/persistence/repositories/mikro-orm-notification.repository.ts#L28-L53)),
  so a repeated event would neither duplicate a notification nor abort the match. The in-process
  dispatcher does not repeat events today, so this only protects the event contract
  ([D5](decisions/notification.md)).
- **−** The relay runs in the same process as the API; with several instances, `SKIP LOCKED`
  prevents double sends but not the cursor race of [D9](decisions/notification.md).

_Alternatives:_ _transaction log tailing_ (no polling delay, but needs CDC tooling and
infrastructure); sending from the handler (simple, but not atomic); a message broker (option C in
4.3).

## 6. Existing code smells and possible refactorings

### 6.1 Duplicate Code — selection rules in the repository adapters

**Location and evidence.** The same smell as in 5.1: a rule for selecting aggregates is written in
each repository adapter instead of once in the domain ([_Duplicate Code_](https://refactoring.guru/smells/duplicate-code)). The links point to
commit [`6d72ef2`](https://github.com/thielpa/DOO-2627/commit/6d72ef24c42c58a0d4019972513a0dc5fd0fb515),
the last version before the refactoring.

| Rule                                                                       | Written in                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lobby "open for a player": searching, same mode, player not in it yet      | [`MikroOrmLobbyRepository.findOpenFor`](https://github.com/thielpa/DOO-2627/blob/6d72ef24c42c58a0d4019972513a0dc5fd0fb515/apps/api/src/infrastructure/persistence/repositories/mikro-orm-lobby.repository.ts#L17-L28), [`InMemoryLobbyRepository.findOpenFor`](https://github.com/thielpa/DOO-2627/blob/6d72ef24c42c58a0d4019972513a0dc5fd0fb515/apps/api/test/support/in-memory-repositories.ts#L82-L88), guards of [`Lobby.join`](https://github.com/thielpa/DOO-2627/blob/6d72ef24c42c58a0d4019972513a0dc5fd0fb515/apps/api/src/domain/matchmaking/lobby.ts#L58-L64)                         |
| Lobby "the player is searching": searching, player in it                   | [`MikroOrmLobbyRepository.findSearchingBy`](https://github.com/thielpa/DOO-2627/blob/6d72ef24c42c58a0d4019972513a0dc5fd0fb515/apps/api/src/infrastructure/persistence/repositories/mikro-orm-lobby.repository.ts#L30-L35), [`InMemoryLobbyRepository.findSearchingBy`](https://github.com/thielpa/DOO-2627/blob/6d72ef24c42c58a0d4019972513a0dc5fd0fb515/apps/api/test/support/in-memory-repositories.ts#L90-L96)                                                                                                                                                                               |
| Question "fits the round": category, difficulty, not used yet in the match | [`MikroOrmQuestionRepository.pickRandom`](https://github.com/thielpa/DOO-2627/blob/6d72ef24c42c58a0d4019972513a0dc5fd0fb515/apps/api/src/infrastructure/persistence/repositories/mikro-orm-question.repository.ts#L7-L22), [`InMemoryQuestionRepository.pickRandom`](https://github.com/thielpa/DOO-2627/blob/6d72ef24c42c58a0d4019972513a0dc5fd0fb515/apps/api/test/support/in-memory-repositories.ts#L54-L65); [`Match.chooseCategory`](https://github.com/thielpa/DOO-2627/blob/6d72ef24c42c58a0d4019972513a0dc5fd0fb515/apps/api/src/domain/match/match.ts#L165) checks only "not used yet" |

**Design consequences.**

- A change of a rule (e.g. matching by skill level) has to be made in every place.
- The tests use the in-memory repositories, so they cannot catch an SQL query that drifts apart.
- The domain does not check what the repositories return: the match accepts questions of another
  category or difficulty, and a wrongly found lobby makes `Lobby.join` throw instead of opening a
  new lobby.

This became urgent with the multilingual feature: "same language" had to be added to all three
rules, which would have meant six more places (three rules, each in the MikroORM and the in-memory
repository) to keep in sync.

**Possible refactoring.** For the same code in two unrelated classes, the smell page recommends
[_Extract Superclass_](https://refactoring.guru/extract-superclass), or, where that is impractical, _Extract Class_ and using the new class from
the others. A superclass does not fit: the MikroORM and the in-memory repository already implement
the same interface and share no code. So we apply
[_Extract Class_](https://refactoring.guru/extract-class) once per rule:

1. **Create a new class** for the rule in the domain: `OpenLobbyFor`, `SearchingLobbyOf` and
   `QuestionFitsRound`. Its fields are the parameters the repositories took (mode, player,
   language, …).
2. **Relate the old classes to it, one way only:** the repository methods take the object as a
   parameter, e.g. `findOpenFor(spec: OpenLobbyFor)`. The new class does not know the repositories.
3. **Move the rule** with [_Move Method_](https://refactoring.guru/move-method): the in-memory
   filter becomes `isSatisfiedBy`, which the in-memory repository and the domain call.
4. **Expose the new class:** it is public in the domain, and the use cases create it.

The result is the Specification pattern of 5.1, where the same smell was first removed for
`OverdueMatch`. With three specifications, a common `Specification<T>` interface looked
worthwhile.

**Implementation status: implemented** in
[`1f736c4`](https://github.com/thielpa/DOO-2627/commit/1f736c4cd459a224ed6ff1b448462e9d086b968d),
together with the language feature.

- The three specifications are in the domain:
  [`OpenLobbyFor`](../apps/api/src/domain/matchmaking/open-lobby-for.ts),
  [`SearchingLobbyOf`](../apps/api/src/domain/matchmaking/searching-lobby-of.ts) and
  [`QuestionFitsRound`](../apps/api/src/domain/catalog/question-fits-round.ts). The language is
  part of `OpenLobbyFor` and `QuestionFitsRound`, so "only the same language" is written in one
  place.
- The repository methods take the specification instead of loose parameters, e.g.
  `findOpenFor(spec: OpenLobbyFor)`. The callers
  ([`SearchRandomOpponent`](../apps/api/src/application/search-random-opponent.ts),
  [`ChooseLanguage`](../apps/api/src/application/choose-language.ts),
  [`ChooseCategory`](../apps/api/src/application/choose-category.ts)) create the specification.
- The in-memory repositories call `isSatisfiedBy`; the MikroORM repositories turn the fields of
  the specification into the query.

Three points differ from the steps above:

- **The SQL keeps a translation.** A database query cannot call `isSatisfiedBy`, so the MikroORM
  repositories translate the fields of the specification into the query (step 3 only holds for
  the in-memory side). The rule is still written twice, but now next to one named object, and
  the tests below check the translation.
- **No common `Specification<T>`.** Each specification has a different candidate (`Lobby`,
  `Question`), and the MikroORM adapters need the typed fields (`mode`, `language`, …), not a
  generic predicate. A shared interface would have added nothing for the callers. The badge
  conditions' `Specification<T>` (5.3) also has `progress`, which makes no sense for a lobby.
- **The domain still does not re-check the result** of `pickRandom` in `Match.chooseCategory`.
  The rule now has a name in the domain, so this check could be added with one call.

Tests: [`language-specifications.test.ts`](../apps/api/test/domain/language-specifications.test.ts)
covers each predicate;
[`multilingual-repositories.test.ts`](../apps/api/test/infrastructure/persistence/multilingual-repositories.test.ts)
checks the query criteria the MikroORM adapters build (with a test EntityManager, not Postgres);
[`match-flow.test.ts`](../apps/api/test/match-flow.test.ts) checks that players with different
languages are never paired and that a match only gets questions of its language.

### 6.2 Switch Statements — status checks in `Match`

**Location and evidence.** `Match` stored its status as a string (`_status`) and decided what is
allowed with `if` conditions on it, spread over several methods. This is the smell
[_Switch Statements_](https://refactoring.guru/smells/switch-statements): the same case
distinction on a type code, here as a sequence of `if`s instead of a `switch`. Before the refactoring
(commit `92a9878`), it was checked in [`start`](https://github.com/thielpa/DOO-2627/blob/92a987826d56b6a5bd9736c5b1fe08ffdf98378b/apps/api/src/domain/match/match.ts#L141-L149), [`isOver`](https://github.com/thielpa/DOO-2627/blob/92a987826d56b6a5bd9736c5b1fe08ffdf98378b/apps/api/src/domain/match/match.ts#L117-L119),
[`activeRound`](https://github.com/thielpa/DOO-2627/blob/92a987826d56b6a5bd9736c5b1fe08ffdf98378b/apps/api/src/domain/match/match.ts#L355-L358) (used by every move) and [`winner`](https://github.com/thielpa/DOO-2627/blob/92a987826d56b6a5bd9736c5b1fe08ffdf98378b/apps/api/src/domain/match/match.ts#L287-L298), and assigned in
[`completeRound`](https://github.com/thielpa/DOO-2627/blob/92a987826d56b6a5bd9736c5b1fe08ffdf98378b/apps/api/src/domain/match/match.ts#L314) and [`expireIfOverdue`](https://github.com/thielpa/DOO-2627/blob/92a987826d56b6a5bd9736c5b1fe08ffdf98378b/apps/api/src/domain/match/match.ts#L243).

**Design consequences.**

- A new status, such as `FORFEITED`, would have
  to be added to every one of these conditions. The compiler does not point out a forgotten one.
- The rules of one status, such as "how an expired match is won", were mixed with those of the
  other statuses in one method.

**Possible refactoring.** The smell page recommends
[_Replace Type Code with State/Strategy_](https://refactoring.guru/replace-type-code-with-state-strategy)
when the conditions depend on a type code, followed by
[_Replace Conditional with Polymorphism_](https://refactoring.guru/replace-conditional-with-polymorphism).
We use the [State](https://refactoring.guru/design-patterns/state) variant, because the status
governs the behaviour of the whole match and changes at runtime. The steps on `Match`:

1. **[Self Encapsulate Field](https://refactoring.guru/self-encapsulate-field):** the getter `status` already existed for callers outside `Match`;
   the direct reads of `_status` inside were the conditionals that steps 6 and 7 remove.
2. **Create the state class** `MatchState` with the abstract getter `status`.
3. **One subclass per value:** `UpcomingState`, `StartedState`, `CompletedState` and
   `ExpiredState`, each returning its value.
4. **Static factory from value to state:** not on the state class (see below).
5. **Change the field:** `Match._state: MatchState` replaces `_status`; a transition assigns the
   state that the current one returns.
6. **[Push Down Method](https://refactoring.guru/push-down-method):** the status-dependent parts of `start`, `isOver`, `activeRound` (now
   `playableRound`) and `winner` move into the subclasses.
7. **[Replace Conditional with Polymorphism](https://refactoring.guru/replace-conditional-with-polymorphism):** the remaining `if`s on the status are removed, and
   `Match` delegates to its state.

Two deviations from these steps, both covered by GoF's notes on State:

- **No static factory on the state class (step 4).** The states create their successors (GoF: the state
  subclasses define the transitions), so value → state is only needed when loading. It lives in
  the persistence (`MatchStateType`).
- **Not every method is abstract.** Actions keep a default that throws (as in GoF's `TCPState`), so
  a state overrides only what it allows. The queries `isOver` and `winner` are abstract, because a
  default for them would be silently wrong for a new status.

**Implementation status: implemented.** The result is the State pattern instance in 5.4.

### 6.3 Feature Envy — the friend-challenge use cases

**Location and evidence.** The use cases decide on the data of `FriendChallenge` instead of
asking the challenge to decide. The links point to commit
[`41ef252`](https://github.com/thielpa/DOO-2627/commit/41ef2521a1fc323f806a42c8eb7d401d15193243),
the last version before the refactoring.

- [`AcceptFriendChallenge.execute`](https://github.com/thielpa/DOO-2627/blob/41ef2521a1fc323f806a42c8eb7d401d15193243/apps/api/src/application/accept-friend-challenge.ts#L28-L35)
  and [`DeclineFriendChallenge.execute`](https://github.com/thielpa/DOO-2627/blob/41ef2521a1fc323f806a42c8eb7d401d15193243/apps/api/src/application/decline-friend-challenge.ts#L15-L22)
  read `challenge.status` and `challenge.challengedPlayerId` and check themselves whether the
  player may respond.
- The rule "only the invited player may respond" is not in `FriendChallenge` at all.
  [`accept(at)` and `decline(at)`](https://github.com/thielpa/DOO-2627/blob/41ef2521a1fc323f806a42c8eb7d401d15193243/apps/api/src/domain/matchmaking/friend-challenge.ts#L70-L76)
  do not take a player, so any caller can skip the rule.
- The rule "only while pending" is written three times: in both use cases and again in
  [`FriendChallenge.respond`](https://github.com/thielpa/DOO-2627/blob/41ef2521a1fc323f806a42c8eb7d401d15193243/apps/api/src/domain/matchmaking/friend-challenge.ts#L89-L92).

This is the smell [_Feature Envy_](https://refactoring.guru/smells/feature-envy): "a method
accesses the data of another object more than its own data". Here it is not the whole method:
`execute` mostly coordinates its own collaborators (repositories, clock). Only the guard block
envies `FriendChallenge`. The three copies of the pending check are the result of it
([_Duplicate Code_](https://refactoring.guru/smells/duplicate-code)), and a change of the
responder rule has to be made in both use cases
([_Shotgun Surgery_](https://refactoring.guru/smells/shotgun-surgery)).

[`InviteFriend.execute`](https://github.com/thielpa/DOO-2627/blob/41ef2521a1fc323f806a42c8eb7d401d15193243/apps/api/src/application/invite-friend.ts#L26-L28)
has a related problem, but it is not Feature Envy, because no challenge exists yet at that point.
It repeats the check "a player cannot challenge themselves" that
[`FriendChallenge.create`](https://github.com/thielpa/DOO-2627/blob/41ef2521a1fc323f806a42c8eb7d401d15193243/apps/api/src/domain/matchmaking/friend-challenge.ts#L36-L38)
already makes, with the same message. This is plain Duplicate Code.

**Design consequences.**

- The aggregate does not protect its own invariant. A new caller of `accept` (e.g. an admin
  action or a real-time handler, see 4.1) can let any player accept a challenge.
- A change to who may respond (e.g. the challenger may withdraw a pending challenge) has to be
  made in every use case, and the copies can drift apart.
- The domain tests of `FriendChallenge` cannot cover the responder rule, because it only exists
  in the application layer.

**Possible refactoring.** The smell page's rule: "if things change at the same time, you should
keep them in the same place." Because only part of the method envies the other object, the page
recommends [_Extract Method_](https://refactoring.guru/extract-method) on that part, followed by
[_Move Method_](https://refactoring.guru/move-method) into the class whose data it uses:

1. **Extract Method:** the guard block of `AcceptFriendChallenge` and `DeclineFriendChallenge`
   becomes one method that takes the responding player.
2. **Move Method** into `FriendChallenge`, following the page's steps:
   - The method only uses fields of the challenge (`status`, `challengedPlayerId`), so nothing else
     has to move with it.
   - It is declared in the recipient as part of `respond`, next to the existing pending check,
     which replaces the copies. The check order stays the same (pending first, then player), so
     the error responses do not change. The player check keeps the code `NOT_ALLOWED`.
   - The use cases already hold the challenge, so no new reference is needed; the signatures
     become `accept(playerId, at)` and `decline(playerId, at)`.
   - The old guards are deleted. The use cases then only load, call and save.

For `InviteFriend` the duplicated check is simply removed, because `FriendChallenge.create`
already throws the same error.

The use cases still read `challengerPlayerId` and `challengedPlayerId` afterwards, to start the
match. That is coordination, not a decision about the challenge, so it is not Feature Envy.

The page's "When to Ignore" case does not apply: the behaviour is not kept apart on purpose to
change it at runtime, as with Strategy or Visitor.

**Implementation status: implemented** in
[`72c29bc`](https://github.com/thielpa/DOO-2627/commit/72c29bcceaeec65ed8ba89d94e96fd30e11121b1),
following steps 1–3.

- [`FriendChallenge.accept(playerId, at)` and `decline(playerId, at)`](../apps/api/src/domain/matchmaking/friend-challenge.ts#L70-L76)
  both call
  [`respond`](../apps/api/src/domain/matchmaking/friend-challenge.ts#L89), which checks in
  this order: still pending (`CONFLICT`), the caller is the invited player (`NOT_ALLOWED`), the
  time is valid. The order is the same as before, so the API returns the same errors.
- [`AcceptFriendChallenge`](../apps/api/src/application/accept-friend-challenge.ts) and
  [`DeclineFriendChallenge`](../apps/api/src/application/decline-friend-challenge.ts) now only
  load the challenge (with a row lock), report `NOT_FOUND`, call the aggregate and save. Accept
  then starts the friendly match.
- The responder rule is now covered by domain tests
  ([`domain/friend-challenge.test.ts`](../apps/api/test/domain/friend-challenge.test.ts)): wrong
  player, already answered, answering twice, invalid time and the order of the checks. The use
  case tests ([`application/friend-challenge.test.ts`](../apps/api/test/application/friend-challenge.test.ts))
  were extended for the new `playerId` argument.

### 6.4 Primitive Obsession — the UTC day of a daily quest

**Location and evidence.** A daily quest is valid for one calendar day in UTC. Before the
refactoring, that day was a plain `"YYYY-MM-DD"` string, and every place that needed it converted
a `Date` itself with `toISOString().slice(0, 10)`. At
[`ffe3868`](https://github.com/thielpa/DOO-2627/commit/ffe386892406d9e4b5fddb50920396395ad8e169):

- [`DailyQuest`](https://github.com/thielpa/DOO-2627/blob/ffe386892406d9e4b5fddb50920396395ad8e169/apps/api/src/domain/gamification/quest/daily-quest.ts#L37)
  compared `match.finishedAt.toISOString().slice(0, 10)` with `validOn`, and had its own
  [`isUtcDate`](https://github.com/thielpa/DOO-2627/blob/ffe386892406d9e4b5fddb50920396395ad8e169/apps/api/src/domain/gamification/quest/daily-quest.ts#L51-L55)
  validator.
- [`DailyQuestRewardSource`](https://github.com/thielpa/DOO-2627/blob/ffe386892406d9e4b5fddb50920396395ad8e169/apps/api/src/application/gamification/daily-quest/daily-quest-reward-source.ts#L12)
  and [`GetMyDailyQuest`](https://github.com/thielpa/DOO-2627/blob/ffe386892406d9e4b5fddb50920396395ad8e169/apps/api/src/application/gamification/daily-quest/get-my-daily-quest.ts#L27)
  built "today" the same way.
- The [MikroORM repository](https://github.com/thielpa/DOO-2627/blob/ffe386892406d9e4b5fddb50920396395ad8e169/apps/api/src/infrastructure/persistence/repositories/gamification/mikro-orm-daily-quest.repository.ts#L50-L56)
  converted between the string and the database `DATE` in both directions.

This is [_Primitive Obsession_](https://refactoring.guru/smells/primitive-obsession): a domain
concept with its own rules (a UTC calendar day, not a moment in time and not the server's local
date) is passed around as a string, and its rules are copied wherever it is used.

**Design consequences.**

- The difference between "the day of the quest" and "the moment a match finished" was only a
  convention. Using `toDateString()` or local time in one of the four places would count a match
  finished at 00:30 in Lisbon for the wrong day, and no type would catch it.
- Validation existed only in `DailyQuest`; the other places trusted that the string was valid.
- A function parameter `validOn: string` accepts any string, e.g. a player id by mistake.

**Possible refactoring.**
[_Replace Data Value with Object_](https://refactoring.guru/replace-data-value-with-object): a
small immutable value object `UtcDay` that is the only place where a day is parsed, derived from
an instant and compared:

- `UtcDay.fromString(value)` – strict `YYYY-MM-DD`, rejects dates like `2026-02-30`;
- `UtcDay.fromInstant(date)` – the UTC day of a moment;
- `contains(date)` – whether a moment falls on this day;
- `toString()` and `toDate()` for the API and the database.

The page's steps, applied to `DailyQuest`, which held the day as `validOn: string`:

1. **Create the class** `UtcDay` with the value, a getter (`toString()`) and a constructor from the
   simple value (`fromString`). It has no setter.
2. **Change the field type** in the original class: `DailyQuest` holds a private `utcDay: UtcDay`.
3. **The getter asks the new object:** `validOn` is `utcDay.toString()`.
4. **No setter to change:** the day of a quest never changes, so the object is created once.

Beyond these steps, the conversions written in the other places move into `UtcDay`
([_Move Method_](https://refactoring.guru/move-method)): `fromInstant` replaces
`toISOString().slice(0, 10)`, and `contains` replaces the string comparison in `DailyQuest`.

**Implementation status: implemented** in
[`41ef252`](https://github.com/thielpa/DOO-2627/commit/41ef2521a1fc323f806a42c8eb7d401d15193243).
[`UtcDay`](../apps/api/src/domain/shared/utc-day.ts) is in `domain/shared`, because the concept is
not specific to gamification. `DailyQuest.appliesTo` now delegates to `utcDay.contains`, the two
application services use `UtcDay.fromInstant(now)`, and the repository uses `toDate()` /
`fromInstant()`. We kept `validOn` as a string in the public API and the database column as
`DATE`, so the refactoring did not change the HTTP contract or need a migration.
[`utc-day.test.ts`](../apps/api/test/domain/shared/utc-day.test.ts) covers the edge cases that
motivated it: `23:59:59.999Z`, the following midnight, instants with a time-zone offset, and
impossible dates.

Not done: `UtcDay` has no `equals`; comparisons use `toString()`. This is enough for now because
the string form is canonical.

### 6.5 Parallel Inheritance Hierarchies — daily quests and badge conditions

**Location and evidence.** Our first daily quest implementation
([`ffe3868`](https://github.com/thielpa/DOO-2627/commit/ffe386892406d9e4b5fddb50920396395ad8e169))
added an abstract `DailyQuest` with one subclass per counter. The badge conditions already had one
subclass per counter. At
[`72c29bc`](https://github.com/thielpa/DOO-2627/commit/72c29bcceaeec65ed8ba89d94e96fd30e11121b1),
the last version before the refactoring:

| Counter in `RewardCounts` | Daily quest subclass                                                                                                                                                                 | Badge condition subclass                                                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `matchesPlayed`           | [`PlayMatchesQuest.measure`](https://github.com/thielpa/DOO-2627/blob/72c29bcceaeec65ed8ba89d94e96fd30e11121b1/apps/api/src/domain/gamification/quest/play-matches-quest.ts#L15-L17) | [`PlayMatches.countOf`](https://github.com/thielpa/DOO-2627/blob/72c29bcceaeec65ed8ba89d94e96fd30e11121b1/apps/api/src/domain/gamification/badge/conditions.ts#L68-L78)    |
| `matchesWon`              | [`WinMatchesQuest.measure`](https://github.com/thielpa/DOO-2627/blob/72c29bcceaeec65ed8ba89d94e96fd30e11121b1/apps/api/src/domain/gamification/quest/win-matches-quest.ts)           | [`WinMatches.countOf`](https://github.com/thielpa/DOO-2627/blob/72c29bcceaeec65ed8ba89d94e96fd30e11121b1/apps/api/src/domain/gamification/badge/conditions.ts#L36-L45)     |
| `correctAnswers`          | [`CorrectAnswersQuest.measure`](https://github.com/thielpa/DOO-2627/blob/72c29bcceaeec65ed8ba89d94e96fd30e11121b1/apps/api/src/domain/gamification/quest/correct-answers-quest.ts)   | [`CorrectAnswers.countOf`](https://github.com/thielpa/DOO-2627/blob/72c29bcceaeec65ed8ba89d94e96fd30e11121b1/apps/api/src/domain/gamification/badge/conditions.ts#L52-L66) |

Each pair reads exactly the same counter; the quest subclasses only added a fixed name, target
and reward. This is
[_Parallel Inheritance Hierarchies_](https://refactoring.guru/smells/parallel-inheritance-hierarchies):
a new counter (e.g. "win without a wrong answer") needs a new subclass in _both_ hierarchies.

The quest hierarchy also caused
[_Shotgun Surgery_](https://refactoring.guru/smells/shotgun-surgery): adding one daily quest type
meant changing five places, spread over the domain, the application and the persistence layer:

1. a new subclass such as [`PlayMatchesQuest`](https://github.com/thielpa/DOO-2627/blob/72c29bcceaeec65ed8ba89d94e96fd30e11121b1/apps/api/src/domain/gamification/quest/play-matches-quest.ts);
2. the [`questType` union](https://github.com/thielpa/DOO-2627/blob/72c29bcceaeec65ed8ba89d94e96fd30e11121b1/apps/api/src/domain/gamification/quest/daily-quest.ts#L10) in `DailyQuest`;
3. [`DailyQuestKind`](https://github.com/thielpa/DOO-2627/blob/72c29bcceaeec65ed8ba89d94e96fd30e11121b1/apps/api/src/infrastructure/persistence/schemas/gamification/daily-quest.schema.ts#L3), a second copy of the same union in the database schema;
4. [`questFactories`](https://github.com/thielpa/DOO-2627/blob/72c29bcceaeec65ed8ba89d94e96fd30e11121b1/apps/api/src/application/gamification/daily-quest/ensure-daily-quests.ts#L10-L14) in `EnsureDailyQuests`, which creates the daily set;
5. [`createByType`](https://github.com/thielpa/DOO-2627/blob/72c29bcceaeec65ed8ba89d94e96fd30e11121b1/apps/api/src/infrastructure/persistence/repositories/gamification/mikro-orm-daily-quest.repository.ts#L56-L60) in the repository, which rebuilds a quest from a row.

**Design consequences.**

- Adding a counter means two new classes that must agree on how the counter is read.
- The quest subclasses had no behaviour of their own beyond the counter. They existed only to
  carry three constants and one line of code.
- Forgetting (4) means the quest is never created; forgetting (5) means existing rows of that type
  cannot be loaded. Neither is caught by the compiler, because the factories are separate lists.
- The two unions (2) and (3) can drift apart, and the application and persistence layers had to
  know every concrete quest class.

**Possible refactoring.** The smell page suggests two steps: first let the instances of one
hierarchy refer to instances of the other, then remove the referring hierarchy with
[_Move Method_](https://refactoring.guru/move-method) and
[_Move Field_](https://refactoring.guru/move-field). We looked at two ways:

1. **`DailyQuest` holds a badge `Condition`** (e.g. `new PlayMatches(3)`), like `Badge` does. The
   quest would reuse the badge classes, and could even use `AllOf`/`AnyOf` (5.3).
2. **Quests become data**
   ([_Replace Subclass with Fields_](https://refactoring.guru/replace-subclass-with-fields)): one
   concrete `DailyQuest` and a list of definitions, each naming the counter it reads
   (`counter: "matchesPlayed"`).

We chose option 2. Option 1 does not fit well today, because a badge condition reports progress
as a fraction from 0 to 1, while the daily quest card shows the absolute count against the target
("2 / 3 matches"). The quest would have had to read the target back out of the condition, and the
quest name would still come from somewhere else. Option 1 stays possible if quests ever need
combined goals. Option 2 deviates from the smell page: it removes the quest hierarchy without
letting quests refer to badge conditions. Its steps:

1. **[Replace Constructor with Factory Method](https://refactoring.guru/replace-constructor-with-factory-method):** `DailyQuest.create(id, questType, validOn)`.
2. **Callers use the factory** instead of the subclass constructors (`EnsureDailyQuests`, the
   repository).
3. **Fields in the superclass** for the constants of the subclasses: `name`, `target`,
   `rewardPoints` and `counter`.
4. **The superclass constructor initializes them.** Unlike in the page's steps 4 and 5, the
   subclasses do not pass the values: the constructor looks them up in the definition list by
   `questType`, because the subclasses are deleted anyway.
5. **The constant methods return the fields:** `measure(counts)` is no longer abstract; it
   returns `counts[this.counter]`.
6. **Delete the subclasses.** Their constructors did nothing else, so no [_Inline Method_](https://refactoring.guru/inline-method) was
   needed.

The same steps remove the Shotgun Surgery, as its smell page recommends: gather the scattered
behaviour with Move Method and Move Field, and remove classes left almost empty with
[_Inline Class_](https://refactoring.guru/inline-class):

- **Move Field:** the `questType` union (2) and its copy `DailyQuestKind` in the schema (3) become
  one type in the domain, which the schema imports. Here a type moves, not a field of an object.
- **Move Method:** what `questFactories` (4) and `createByType` (5) know, which quest belongs to
  which type, moves into `DailyQuest.create` and the definition list.
- **Inline Class:** the subclasses (1) are then empty and are deleted (step 6 above).

**Implementation status: implemented** in
[`6d72ef2`](https://github.com/thielpa/DOO-2627/commit/6d72ef24c42c58a0d4019972513a0dc5fd0fb515).
The three quest subclasses were deleted. [`DailyQuest`](../apps/api/src/domain/gamification/quest/daily-quest.ts#L49-L103)
is now one concrete class that takes its name, target, reward and counter from
[`DAILY_QUEST_DEFINITIONS`](../apps/api/src/domain/gamification/quest/daily-quest.ts#L18-L40).
Only the badge hierarchy is left (5.6). [`daily-quest.test.ts`](../apps/api/test/domain/gamification/quest/daily-quest.test.ts)
still checks each counter separately, and the reward progress and claim tests did not change.

- [`DailyQuestKind`](../apps/api/src/domain/gamification/quest/daily-quest.ts#L7) is defined
  once in the domain, and the schema imports it.
- [`EnsureDailyQuests`](../apps/api/src/application/gamification/daily-quest/ensure-daily-quests.ts)
  creates one quest per definition, and the repository rebuilds a quest with
  `DailyQuest.create(id, questType, validOn)`. Both `questFactories` and `createByType` are gone.
- A new quest that uses an existing counter is now one new entry in the list. A quest with a new
  counter still needs that counter in `RewardCounts`, which is a real change in the domain and
  not duplication.

### 6.6 Duplicate Code — transaction handling in the use cases

**Location and evidence.** At
[`1f736c4`](https://github.com/thielpa/DOO-2627/commit/1f736c4cd459a224ed6ff1b448462e9d086b968d),
ten use cases took a `Transaction` and wrapped their whole `execute` body in the same call, for
example
[`ChooseCategory`](https://github.com/thielpa/DOO-2627/blob/1f736c4cd459a224ed6ff1b448462e9d086b968d/apps/api/src/application/choose-category.ts#L18-L47),
[`InviteFriend`](https://github.com/thielpa/DOO-2627/blob/1f736c4cd459a224ed6ff1b448462e9d086b968d/apps/api/src/application/invite-friend.ts#L18-L42)
and
[`ClaimReward`](https://github.com/thielpa/DOO-2627/blob/1f736c4cd459a224ed6ff1b448462e9d086b968d/apps/api/src/application/gamification/daily-quest/claim-reward.ts#L30-L57):

```ts
execute(...) {
  return this.transaction.run(async () => {
    // the actual use case
  });
}
```

The same pattern was in `AcceptFriendChallenge`, `DeclineFriendChallenge`, `AnswerQuestion`,
`ShowQuestion`, `SearchRandomOpponent`, `ChooseLanguage` and `EnsureDailyQuests`. This is
[_Duplicate Code_](https://refactoring.guru/smells/duplicate-code): not a business rule, but the
same technical policy copied into every class.

**Design consequences.**

- Every new use case had to remember the wrapper; forgetting it is not caught by the in-memory
  tests.
- Each use case depended on `Transaction` only for this wrapper, and its body was indented one
  level deeper.
- A change of the policy (e.g. a retry) would touch every use case.

**Possible refactoring.** For the same code in unrelated classes, the smell page recommends
[_Extract Superclass_](https://refactoring.guru/extract-superclass) or _Extract Class_. A superclass, an abstract `UseCase` with a template method,
was rejected in 5.5. We apply [_Extract Class_](https://refactoring.guru/extract-class):

1. **Create the class** `Transactional`, which runs a call in `transaction.run(...)`.
2. **Relate the classes, one way only.** Here the direction is reversed: in the page's steps the
   old class uses the new one, but `Transactional` wraps the use case and has the same `execute`,
   so the use cases do not know it. This reversal makes the result a
   [_Decorator_](https://refactoring.guru/design-patterns/decorator) (5.5).
3. **[Move Field](https://refactoring.guru/move-field) and
   [Move Method](https://refactoring.guru/move-method):** the `transaction` field and the `transaction.run` call leave
   each use case for `Transactional`.
4. **Expose the new class:** `Transactional` is public and applied once, where the use cases are
   created. `ExpireOverdueMatches` keeps its own transactions, because it needs one per match.

**Implementation status: implemented** in
[`c792046`](https://github.com/thielpa/DOO-2627/commit/c792046). The pattern, its roles and the
alternatives we rejected are described in 5.5. Ten use cases plus `EnsureDailyQuests` are wrapped
in [`createUseCases`](../apps/api/src/application/index.ts#L140-L186), and `MarkNotificationRead`
and `RelayPendingDeliveries` in
[`createNotificationUseCases`](../apps/api/src/application/notification/index.ts#L36-L65); none of
them depends on `Transaction` any more. The use case tests only had to stop passing a `Transaction` to the constructors, and
[`transactional.test.ts`](../apps/api/test/application/transactional.test.ts) tests the
decorator itself.

### 6.7 Temporary Field — state-specific data in `Match`

**Location and evidence.** [`Match`](../apps/api/src/domain/match/match.ts#L31-L33) has three
fields that only mean something in one or two states:

- `_startedAt` and `_turnDeadline` are `null` until the match starts and `_turnDeadline` is set back
  to `null` when it ends ([`match.ts#L258-L259`](../apps/api/src/domain/match/match.ts#L258-L259),
  [`#L319`](../apps/api/src/domain/match/match.ts#L319));
- `_expiredBy` is only set when the match expires
  ([`match.ts#L258`](../apps/api/src/domain/match/match.ts#L258)).

Because the field lives in `Match` and not in the state, the state that needs it has to trust
that it is set:
[`ExpiredState.winner`](../apps/api/src/domain/match/match-state.ts#L113-L116) reads
`match.expiredBy as string`. This is
[_Temporary Field_](https://refactoring.guru/smells/temporary-field): fields that are empty most of
the time and only used in some situations.

**Design consequences.**

- The type `string | null` does not say _when_ the value is there; the `as string` cast hides a
  possible `null` instead of the compiler checking it.
- Anyone reading `Match` has to know the state machine (5.4) to know which fields are valid.
- It weakens the State pattern from 5.4: the behaviour moved into the states, but their data did
  not.

**Possible refactoring.** The smell page recommends
[_Extract Class_](https://refactoring.guru/extract-class) for the temporary fields and the code
that uses them (or [_Introduce Null Object_](https://refactoring.guru/introduce-null-object) for the checks). The classes they belong to already
exist, the states of 5.4, so only step 3 of Extract Class is left,
[_Move Field_](https://refactoring.guru/move-field):

1. **Encapsulate:** the fields are already private, with the getters `turnDeadline` and
   `expiredBy`.
2. **Create the field in the recipient:** `new ExpiredState(missedByPlayerId)` and
   `new StartedState(turnDeadline)`.
3. **Reference the recipient:** `Match` already holds its state in `_state`.
4. **Replace the references:** the getters of `Match` ask the state, and `ExpiredState.winner`
   uses its own field, so the cast disappears.
5. **Delete the fields** from `Match`.

`_startedAt` stays valid after the match ends, so it would have to be handed on to
`CompletedState` and `ExpiredState`; leaving it in `Match` is simpler. The persistence adapter
[`MatchStateType`](../apps/api/src/infrastructure/persistence/schemas/match-state.type.ts#L12-L37)
would rebuild the state from the status column _and_ the extra columns.

**Implementation status: open.** We have not done this yet, for two reasons:

- `MatchStateType` currently maps one column to one state. Rebuilding a state from several
  columns needs a different mapping in the
  [`Match` schema](../apps/api/src/infrastructure/persistence/schemas/match.schema.ts#L45-L51),
  and the expiry query in
  [`MikroOrmMatchRepository.findIdsSatisfying`](../apps/api/src/infrastructure/persistence/repositories/mikro-orm-match.repository.ts#L25-L34)
  must still be able to filter on `turn_deadline` with its index.
- `match.ts` was also changed for the new question types (`answer()`, see 4.2). We left this
  refactoring for after that change to avoid two large edits of the same class at the same time.

## Deliverables Iteration 4 (2026-12-18)

| Artifact                         | Location                                                                  |
| -------------------------------- | ------------------------------------------------------------------------- |
| This design document             | `docs/design.md` (patterns 5.5 to 5.9, code smells 6.1 and 6.3 to 6.7)    |
| Event contract (authoritative)   | `apps/api/src/domain/shared/events/`; subscriber side in `docs/events.md` |
| Notification decisions (D1–D9)   | `docs/decisions/notification.md`                                          |
| Domain model (draw.io XML)       | `docs/DomainModel.drawio`                                                 |
| Component diagram (draw.io XML)  | `docs/ComponentDiagram.drawio`                                            |
| Domain model (UML class diagram) | `docs/DomainModel.pdf`                                                    |
| Component diagram (PDF)          | `docs/ComponentDiagram.pdf`                                               |
| Final presentation (slides)      | `docs/FinalPresentation.pdf`                                              |
| Demo script                      | `docs/demo.md`                                                            |

The new patterns are the Decorator (5.5), the Template Method in the badge conditions (5.6), the
Strategy for question types (5.7), the answers as Value Objects (5.8) and the patterns of the
Notification context (5.9). The code smells refactored in this iteration are in section 6
(6.1, 6.3–6.6); the Temporary Field in `Match` (6.7) is still open. The in-app notifications of
scenario 4.3 and the new question types of scenario 4.2 are implemented, and multiple languages
are described in 2.2. The domain model answers the feedback on iterations 0–2; its changes are
listed in 2.2 under "Changes across iterations".

## Deliverables Iteration 3 (2026-12-04)

| Artifact                         | Location                                                        |
| -------------------------------- | --------------------------------------------------------------- |
| This design document             | `docs/design.md` (patterns 5.1 to 5.4, code smells 6.1 and 6.2) |
| Domain model (UML class diagram) | `docs/DomainModel.pdf`                                          |
| Domain model (draw.io XML)       | `docs/DomainModel.drawio`                                       |
| Component diagram (draw.io XML)  | `docs/ComponentDiagram.drawio`                                  |
| Component diagram (PDF)          | `docs/ComponentDiagram.pdf`                                     |

## Deliverables Iteration 2 (2026-11-20)

| Artifact                         | Location                               |
| -------------------------------- | -------------------------------------- |
| This design document             | `docs/design.md` (change scenario 4.2) |
| Domain model (UML class diagram) | `docs/DomainModel.pdf`                 |
| Domain model (draw.io XML)       | `docs/DomainModel.drawio`              |
| Component diagram (draw.io XML)  | `docs/ComponentDiagram.drawio`         |
| Component diagram (PDF)          | `docs/ComponentDiagram.pdf`            |

## Deliverables Iteration 1 (2026-11-06)

| Artifact                         | Location                               |
| -------------------------------- | -------------------------------------- |
| This design document             | `docs/design.md` (change scenario 4.1) |
| Domain model (UML class diagram) | `docs/DomainModel.pdf`                 |
| Domain model (draw.io XML)       | `docs/DomainModel.drawio`              |
| Component diagram (draw.io XML)  | `docs/ComponentDiagram.drawio`         |
| Component diagram (PDF)          | `docs/ComponentDiagram.pdf`            |

## Deliverables Iteration 0 (2026-10-23)

| Artifact                         | Location                                                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| This design document             | [`docs/design.md`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/design.md)                             |
| Domain model (UML class diagram) | [`docs/DomainModel.pdf`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/DomainModel.pdf)                 |
| Domain model (draw.io XML)       | [`docs/DomainModel.drawio`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/DomainModel.drawio)           |
| Component diagram (draw.io XML)  | [`docs/ComponentDiagram.drawio`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/ComponentDiagram.drawio) |
| Component diagram (PDF)          | [`docs/ComponentDiagram.pdf`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/ComponentDiagram.pdf)       |
| Event Storming source            | [`docs/Eventstorming.pdf`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/Eventstorming.pdf)             |
