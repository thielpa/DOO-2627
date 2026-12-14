# Design Document

## 1. Project overview

**Quizduel** is a multiplayer quiz game for practising languages. Players create an account,
choose a game mode, and compete in matches by answering questions by category and difficulty. The
game supports four modes: Solo (random opponent), Solo with Friend, Teams, and Tournament. Players
earn scores, badges and daily quest rewards, and can invite friends, form teams and share results.
Players do not need to be online at the same time as their opponent: a match is played in turns,
and each player has a deadline for their turn.

Implemented so far (iteration 1): a 1vs1 match against a random opponent, with categories,
questions, turn deadlines and match expiry.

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
tournament, plus rewards and social features.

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

Why the boundaries are drawn there:

- **Matchmaking ends where Match starts:** Every Matchmaking flow (random opponent, friend
  challenge, teams, tournament) ends in an event that leads to _Start Match_. After that, the
  match no longer cares how its players were found, so new game modes only affect Matchmaking.
- **Gamification only reacts:** It is triggered by _match completed_ and never changes a match.
  Scoring rules and rewards can change without touching how a match is played.
- **Social is separate from Matchmaking**, although both invite someone. A friend request builds
  a lasting relationship; a game invitation only leads to one match (see the discoveries below).
- **Tournament stays in Matchmaking:** A tournament decides who plays whom and when; each game is
  still an ordinary match. Only the policy after _match completed_ leads back to it.
- **Questions are not a context on the board:** They are only read during play (_Choose
  category_, _Draw Question_) and no event changes them. In 2.2 they became their own Catalog
  package, because several contexts read them.

#### Main processes

1. **Finding opponents:** The player selects a game mode. A policy then starts the matching flow:
   search for a random player, challenge a friend (who has to accept), or invite players and
   form teams. Every flow ends with _Start Match_.
2. **Playing a match:** The players agree on a difficulty level, which starts the first round. A
   category is chosen, and the opponent gets a "question ready" notification through the
   notification provider. A question is drawn and answered, then the solution is revealed and
   the round is completed. If the question time expires, the answer is marked wrong. If a round
   is left, the next one starts; otherwise the match is completed. If the turn deadline passes,
   the match expires.
3. **Running a tournament:** Players join, receive a tournament group and get matches assigned.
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
  ([`lobby.ts:58-69`](../apps/api/src/domain/matchmaking/lobby.ts#L58-L69)).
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
  `EliminationRound`, because the two phases are structured differently (modelled in 2.2, not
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

- **Matches are turn-based.** Players do not have to be online at the same time; this is why the
  board needs turn deadlines and "question ready" notifications. Real-time play came later as a
  change scenario (4.1).
- **Both players agree on the difficulty level** before the first round starts.
- **A question that is not answered in time counts as wrong**, not as skipped.
- **A friend request is valid for 48 h.**

Questions that came up, and how far they are answered:

- **Who wins an expired match?** Decided during implementation: the opponent of the player who
  missed the deadline, but only if anyone had answered a question; otherwise nobody wins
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
  as `EASY` ([`start-match.ts:18`](../apps/api/src/application/start-match.ts#L18)). Instead of
  letting the players agree, the difficulty could later be derived from the players' ratings.
- **What starts a daily quest?** _Daily quest started_ has no command or policy that triggers it.
- **Which aggregate checks the reward conditions?** The two _Check conditions…_ commands have no
  aggregate on the board; in the model, `RewardProgress` does it.

### 2.2 Domain model

> Full diagram: [`docs/DomainModel.pdf`](./DomainModel.pdf) (source:
> [`DomainModel.drawio`](./DomainModel.drawio))

The model has one package per bounded context from 2.1, plus a **Catalog** package for the
questions, which several contexts read.

- **Account / Profile:** a **Player** has a username, email and country, learns **Language**s and
  has friends. It can calculate its total score and invite other players.
- **Matchmaking:** a **Lobby** holds the chosen game mode (`SOLO_RANDOM`, `SOLO_FRIEND`, `TEAMS`,
  `TOURNAMENT`), the play mode (`TURN_BASED`, `REAL_TIME`) and its status (`SEARCHING`, `READY`,
  `STARTED`). A **MatchInvitation** is a `CHALLENGE` (1vs1) or `TEAM` invitation. A **Team** groups
  players. A **Tournament** has a phase (`REGISTRATION`, `GROUP_PHASE`, `ELIMINATION`, `ENDED`) and
  owns its **TournamentGroup**s and **EliminationRound**s.
- **Quiz Match:** a **Match** has a game mode, play mode, difficulty and status (`UPCOMING`,
  `STARTED`, `COMPLETED`, `EXPIRED`). It consists of **Round**s, each with a deadline and the time
  its question was shown. A **PlayerAnswer** records the time a player needed and whether the
  answer was correct. A **PlayerConnection** tracks whether a player is online in a real-time
  match.
- **Catalog:** a **Category** contains **Question**s. A question has a text, difficulty and time
  limit, and exactly four **AnswerOption**s, one of them correct.
- **Gamification:** a **Score** records the points of a player in a match. **Reward** is
  abstract, with the subclasses **Badge** and **DailyQuest**. **RewardProgress** tracks a player's
  progress towards a reward.
- **Social:** a **FriendRequest** has a status and an expiry date; a **SocialShare** records
  results shared on another platform.

**Why these decisions?**

- **`Match` is the aggregate root of `Round` and `PlayerAnswer`.** Rounds and answers only change
  through the match, so it can enforce whose turn it is and the deadline.
- **`Catalog` as its own package.** Questions and categories are read by the match, but they are
  maintained independently of any match.
- **`Reward` is abstract.** `Badge` and `DailyQuest` share name, description and condition; only
  their specific attributes differ.
- **`RewardProgress` as a separate class.** It sits between `Player` and `Reward` and tracks
  progress and claiming without changing either class.
- **`MatchInvitation` separate from `FriendRequest`.** Game invitations and friend requests have
  different lifecycles.
- **`Tournament` owns `TournamentGroup` and `EliminationRound`.** The two phases have different
  structures, so each is its own owned object.
- **`PlayMode` and `PlayerConnection`** were added for the change scenario in 4.1.

---

## 3. High-level architecture

> Full diagram: [`docs/ComponentDiagram.pdf`](./ComponentDiagram.pdf) (source:
> [`ComponentDiagram.drawio`](./ComponentDiagram.drawio))

The system is divided into four subsystems:

1. **Client:** the `React Web App (SPA)` talks to the backend over REST/HTTP, and over WebSocket
   for real-time matches.
2. **Server / API:** the `Backend API Server (Hono / Bun)`, one deployable with one module per
   bounded context (the "services" in the diagram), plus the `Real-Time Gateway` (see 4.1).
3. **Persistence & Cache:** the `Main Database` (PostgreSQL) and the `In-Memory Cache`
   (Redis / Valkey), both used through interfaces.
4. **External systems:** an `Identity Provider` for login and a `Notification Provider` for push
   notifications.

| Module            | Responsibilities                                                                                          |
| ----------------- | --------------------------------------------------------------------------------------------------------- |
| Account / Profile | Create account, login, choose language. Aggregate: Player Profile.                                        |
| Matchmaking       | Game mode and play mode, player search, team formation, tournaments. Aggregate: Lobby.                    |
| Match / Gameplay  | Round play, question catalog, match control (start, expire, complete), turn-based and real-time policies. |
| Gamification      | Score and leaderboard, badges, daily quests, rewards.                                                     |
| Social            | Friends, results sharing, friend invitation notifications.                                                |
| Real-Time Gateway | Live match session (WebSocket), presence and reconnection.                                                |

| From              | To                    | Trigger                           |
| ----------------- | --------------------- | --------------------------------- |
| Account / Profile | Matchmaking           | user logged in → select game mode |
| Matchmaking       | Match / Gameplay      | match created                     |
| Match / Gameplay  | Gamification          | match completed → calculate score |
| Real-Time Gateway | Match / Gameplay      | answer received in a live match   |
| Match, Social     | Notification Provider | question ready; friend invited    |
| Account / Profile | Identity Provider     | login, create account             |

The API is layered (see [architecture.md](architecture.md)); the modules are folders inside the
layers (e.g. `domain/match`, `domain/matchmaking`).

**Why these decisions?**

- **One module per bounded context, in one deployable.** Each module has one domain concern from
  the EventStorming, without the network calls and deployment of separate services.
- **Database and cache behind interfaces.** The storage technology can change without changing
  the modules.
- **Hono / Bun and React.** One language (TypeScript) in the frontend and the backend. Use Hono only in the http module, keep the domain module free from any frameworks.

---

## 4. Future change scenarios

### 4.1 Real-time play

> **"Players can play against each other in real time, not only in alternating rounds."**

#### 4.1.1 Context

Today, each player plays at their own time and gets a notification when it is their turn. In the
new scenario, a second play mode is added: **real time**.

- Players are online at the same time.
- Everyone sees the same question at the same moment, with a timer controlled by the server.
- When everyone has answered, or the time is over, the result is shown and the next question
  starts.
- If a player stays offline for too long, the match expires.

The **turn-based mode stays**, because players do not need to be online at the same time as their
opponent.

**Why this change is plausible.**

- It is a common feature in quiz apps. Users usually ask for it after the asynchronous mode
  already exists.
- It keeps the goal of the product (practising languages by playing against other people).
- It uses well-known technology (WebSocket).

**Parts of the system affected.**

| Part                                        | Impact                               |
| ------------------------------------------- | ------------------------------------ |
| Domain (`Lobby`, `Match`, `Round`)          | Small: new attributes                |
| Domain (player connection)                  | Medium: new class `PlayerConnection` |
| Client (React Web App)                      | Medium: live connection and timer    |
| Match / Gameplay Service                    | Small: new policies                  |
| Matchmaking Service                         | Small: choice of play mode           |
| Live connection handling                    | New                                  |
| Notification, Gamification, Social, Account | None                                 |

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

#### 4.1.2 Coupling and cohesion

The analysis follows Khononov.

**Integrations per alternative.**

- **A. Everything in the Match Service.**
  - _A1, real-time policies ↔ match rules:_ the new policies (all answered → next question,
    offline too long → expire) work on the same rules as the turn-based ones and sit in the same
    component.
  - _A2, match rules ↔ WebSocket and presence:_ the game rules and the connection handling share
    almost no knowledge, but now live in the same component.
- **B. Real-Time Gateway + `PlayMode`.**
  - _B1, real-time policies ↔ match rules:_ as in A1, the policies sit in the Match module next to
    the rules they use.
  - _B2, Gateway → Match Service:_ the Gateway only calls the Match module's use cases and listens
    to its domain events. WebSocket and presence stay inside the Gateway.
- **C. Separate real-time service.**
  - _C1, real-time service ↔ turn-based service:_ both implement score, rounds and end of match,
    so the same rules exist in two services.
  - _C2, both services ↔ database and cache:_ both write the same match data.
  - _C3, Matchmaking → both services:_ Matchmaking creates a match in one of the two services
    through its interface.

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

#### 4.1.3 Decision and consequences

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
| `PlayerConnection` and `ConnectionStatus`                 | `DomainModel.drawio`                                 |
| Real-Time Gateway, `WebSocket` interface and dependencies | `ComponentDiagram.drawio`                            |
| `async:` and `real-time:` policies                        | `ComponentDiagram.drawio` (Match / Gameplay Service) |

**Implementation status: open.**

### 4.2 New question types

> **"Players practise a language with different kinds of questions, not only by choosing one of
> four options."**

#### 4.2.1 Context

Today every question is multiple choice: a text and four options, one of them correct. In the new
scenario, more **answer kinds** are added:

- **Multiple choice** (as today): choose one of the options.
- **Typed answer:** type the translation; several spellings can be accepted.
- **Word order:** put the given words in the right order to form a sentence.

Timer, rounds, score and turn-based play **do not change**. A round can mix kinds.

**Why this change is plausible.**

- The product is about practising languages. Choosing from options trains recognition only;
  typing and ordering words train active recall and grammar.
- Language apps usually offer all of these, and more kinds follow (listening, matching pairs).

**Parts of the system affected.**

| Part                                           | Impact                                            |
| ---------------------------------------------- | ------------------------------------------------- |
| Catalog (`Question`, `AnswerOption`)           | High: the answer rules depend on the kind         |
| Match (`Match.answer`, `PlayerAnswer`)         | Small: the given answer is no longer an option id |
| Application (`ShowQuestion`, `AnswerQuestion`) | Medium: question view and solution per kind       |
| Persistence, seed and HTTP API                 | Medium: new columns and answer body               |
| Client (React Web App)                         | High: one input and feedback view per kind        |
| Matchmaking, Gamification, Social, Account     | None                                              |

**Situation before the change.**

Every question is multiple (single) choice: a `Question` has exactly four
`AnswerOption`s, one of them correct. The question decides whether an answer is correct:
[`isCorrectAnswer`](../apps/api/src/domain/catalog/question.ts#L42-L53) checks that the chosen
option is the correct one and that it was given within the time limit. The Match asks the question
and does not look at the content of the answer. A given answer is the id of the chosen option
(`optionId`). It is sent by the [client](../apps/web/src/components/match/question-card.tsx#L50-L60),
passed through the API and the use case to
[`Match.answer`](../apps/api/src/domain/match/match.ts#L212-L240), and stored in
[`PlayerAnswer`](../apps/api/src/domain/match/player-answer.ts#L6). After answering, the client is
told the id of the correct option.

**Alternatives analysed.**

- **A. Type field and conditionals.** `Question` gets a `type` and nullable fields per kind; every
  place that needs the kind uses `switch (question.type)`.
- **B. Answer kinds as objects (Strategy).** `Question` _has_ an `AnswerKind` (`MultipleChoice`,
  `TypedAnswer`, `WordOrder`) that checks an answer and builds its view and solution. A
  `GivenAnswer` value object replaces `optionId`; `Question` keeps the time rule.
- **C. Subclasses of `Question`.** One subclass per kind.

#### 4.2.2 Coupling and cohesion

The analysis follows Khononov, as in 4.1.

**Current state.**

- _`Match` → `Question`:_ the Match only asks the question whether an answer is correct, so the
  match rules are already independent of the kind.
- _`optionId` ↔ every layer:_ "an answer is the id of one of four options" is a primitive that
  travels from the client through API, use case and Match into the database (_Primitive
  Obsession_, Fowler, _Refactoring_). Every layer depends on the multiple-choice kind.
- _`isCorrectAnswer`:_ mixes the time limit (a game rule, the same for every kind) with the option
  check (a rule of the kind).

**Integrations per alternative.**

- **A. Type field and conditionals.**
  - _A1, `Question` ↔ rules of all kinds:_ the kinds share almost nothing, but sit in one class.
  - _A2, `switch` places ↔ set of kinds:_ use cases, API and client each must know every kind; a
    new kind changes all of them (_Repeated Switches_, Fowler).
- **B. Answer kinds as objects.**
  - _B1, `AnswerKind` ↔ its own rules:_ check, view and solution of a kind are in one class.
  - _B2, `Match` → `Question`:_ the Match passes the `GivenAnswer` on without looking into it.
- **C. Subclasses of `Question`.**
  - _C1, subclass ↔ base `Question`:_ each subclass inherits state and the time rule.
  - _C2, class hierarchy ↔ ORM mapping:_ every subclass needs its own mapping and columns.

In every alternative the client needs one input view per kind; this is the feature itself.

A second axis of variation is likely to follow: listening
questions would play audio as prompts. With B the prompt becomes a second object next to the `AnswerKind`.

| Integration                        | Strength                      | Distance             | Volatility | Result                    |
| ---------------------------------- | ----------------------------- | -------------------- | ---------- | ------------------------- |
| A1 `Question` ↔ rules of all kinds | low (little shared knowledge) | same class           | high       | **Local complexity**      |
| A2 `switch` places ↔ set of kinds  | functional                    | other layers, client | high       | **Global complexity**     |
| B1 `AnswerKind` ↔ its own rules    | functional                    | same class           | high       | Balanced (cohesion)       |
| B2 `Match` → `Question`            | contract                      | other module         | low        | Balanced (loose coupling) |
| C1 Subclass ↔ base `Question`      | intrusive (inherited state)   | same module          | high       | Balanced, but rigid       |
| C2 Class hierarchy ↔ ORM mapping   | model                         | infrastructure       | high       | **Unbalanced**            |

**Summary.**

| Criterion                        | A                                    | B                      | C                     |
| -------------------------------- | ------------------------------------ | ---------------------- | --------------------- |
| Balance                          | Local and global complexity (A1, A2) | Balanced               | Unbalanced (C2)       |
| Adding a kind                    | Change every `switch`                | One class, client view | Subclass and mapping  |
| Second axis (prompt: text/audio) | More `switch`es                      | Second object          | Class per combination |
| Risk to multiple choice          | High                                 | Low                    | Medium                |

#### 4.2.3 Decision and consequences

> **Alternative B was chosen:** answer kinds as objects (_Strategy_, GoF) and a `GivenAnswer`
> value object (Evans) instead of `optionId`.

**Justification.**

1. **Strong coupling stays close (B1).** Everything about a kind is in one class.
2. **Weak coupling across the distance (B2).** A new kind does not touch the Match, its events or
   the use cases.

**Accepted costs.**

- More small classes, and a kind-specific answer format shared between API and client.
- The client still changes for every kind.
- Typed answers can be rejected for a missing spelling; the catalog must list common variants.

**Planned effect on the diagrams.** The scenario is not implemented yet, so the diagrams still show
the current model. These changes will be made in `DomainModel.drawio` and `ComponentDiagram.drawio`
together with the implementation.

| Decision                                                                                       | Where it will appear                                 |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `Question` ◆ 1 `AnswerKind` (interface) with `MultipleChoice`, `TypedAnswer`, `WordOrder`      | `DomainModel.drawio` (Catalog)                       |
| `AnswerOption` (4) owned by `MultipleChoice` instead of `Question`                             | `DomainModel.drawio` (Catalog)                       |
| `GivenAnswer` value object in `PlayerAnswer`; association `selected` to `AnswerOption` removed | `DomainModel.drawio` (Quiz Match)                    |
| `Match.answer(AnswerOption)` becomes `Match.answer(GivenAnswer)`                               | `DomainModel.drawio` (Quiz Match)                    |
| Question Catalog: question kinds (choice, typed, word order)                                   | `ComponentDiagram.drawio` (Match / Gameplay Service) |

No new component and no new dependency: the change stays inside the Match / Gameplay Service and
the client.

**Implementation status: open.**

---

## 5. Existing design pattern instances

### 5.1 Keeping rules in one place with the Specification pattern

#### Problem in context

The expiry job needs every overdue match from the database, and the match itself has to reject
moves after the deadline. Both must use the same rule: "a running match whose turn deadline has
passed". Before, this rule was written twice: in the domain, in `Match.isOverdue`
(`status === "STARTED" && deadline !== null && now >= deadline`), and as a copy in SQL, in the
MikroORM repository's `findOverdueIds` (`{ _status: "STARTED", _turnDeadline: { $lte: now } }`).
This is _Duplicated Code_ (Fowler, _Refactoring_, ch. 3): the same knowledge written down twice.

- A change of the rule (e.g. a grace period, paused matches, or another rule for a real-time
  `PlayMode`, see 4.1) had to be made in two places.
- The tests could not catch a forgotten SQL change, because they use the in-memory repository,
  which called the domain rule.
- If the SQL finds _too many_ matches, nothing goes wrong: `ExpireOverdueMatches` checks each match
  again after locking it
  ([`expireIfOverdue`](../apps/api/src/application/expire-overdue-matches.ts#L26)). If it finds
  _too few_, those matches never expire, and nothing reports it.

#### The pattern: selection and implementation

**Pattern and rationale.** [_Specification_](https://martinfowler.com/apsupp/spec.pdfs):
the rule becomes an object of its own with `isSatisfiedBy(candidate)`. It can be used to check one
object and to select objects from a repository. The rule is now written only in `OverdueMatch`.
The match checks itself with it, the in-memory repository filters with it, and the database
repository turns its criteria (`state`, `now`) into the query. The repository method takes the
specification instead of a date, so the rule a caller selects by is visible in its signature.
There is only one specification so far, so there is no general `Specification<T>` interface yet.
It can be added when the next rule (see "Remaining" below) becomes a specification.

**Mapping to the implementation.**

| Pattern role                | Concrete implementation                                                                                                                      | Explanation                                                                                                                                                                                                        |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Specification               | [`OverdueMatch`](../apps/api/src/domain/match/overdue-match.ts#L11-L25)                                                                      | A value object holding the moment (`now`) and the required state (`StartedState`).                                                                                                                                 |
| `isSatisfiedBy`             | [`OverdueMatch.isSatisfiedBy`](../apps/api/src/domain/match/overdue-match.ts#L18-L24)                                                        | The only place the rule is written.                                                                                                                                                                                |
| Candidate                   | [`Match`](../apps/api/src/domain/match/match.ts#L25) via its getters `status` and `turnDeadline`                                             |                                                                                                                                                                                                                    |
| Check of one object         | [`Match.isOverdue`](../apps/api/src/domain/match/match.ts#L126-L128)                                                                         | Delegates to the specification; it is used to reject moves ([`requirePlayableRound`](../apps/api/src/domain/match/match.ts#L360)) and to expire ([`expireIfOverdue`](../apps/api/src/domain/match/match.ts#L243)). |
| Selection from a repository | [`MatchRepository.findIdsSatisfying`](../apps/api/src/domain/match/repositories.ts#L11)                                                      | Takes the specification instead of a date.                                                                                                                                                                         |
| Selection in memory         | [`InMemoryMatchRepository.findIdsSatisfying`](../apps/api/test/support/in-memory-repositories.ts#L117-L119)                                  | Uses `isSatisfiedBy` directly.                                                                                                                                                                                     |
| Translation into a query    | [`MikroOrmMatchRepository.findIdsSatisfying`](../apps/api/src/infrastructure/persistence/repositories/mikro-orm-match.repository.ts#L25-L34) | Builds `status = 'STARTED' AND turn_deadline <= now` from the specification's fields; `MatchStateType` (5.4) turns the state into its name. A `NULL` deadline never matches `<=`, which covers the null check.     |
| Client                      | [`ExpireOverdueMatches`](../apps/api/src/application/expire-overdue-matches.ts#L15)                                                          | `findIdsSatisfying(new OverdueMatch(this.now()))`                                                                                                                                                                  |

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
  criteria change, its translation in one class and not in multiple (often not obvious) places in the app.
- **+** The rule has a name and its own tests, independent of the match flow. This improves testability (its very easy to test)
- **−** The translation into SQL still has to match `isSatisfiedBy`. A test against Postgres would
  make this safe.
- **−** One more class, and the repository interface depends on it. This means more code for the same thing.

_Alternatives:_ documenting the SQL as a prefilter that may find too many but never too few
(the rule would still exist twice), and a contract test that runs the same cases against the
Postgres repository and against the domain.

_Remaining:_ three more rules are still written in several places (see 6.1).

### 5.2 Strategy Pattern for changing calculation of scores

#### Problem in context

When a match is over, Gamification gives each player points: per correct answer plus a win bonus for the winner. That works against a random opponent.
To prevent misusing the win bonus in set up games against friends, these games only have the correct answer reward and no win reward. Later also tournaments should be there with both strategies possible to choose by the creator of the tournament.
Also more rules are planned, e.g. a bonus for fast answers. Written as conditionals on the game mode in Gamification, every new rule and every new kind of match would change the same method, and a tournament could not choose its rule itself.

#### The pattern: selection and implementation

**Pattern and rationale.** [_Strategy_](https://refactoring.guru/design-patterns/strategy) (GoF). Each scoring rule is a class behind the common interface `ScoringStrategy`. The
**context** is `FinishedMatch`: it is created with one strategy, holds it and delegates
`pointsFor` to it, passing itself as the argument (GoF: "the context can pass itself as an argument to
Strategy operations").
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
  choose ranked or friendly scoring without any change in Gamification. Friendly matches use the FriendlyScore. And so on.
- **−** Because the choice crosses a context boundary as a name, a lookup table is still needed to
  restore the object. It lives next to the strategies, in the domain,
  because which object stands behind a mode is a game rule, not a technical choice.
- **−** For two rules that differ only in the bonus, a flag would be shorter. The pattern pays off
  with the planned rules (speed bonus, tournaments).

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

**Pattern and rationale.** Two patterns work together. This is also specified in Martin Fowlers paper at the end as possible combination.

- [_Specification_](https://martinfowler.com/apsupp/spec.pdf) (Evans, Fowler): the rule is an object
  with `isSatisfiedBy(candidate)`. Here the candidate is the player's `RewardCounts` (matches played,
  matches won, correct answers). Besides the yes/no answer, every specification reports its
  `progress` from 0 to 1, which the "locked" (progress) list of the web app shows. This is the general
  `Specification<T>` that 5.1 left for later; `OverdueMatch` is not changed.
- [_Composite_](https://refactoring.guru/design-patterns/composite) (GoF): `AllOf` and `AnyOf` hold
  child conditions and are checked like a single one, so clients cannot tell a leaf from a tree and
  trees can nest. `AllOf` is satisfied when every child is and shows the progress of its
  furthest-behind child; `AnyOf` is satisfied when some child is and shows its furthest-ahead
  child.

`Badge` implements the `Reward` contract of Gamification: `appliesTo` is always true, and
`isCompletedBy(counts)` asks its condition. `RewardProgress` keeps the counts and does not know
that badges have conditions, so daily quests can implement `Reward` differently.

There are two differences from GoF. First, the leaves and the composites share one interface,
`Condition`, which plays the _Component_ role. It is a `Specification<RewardCounts>` with two more
members: `kind`, so that the tree can be saved, and `describe`, which gives the text shown in the
web app. Second, the composites get their children in the constructor and have no `add` or
`remove`, because a condition never changes after it is created.

**Mapping to the implementation.**

| Pattern role           | Concrete implementation                                                                                                                                                                                                                                | Explanation                                                                                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Specification          | [`Specification<T>`](../apps/api/src/domain/gamification/badge/specification.ts#L5-L9)                                                                                                                                                                 | `isSatisfiedBy(candidate)` and `progress(candidate)`.                                                                                                                                         |
| Component              | [`Condition`](../apps/api/src/domain/gamification/badge/conditions.ts#L8-L12)                                                                                                                                                                          | A `Specification<RewardCounts>` that can be stored (`kind`) and described.                                                                                                                    |
| Leaves                 | [`WinMatches`](../apps/api/src/domain/gamification/badge/conditions.ts#L36-L50), [`CorrectAnswers`](../apps/api/src/domain/gamification/badge/conditions.ts#L52-L66), [`PlayMatches`](../apps/api/src/domain/gamification/badge/conditions.ts#L68-L82) | "At least `n` of one count"; they share [`CountCondition`](../apps/api/src/domain/gamification/badge/conditions.ts#L15-L33).                                                                  |
| Composites             | [`AllOf`](../apps/api/src/domain/gamification/badge/conditions.ts#L108-L123), [`AnyOf`](../apps/api/src/domain/gamification/badge/conditions.ts#L126-L141)                                                                                             | Hold child conditions; `every` / `some` for the check, lowest / highest child for the progress.                                                                                               |
| Client                 | [`Badge`](../apps/api/src/domain/gamification/badge/badge.ts#L7-L34)                                                                                                                                                                                   | Holds one condition and delegates `isCompletedBy` to it.                                                                                                                                      |
| Use of the check       | [`RewardProgress.evaluate`](../apps/api/src/domain/gamification/reward-progress.ts#L59-L71)                                                                                                                                                            | Adds the match to the counts and completes the reward when `reward.isCompletedBy(counts)`.                                                                                                    |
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
  class and one entry in the map of `BadgeConditionType`. THis simplifies the creation of new badges and the developer has everything in one spot (high intuitiveness).
- **+** The check and the progress come from the same object, so the list of locked badges cannot
  disagree with the moment a badge is earned.
- **+** Conditions are tested alone, without matches or a database. This leads to better testability.
- **−** The conditions only see `RewardCounts`. A rule about something else (e.g. a category) needs
  another count or a Reward that uses `appliesTo`.

_Alternatives:_ a `switch` over a badge kind in `Badge` (shorter for four badges, but every new
goal edits it and nothing can be combined), and one column per rule (no nesting).

### 5.4 State Pattern for MatchStates

#### Problem in context

A match goes through four statuses: `UPCOMING to STARTED to COMPLETED or EXPIRED`. What a player may
do, and how the result is decided, depends on the status:

- Only an upcoming match can be started.
- Choosing a category, showing a question and answering are only allowed while the match runs.
- Only a running match can be completed or expire.
- A completed match is won by the higher score. An expired one is won by the player who did _not_ miss the
  deadline, whatever the scores.

Before, `Match` made these decisions with conditionals on its status string, spread over several
methods (_Switch Statements_). Section 6.2 lists where they were, their consequences, and the
refactoring that led to this pattern.

#### The pattern: selection and implementation

**Pattern and rationale.** [_State_](https://refactoring.guru/design-patterns/state) (GoF): `Match` holds a state object, one class per status, and
delegates every status-dependent decision to it. Each state defines its own transitions (here the state
returns the successor), so an illegal transition throws. Actions forbid
by default (e.g. `complete` or `expire`), so a state overrides only what it allows. The queries `isOver` and `winner` are
abstract, so every state must answer them. The database keeps the plain `status` column and converts it to/from the state object.

**Mapping to the implementation.**

| Pattern role    | Concrete implementation                                                                                                                                                                                                                                                                          | Explanation                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Context         | [`Match._state`](../apps/api/src/domain/match/match.ts#L28)                                                                                                                                                                                                                                      | Its behaviour depends on the status and delegates it to the state. |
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

- **+** The rules of one status are in one class. The rule "An expired match is won by the player who did
  not miss the deadline" is only in
  [`ExpiredState.winner`](../apps/api/src/domain/match/match-state.ts#L113-L116), and the score
  comparison only in [`CompletedState.winner`](../apps/api/src/domain/match/match-state.ts#L97-L103). This leads to clear separation of concerns as the ExpiredState is the only one that handles the winner calculation.
- **+** `Match` has no status guards any more. Every move (choose a category, show a question,
  answer) goes through [`requireCurrentRound`](../apps/api/src/domain/match/match.ts#L365-L367), so
  a move on an upcoming or finished match is rejected in one place. `start()` on a running match or
  `complete()` on an expired one throws a `CONFLICT` from the base class, because they do not have this methods overridden.
- **+** A new status such as `FORFEITED` (from 6.2) is a `ForfeitedState` with `isOver` and
  `winner`, a `forfeit()` in `StartedState`, and an entry in
  [`STATE_BY_STATUS`](../apps/api/src/infrastructure/persistence/schemas/match-state.type.ts#L12-L17).
  The compiler reports a missing query or map entry. A forgotten action
  throws instead of silently doing nothing. The existing states do not change.
- **−** Five classes replace four conditionals. `UpcomingState` and `StartedState` only answer
  `false`/`null` to the queries. The pattern pays off with the next status, not yet now.
- **−** The transitions are spread over the state classes. The state diagram above is the only
  place where they can be seen together.
- **−** The persistence needs a custom type
  ([`MatchStateType`](../apps/api/src/infrastructure/persistence/schemas/match-state.type.ts#L19-L37))
  to convert the column to a state and back, and `OverdueMatch` now holds a `StartedState` instead of
  the string `"STARTED"`. This introduces more complexity in saving the states. An unknown value in the column only fails when the match is loaded.

_Alternatives:_

- Keep the `if`s on the status string: the least code, but the smell stays, and a new state e.g. `FORFEITED` would
  have to be added to `start`, `isOver`, `activeRound` and `winner` by hand. If a place is missed this would cause most likely a bug.
- An exhaustive `switch` on the `MatchStatus` union with a `never` check in each method: the
  compiler then reports a forgotten case as well, without new classes. The rules stay sorted by
  method instead of by status, so the rules of one status are still spread over `Match`. Also this would not fix the code smell `Switch Statements`.

## 6. Existing code smells and possible refactorings

### 6.1 Duplicated Code — selection rules in the repository adapters

**Location and evidence.** The same smell as in 5.1: a rule for selecting aggregates is written in
each repository adapter instead of once in the domain (_Duplicated Code_).

| Rule                                                                       | Written in                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lobby "open for a player": searching, same mode, player not in it yet      | [`MikroOrmLobbyRepository.findOpenFor`](../apps/api/src/infrastructure/persistence/repositories/mikro-orm-lobby.repository.ts#L17-L28), [`InMemoryLobbyRepository.findOpenFor`](../apps/api/test/support/in-memory-repositories.ts#L80-L86), guards of [`Lobby.join`](../apps/api/src/domain/matchmaking/lobby.ts#L58-L64)                              |
| Lobby "the player is searching": searching, player in it                   | [`MikroOrmLobbyRepository.findSearchingBy`](../apps/api/src/infrastructure/persistence/repositories/mikro-orm-lobby.repository.ts#L30-L35), [`InMemoryLobbyRepository.findSearchingBy`](../apps/api/test/support/in-memory-repositories.ts#L88-L94)                                                                                                     |
| Question "fits the round": category, difficulty, not used yet in the match | [`MikroOrmQuestionRepository.pickRandom`](../apps/api/src/infrastructure/persistence/repositories/mikro-orm-question.repository.ts#L7-L22), [`InMemoryQuestionRepository.pickRandom`](../apps/api/test/support/in-memory-repositories.ts#L52-L63); [`Match.chooseCategory`](../apps/api/src/domain/match/match.ts#L165-L178) checks only "not used yet" |

**Design consequences.**

- A change of a rule (e.g. matching by skill level) has to be made in every place.
- The tests use the in-memory repositories, so they cannot catch an SQL query that drifts apart.
- The domain does not check what the repositories return: the match accepts questions of another
  category or difficulty, and a wrongly found lobby makes `Lobby.join` throw instead of opening a
  new lobby.

**Possible refactoring.** _Specification_ (Evans & Fowler, "Specifications"), as `OverdueMatch` in
5.1: one object per rule (`OpenLobbyFor`, `SearchingLobbyOf`, `QuestionFitsRound`). The domain
checks with `isSatisfiedBy`, the in-memory repository filters with it, and the MikroORM repository
translates it into the query. With three specifications, a common `Specification<T>` interface
becomes worthwhile.

**Implementation status: open.**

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
We use the [State](https://refactoring.guru/design-patterns/state) variant because the status governs the behaviour of the whole match and changes at
runtime.

Two deviations from the refactoring.guru mechanics, both covered by GoF's notes on State:

- **No static factory on the state class.** The states create their successors (GoF: the state
  subclasses define the transitions), so value → state is only needed when loading. It lives in
  the persistence (`MatchStateType`).
- **Not every method is abstract.** Actions keep a default that throws (as in GoF's `TCPState`), so
  a state overrides only what it allows. The queries `isOver` and `winner` are abstract, because a
  default for them would be silently wrong for a new status.

**Implementation status: implemented.** The result is the State pattern instance in 5.4.

### 6.3 Feature Envy — the friend-challenge use cases

**Location and evidence.** The use cases decide on the data of `FriendChallenge` instead of
asking the challenge to decide:

- [`AcceptFriendChallenge.execute`](../apps/api/src/application/accept-friend-challenge.ts#L30-L35)
  and [`DeclineFriendChallenge.execute`](../apps/api/src/application/decline-friend-challenge.ts#L17-L22)
  read `challenge.status` and `challenge.challengedPlayerId` and check themselves whether the
  player may respond.
- The rule "only the invited player may respond" is not in `FriendChallenge` at all.
  [`accept(at)` and `decline(at)`](../apps/api/src/domain/matchmaking/friend-challenge.ts#L70-L76)
  do not take a player, so any caller can skip the rule.
- The rule "only while pending" is written three times: in both use cases and again in
  [`FriendChallenge.respond`](../apps/api/src/domain/matchmaking/friend-challenge.ts#L90-L92).

This is the smell [_Feature Envy_](https://refactoring.guru/smells/feature-envy): "a method
accesses the data of another object more than its own data". Here it is not the whole method:
`execute` mostly coordinates its own collaborators (repositories, clock). Only the guard block
envies `FriendChallenge`. The three copies of the pending check are the result of it
([_Duplicate Code_](https://refactoring.guru/smells/duplicate-code)), and a change of the
responder rule has to be made in both use cases
([_Shotgun Surgery_](https://refactoring.guru/smells/shotgun-surgery)).

[`InviteFriend.execute`](../apps/api/src/application/invite-friend.ts#L26-L28) has a related
problem, but it is not Feature Envy, because no challenge exists yet at that point. It repeats the
check "a player cannot challenge themselves" that
[`FriendChallenge.create`](../apps/api/src/domain/matchmaking/friend-challenge.ts#L36-L38)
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

1. Extract the guard block of the use cases.
2. Move it into `FriendChallenge.respond`, next to the existing pending check, which replaces the
   copies. The check order stays the same (pending first, then player), so the error responses
   do not change. The player check keeps the code `NOT_ALLOWED`.
3. Change the signatures to `accept(playerId, at)` and `decline(playerId, at)`. The use cases then
   only load, call and save.

For `InviteFriend` the duplicated check is simply removed, because `FriendChallenge.create`
already throws the same error.

The use cases still read `challengerPlayerId` and `challengedPlayerId` afterwards, to start the
match. That is coordination, not a decision about the challenge, so it is not Feature Envy.

The page's "When to Ignore" case does not apply: the behaviour is not kept apart on purpose to
change it at runtime, as with Strategy or Visitor.

**Implementation status: open.**

## Deliverables Iteration 1

| Artifact                         | Location                       |
| -------------------------------- | ------------------------------ |
| This design document             | `docs/design.md`               |
| Domain model (UML class diagram) | `docs/DomainModel.pdf`         |
| Domain model (draw.io XML)       | `docs/DomainModel.drawio`      |
| Component diagram (draw.io XML)  | `docs/ComponentDiagram.drawio` |
| Component diagram (PDF)          | `docs/ComponentDiagram.pdf`    |

## Deliverables Iteration 0

| Artifact                         | Location                                                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| This design document             | [`docs/design.md`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/design.md)                             |
| Domain model (UML class diagram) | [`docs/DomainModel.pdf`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/DomainModel.pdf)                 |
| Domain model (draw.io XML)       | [`docs/DomainModel.drawio`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/DomainModel.drawio)           |
| Component diagram (draw.io XML)  | [`docs/ComponentDiagram.drawio`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/ComponentDiagram.drawio) |
| Component diagram (PDF)          | [`docs/ComponentDiagram.pdf`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/ComponentDiagram.pdf)       |
| Event Storming source            | [`docs/Eventstorming.pdf`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/Eventstorming.pdf)             |
