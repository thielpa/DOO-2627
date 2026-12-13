# Design Document

## 1. Project overview

**Quizduel** is a multiplayer quiz game for practising languages. Players create an account,
choose a game mode, and compete in matches by answering questions by category and difficulty. The
game supports four modes: Solo (random opponent), Solo with Friend, Teams, and Tournament. Players
earn scores, badges and daily quest rewards, and can invite friends, form teams and share results.
Players do not need to be online at the same time as their opponent: a match is played in turns,
and each player has a deadline for their turn.

Implemented so far (iteration 1): a 1vs1 match against a random opponent, with categories,
questions, turn deadlines and match expiry. In iteration 2, players are told about their turn and
about the end of a match by in-app notifications (see 4.3).

| Concern  | Choice                                                          |
| -------- | --------------------------------------------------------------- |
| Frontend | React SPA (TanStack Router and Query, PrimeReact)               |
| Backend  | Hono on Bun, TypeScript                                         |
| Database | PostgreSQL, mapped with MikroORM (`EntitySchema`)               |
| Cache    | Redis / Valkey (planned, for live match state and leaderboards) |

---

## 2. Domain discovery and modeling

### 2.1 EventStorming

> Full board: [`docs/Eventstorming.pdf`](./Eventstorming.pdf)

The EventStorming board follows a player from creating an account to the end of a match. It
splits the domain into five bounded contexts:

| Bounded context | Aggregate(s)                  | Main events                                                                                                                                                       |
| --------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account/Profile | Player Profile                | account created, user logged in, language chosen                                                                                                                  |
| Matchmaking     | Lobby, Invitation, Tournament | game mode selected, random opponent found, friend accepted challenge, team formed, games assigned, tournament ended                                               |
| Match           | Match                         | match started, difficulty level chosen, round started, category chosen, question answered, question time expired, round completed, match completed, match expired |
| Gamification    | Rewards                       | score calculated, leaderboard changed, badge earned, daily quest completed, reward claimed                                                                        |
| Social          | Player Invitation             | results were shared, friend invited, friend accepted, friend request expired                                                                                      |

The policies on the board connect the contexts and describe the rules of a match:

- _When a game mode is selected,_ Matchmaking starts the search, the challenge or the team
  formation; once players are found, a match is started.
- _When a category is chosen,_ the opponent gets a "question ready" notification (external
  notification provider).
- _When a round is left,_ the next round starts; otherwise the match is completed.
- _When the turn deadline passed,_ the match expires.
- _When a match is completed,_ Gamification calculates the score and updates daily quests and
  badges; in a tournament, the next match or phase is started.
- _When a friend request is not accepted within 48 h,_ it expires.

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
- **Notification:** a **Notification** (type `TURN_PASSED`, `MATCH_COMPLETED` or `MATCH_EXPIRED`)
  belongs to one recipient and refers to a match by ID only. It owns one **Delivery** per channel
  (`IN_APP`, `EMAIL`) with a status (`PENDING`, `SENT`, `FAILED`). It was added for the change
  scenario in 4.3.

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
| Notification      | Turns the match events into stored notifications, delivers them per channel, serves the bell (see 4.3).   |

| From              | To                    | Trigger                                                      |
| ----------------- | --------------------- | ------------------------------------------------------------ |
| Account / Profile | Matchmaking           | user logged in → select game mode                            |
| Matchmaking       | Match / Gameplay      | match created                                                |
| Match / Gameplay  | Gamification          | match completed → calculate score                            |
| Real-Time Gateway | Match / Gameplay      | answer received in a live match                              |
| Match, Social     | Notification Provider | question ready; friend invited                               |
| Match / Gameplay  | Notification          | turn passed, match completed or expired (domain events, 4.3) |
| Account / Profile | Identity Provider     | login, create account                                        |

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

### 4.3 Scenario 3 — In-app notifications (Iteration 2)

> **"A player is told, inside the app, when something happens in their matches (their turn, a
> finished match, an expired match), even if the player is not looking at that match."**

#### Change scenario and design context

In iteration 1 the notification was only a `<<use>>` dependency on the external Notification
Interface. In the new scenario the **Notification** bounded context is implemented:

- The domain events of the match (`TurnPassed`, `MatchCompleted`, `MatchExpired`) create
  a **Notification** for each affected player.
- Each Notification has one **Delivery** per channel. Today only `IN_APP` exists; `EMAIL` is a
  port without implementation.
- The web client shows a bell with an unread counter and learns about new notifications by
  polling.

**Why this change is plausible.**

- Matches are played turn by turn, and the players do not need to be online at the same time (see
  1). A player has 24 hours for a turn (`TURN_DEADLINE_HOURS`); after that, the expiry job ends
  the match and the player loses (`MatchExpired` with `missedByPlayerId`). Without a notification,
  a player can lose a match only because they did not know it was their turn.
- The component diagram of iteration 1 already has an external Notification Provider for e-mail
  or push. So new channels are expected, and the context must accept them without changing the
  rules that decide who is notified.
- The Match context is owned by another team member, so the contract between both contexts must be
  explicit and small.

**Parts of the system affected.** Traced through the domain model and the components:

| Part                                                                                    | Change                                                                                                                                                                       |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Match`, `Round`, `PlayerAnswer`                                                        | None. `Match` already raises `TurnPassed`, `MatchCompleted` and `MatchExpired` (#17). `Round` and `PlayerAnswer` are not read: the events carry what the notifications need. |
| `Lobby`, `FriendChallenge`, `Player`, `Category`, `Question`                            | None. Notification refers to players and matches by ID only, and does not show category or question data.                                                                    |
| `Score`, `RewardProgress` (Gamification)                                                | None. Gamification subscribes to the same events on its own; the two contexts do not know each other.                                                                        |
| Event contract (`domain/shared/events`)                                                 | None. The handlers read only `eventId`, `matchId`, `playerIds`, `winnerId`, `missedByPlayerId` and, for a turn, `fromPlayerId`, `toPlayerId`, `roundNumber` and `deadline`.  |
| New: `Notification` (aggregate root), `Delivery`, `NotificationType`, `DeliveryChannel` | New Notification context: domain, three handlers, relay job, `DeliverySender` port and `InAppSender`, repository.                                                            |
| Composition root (`main.ts`)                                                            | Three subscriptions to the event dispatcher and the start of the relay job.                                                                                                  |
| Backend API (HTTP)                                                                      | New routes `GET /api/notifications` and `POST /api/notifications/:id/read`.                                                                                                  |
| Client (React Web App)                                                                  | New bell component, polling hook (`useNotifications`) and a link in the header.                                                                                              |
| Database                                                                                | New tables `notification` and `notification_delivery`; no change to existing tables.                                                                                         |

**Situation before the change.** Match and Social called the Notification Interface directly
(`<<use>>` arrows in the component diagram). There was no stored notification, no read state and
no guarantee that a notification is sent if, and only if, the match change was saved. A failure of
the provider could break the player's move or silently lose the notification of a turn. The
notification code was spread over the services that produce the facts, so cohesion was low.

**Alternatives analysed.**

- **A. Direct calls.** The Match use cases (or a handler in the match transaction) call the
  provider for e-mail or push themselves.
- **B. Notification context with event subscription, transactional outbox and polling.** The
  context subscribes to the domain events, stores the Notification and its Deliveries in the
  transaction of the match, and a relay sends them afterwards. The client polls a small REST API.
- **C. Separate notification service with a message broker and push to the client.** Events go
  through a broker (e.g. RabbitMQ or Kafka), and the client holds a WebSocket or SSE connection.

#### Coupling and cohesion analysis

The analysis uses the three dimensions of coupling from Khononov (_Balancing Coupling in Software
Design_), as in 4.1:

- **Strength:** how much knowledge two parts share. From strongest to weakest: _intrusive_ (uses
  the internals of the other part), _functional_ (both implement the same business rule or must
  change together), _model_ (shares the model of the other part) and _contract_ (knows only a
  published interface).
- **Distance:** how far apart the parts are: the same module, another module of the same
  deployable, another deployable, or an external system. The larger the distance, the more a change
  that crosses it costs.
- **Volatility:** how likely the part that is depended on is to change.

The rule: strong coupling is fine at a short distance (this is cohesion), and a long distance is
fine with weak coupling (this is loose coupling). Strong coupling over a long distance is a problem
when the other part changes often, because every change travels far ("global complexity").

**Integrations per alternative.**

- **A. Direct calls.**
  - _A1, Match use cases → provider._ **Distance:** the longest, an external system. **Strength:**
    functional. Match must know the model of the provider (format of a message, address, channel),
    and it also owns the delivery rules: when to send and how often to retry. **Volatility:** high. Channels, providers and
    their APIs change, and each change reaches the match code. Strong, distant and volatile, so this
    is global complexity.
  - _A2, match transaction → provider availability._ **Distance:** external system. **Strength:**
    functional. The move of the player and the sending must succeed or fail together, but an
    external call cannot join the database transaction. **Volatility:** high (the provider can be
    slow or down). A provider failure breaks the move or loses the notification.
- **B. Notification context with outbox and polling.**
  - _B1, Notification handlers → event contract._ **Distance:** another module (Match and
    Notification are separate contexts in the same deployable). **Strength:** contract. The events are
    a published, versioned interface made for other contexts, not the internal model of `Match`.
    The handlers read only a few of their fields (see "Parts of the system affected") and know
    nothing about `Match`, `Round` or the game rules. A Biome rule stops Notification from importing
    Match or Matchmaking code. **Volatility:** low. The events describe stable facts of the game. Weak coupling
    over a distance, so this is loose coupling.
  - _B2, handlers ↔ `Notification` model and outbox._ **Distance:** the same module. **Strength:**
    functional. The rules "who is told what" and the state of each delivery must change together.
    **Volatility:** high (new types and channels will come). Strong coupling at a short distance is
    the cohesion we want: these changes stay inside the Notification module.
  - _B3, relay → `DeliverySender` port._ **Distance:** the same module. **Strength:** contract. The
    relay calls `send` and does not know if the channel is in-app or e-mail. **Volatility:** high,
    because the channels change. The volatile part is behind a port, so a new channel is a new
    adapter and the relay does not change.
  - _B4, web client → REST API._ **Distance:** another deployable (browser and server).
    **Strength:** contract. The client knows two routes, a JSON shape and an opaque cursor, not the
    tables or the domain. **Volatility:** medium. The transport (polling) can change to SSE or
    WebSocket later, but that change stays between the hook `useNotifications` and the route.
- **C. Separate service with a broker.**
  - _C1, Match → broker → Notification service._ **Distance:** another service, over the network.
    **Strength:** contract (the same events as in B1). **Volatility:** low. Balanced, like B1, but
    it needs a broker and a second deployable.
  - _C2, Match database ↔ broker._ **Distance:** two separate systems. **Strength:** functional.
    The match change and the message must be saved together (dual write). **Volatility:** high (a
    broker can be down). This is global complexity again, and it is only solved with an outbox,
    which is the core of B.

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

**Cohesion.**

| Criterion                          | Before (direct `<<use>>` calls)       | After (Notification context)                               |
| ---------------------------------- | ------------------------------------- | ---------------------------------------------------------- |
| Responsibility of Match            | Rules **and** the sending of messages | Only rules; it publishes events                            |
| Responsibility of Notification     | Does not exist                        | Create, store, deliver and read notifications (functional) |
| Reasons for Notification to change | -                                     | New channel, new notification type, delivery policy        |
| Repeated rules                     | Each service decides when to notify   | One place maps events to recipients                        |

#### Alternatives, decision, and consequences

> **Alternative B was chosen:** a **Notification context** that subscribes to the domain events of
> the Match context, stores each Notification with its Deliveries as a **transactional outbox**,
> and is read by the client through a **polling API with a cursor**.

**Justification.**

1. **Strong coupling stays close (B2).** The rules for recipients and the delivery state change
   together, and they are in one module.
2. **Weak coupling across the distance (B1, B4).** Notification depends only on the event contract
   and the client only on a small REST interface. The Biome rule of
   [D6](decisions/notification.md) makes this a CI check.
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
idempotent. For the client we follow Anubhav, [_System Design Day 14: Polling — The Simplest
Communication Pattern in Distributed Systems_](https://medium.com/@anubhav020909/system-design-day-14-polling-the-simplest-communication-pattern-in-distributed-systems-ebd78057e9eb)
(Medium, 29/12/2025): fixed-interval polling is simple and plain HTTP, and it fits infrequent
updates, no strict real-time need and moderate scale. How each pattern appears in the code is in
5.5 to 5.9. The smaller implementation decisions (D1 to D9), each with the options considered, are
recorded in [`decisions/notification.md`](decisions/notification.md).

**Patterns used.** The table below lists the patterns in the Notification context. The Match
context publishes domain events (the Domain Event pattern); this context only listens to them. A
Biome lint rule keeps the contexts apart: the Notification context may import only the shared event
types (see the `noRestrictedImports` overrides in [`biome.json`](../biome.json)). This is a lint
rule, not a design pattern, so it is not in the table.

| Pattern                                      | Problem it solves here                                                 | Where in the code                                                                                                                                                                                                                                       | Main trade-off                                                          | Source                                                                                                                                                                           |
| -------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain Events, publish/subscribe             | Notify without Match knowing the Notification context                  | [`domain/shared/events`](../apps/api/src/domain/shared/events/match-events.ts), [`InProcessEventDispatcher`](../apps/api/src/infrastructure/events/in-process-event-dispatcher.ts), subscriptions in [`main.ts`](../apps/api/src/main.ts)               | Synchronous, in the request; a failing handler fails the move           | [Fowler](https://martinfowler.com/eaaDev/DomainEvent.html); Evans, _Domain-Driven Design_                                                                                        |
| Transactional Outbox (5.5)                   | Save the match change and its notifications together, never one only   | [`NotificationRecorder`](../apps/api/src/application/notification/notify.ts) (Sender), table `notification_delivery` (Message outbox), [`RelayPendingDeliveries`](../apps/api/src/application/notification/relay-pending-deliveries.ts) (Message relay) | Delivery is delayed by one relay cycle; at-least-once                   | [microservices.io](https://microservices.io/patterns/data/transactional-outbox.html)                                                                                             |
| Polling Publisher (5.5)                      | Move the rows from the outbox to the channels without new infra        | [`startNotificationRelayJob`](../apps/api/src/jobs/notification-relay-job.ts), `claimPendingDeliveries` with `FOR UPDATE SKIP LOCKED`                                                                                                                   | Repeated queries and a delay; replaceable by log tailing                | [microservices.io](https://microservices.io/patterns/data/polling-publisher.html)                                                                                                |
| Idempotent Consumer (5.6)                    | Redelivered events must not duplicate notifications or abort the match | `NotificationRepository.addIfAbsent` in [`mikro-orm-notification.repository.ts`](../apps/api/src/infrastructure/persistence/repositories/mikro-orm-notification.repository.ts), unique `(event_id, recipient_id)`                                       | Plain SQL next to the ORM for one method                                | [microservices.io](https://microservices.io/patterns/communication-style/idempotent-consumer.html)                                                                               |
| Ports and Adapters, senders by channel (5.7) | Add channels (e-mail) without changing the relay                       | [`DeliverySender`](../apps/api/src/domain/notification/delivery-sender.ts) (port), [`InAppSender`](../apps/api/src/application/notification/in-app-sender.ts) (adapter), `EmailSender` (future)                                                         | One more interface; the in-app adapter does nothing yet                 | [Cockburn](https://alistair.cockburn.us/hexagonal-architecture/)                                                                                                                 |
| Aggregate and Repository (5.8)               | Keep `Notification` and its `Delivery` rows consistent                 | [`Notification`](../apps/api/src/domain/notification/notification.ts), [`Delivery`](../apps/api/src/domain/notification/delivery.ts), [`NotificationRepository`](../apps/api/src/domain/notification/repositories.ts)                                   | The repository needs raw SQL for insert-if-absent and for the claim     | Evans, _Domain-Driven Design_; [Fowler, Aggregate](https://martinfowler.com/bliki/DDD_Aggregate.html); [Fowler, Repository](https://martinfowler.com/eaaCatalog/repository.html) |
| Fixed-interval polling with cursor (5.9)     | Keep the bell up to date without push infrastructure                   | [`ListNotifications`](../apps/api/src/application/notification/list-notifications.ts), [`cursor.ts`](../apps/api/src/application/notification/cursor.ts), [`notifications.ts`](../apps/web/src/lib/notifications.ts)                                    | Constant small traffic; up to about 5 s of delay; multi-relay risk (D9) | [Anubhav, Medium](https://medium.com/@anubhav020909/system-design-day-14-polling-the-simplest-communication-pattern-in-distributed-systems-ebd78057e9eb)                         |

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
| `Notification`, `Delivery`, `NotificationType`, `DeliveryChannel`, `DeliveryStatus`   | `DomainModel.drawio` (package Notification)             |
| Notification Service (handlers, repository / outbox, message relay, `DeliverySender`) | `ComponentDiagram.drawio`                               |
| Match → events → Notification handlers → outbox → relay                               | `ComponentDiagram.drawio`                               |
| Web client → `GET /api/notifications`, `POST /api/notifications/:id/read`             | `ComponentDiagram.drawio` (Notifications API interface) |

The old arrows Match → Notification Interface and Social → Notification Interface were kept but
rerouted; the external Notification Interface is reused (future `EmailSender`). The PDFs were
exported again from the `.drawio` sources for iteration 2.

**Implementation status: implemented (iteration 2).**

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

### 5.5 Telling the player without tying delivery to the match transaction — Transactional Outbox with Polling Publisher

#### Problem in context

When a turn passes, the player whose turn it is must be notified. The notification may only exist
if the match change was saved (else the player is told about something that did not happen), and a
saved match change must not lose its notification. A call to an external system inside the
transaction cannot be rolled back, and a call after the commit can be lost if the process dies.
Writing to the database and to a channel are two writes with no common transaction (a _dual
write_).

#### The pattern: selection and implementation

**Pattern and rationale.** _Transactional Outbox_ (Richardson,
[microservices.io](https://microservices.io/patterns/data/transactional-outbox.html)): the message
is stored in a table of the same database, in the same transaction as the state change; a _Message
relay_ later reads the table and publishes. We use the _Polling publisher_ variant of the relay:
a job that queries the table at an interval. It needs no new infrastructure, unlike _transaction
log tailing_.

**Mapping to the implementation.**

| Pattern role      | Concrete implementation                                                                                                                                                                                                                                                                                                                                                       | Explanation                                                                                     |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Sender            | [`notifyOnTurnPassed`](../apps/api/src/application/notification/notify-on-turn-passed.ts), [`notifyOnMatchCompleted`](../apps/api/src/application/notification/notify-on-match-completed.ts), [`notifyOnMatchExpired`](../apps/api/src/application/notification/notify-on-match-expired.ts), via [`NotificationRecorder`](../apps/api/src/application/notification/notify.ts) | Handlers run in the match transaction and write the Notification and its `PENDING` Deliveries.  |
| Message outbox    | Table `notification_delivery`, rows with status `PENDING` ([schema](../apps/api/src/infrastructure/persistence/schemas/notification.schema.ts)); a partial index serves the relay query                                                                                                                                                                                       | The outbox is part of the model: a `Delivery` is a message with state and attempt count.        |
| Message relay     | [`RelayPendingDeliveries`](../apps/api/src/application/notification/relay-pending-deliveries.ts)                                                                                                                                                                                                                                                                              | One cycle: claim a batch, one attempt each, record the result, in one transaction.              |
| Polling publisher | [`startNotificationRelayJob`](../apps/api/src/jobs/notification-relay-job.ts), started in [`main.ts`](../apps/api/src/main.ts); `claimPendingDeliveries` uses `FOR UPDATE SKIP LOCKED`                                                                                                                                                                                        | Interval `NOTIFICATION_RELAY_INTERVAL_MS` (1000); a `running` flag prevents overlapping cycles. |
| Retry policy      | `Delivery.recordFailure(error, at, maxAttempts)`                                                                                                                                                                                                                                                                                                                              | Fixed interval: one attempt per cycle; after 5 attempts the delivery is `FAILED`.               |

**Illustration:** behaviour. The match move and the outbox rows are one commit; the relay is a
second, independent transaction.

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
  (the `Delivery.id`).
- **−** The relay runs in the same process as the API; with several instances, `SKIP LOCKED`
  prevents double sends but not the cursor race of [D9](decisions/notification.md).

_Alternatives:_ _transaction log tailing_ (no polling delay, but needs CDC tooling and
infrastructure); sending from the handler (simple, but not atomic); a message broker (see 5.9).

### 5.6 A repeated event must not duplicate a notification nor abort the match — Idempotent Consumer

#### Problem in context

The dispatcher and the relay deliver at least once, so a handler can see the same `eventId` again.
The first design checked "does a notification exist for this event and recipient" and relied on a
unique constraint as backstop. Under concurrency both checks pass, the second insert violates the
constraint, and since the handler runs inside the match transaction, the failure would roll back
the **match move** because of a duplicate notification.

#### The pattern: selection and implementation

**Pattern and rationale.** _Idempotent Consumer_ (Richardson, _Microservices Patterns_): the
consumer records the identity of the messages it handled and ignores a repeated one. The identity
is `(eventId, recipientId)`, since one event notifies two players. The decision is left to the
database with `INSERT ... ON CONFLICT (event_id, recipient_id) DO NOTHING`, which is atomic and
does not abort the PostgreSQL transaction.

**Mapping to the implementation.**

| Pattern role      | Concrete implementation                                                                                                                                                                                                     | Explanation                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Message identity  | `eventId` of [`DomainEvent`](../apps/api/src/domain/shared/events/domain-event.ts) plus `recipientId`                                                                                                                       | Stored on the `Notification`.                                                                     |
| Duplicate guard   | Unique `notification_event_recipient_unique` in the [schema](../apps/api/src/infrastructure/persistence/schemas/notification.schema.ts)                                                                                     | The database is the single judge, so concurrent requests are safe.                                |
| Insert if absent  | [`NotificationRepository.addIfAbsent`](../apps/api/src/domain/notification/repositories.ts) and its [MikroORM implementation](../apps/api/src/infrastructure/persistence/repositories/mikro-orm-notification.repository.ts) | Inserts the Deliveries only if the Notification row was inserted; returns `false` on a duplicate. |
| Consumer          | [`NotificationRecorder.record`](../apps/api/src/application/notification/notify.ts)                                                                                                                                         | Ignores the result: a duplicate is a normal outcome, not an error.                                |
| Idempotent sender | `DeliveryRequest.idempotencyKey` = `Delivery.id`                                                                                                                                                                            | Same idea on the output side: a repeated key is the same delivery.                                |

**Illustration:** behaviour. When the same event is handled twice (for example, after a retry),
only one notification is saved.

```mermaid
sequenceDiagram
  participant H as :NotificationRecorder
  participant R as :NotificationRepository
  participant DB as PostgreSQL
  H->>+R: addIfAbsent(Notification for eventId E, recipient P)
  R->>+DB: INSERT ... ON CONFLICT (event_id, recipient_id) DO NOTHING
  DB-->>-R: 1 row
  R-->>-H: true (Deliveries inserted)
  H->>+R: addIfAbsent(same eventId E, recipient P)
  R->>+DB: INSERT ... ON CONFLICT (event_id, recipient_id) DO NOTHING
  DB-->>-R: 0 rows
  R-->>-H: false (nothing else inserted)
```

#### Consequences and alternatives

- **+** A duplicate never aborts the match transaction and needs no help from the dispatcher.
- **+** No separate table of processed ids: the notification itself is the record.
- **−** Plain SQL beside the Unit of Work for one method; the in-memory repository used in the
  tests must imitate the behaviour (a Postgres integration test covers the real one).
- **−** The key is one per recipient and event, so an event cannot create two notifications of
  different types for the same person.

_Alternatives:_ a check in code plus the constraint (race, see above); a _savepoint per handler_ in
the dispatcher, which the dispatcher does not do and would put a rule of the Notification context
into the Match infrastructure (see 5.9).

### 5.7 New channels without changing the relay — Ports and Adapters (senders chosen by channel)

#### Problem in context

Today a notification is only shown in the bell, but e-mail or push are the likely next channels.
The relay must not know how a channel works, and adding one must not change the rules that create
notifications.

#### The pattern: selection and implementation

**Pattern and rationale.** _Ports and Adapters_ (Cockburn): the domain declares the interface it
needs (`DeliverySender`), the outer layers implement it. Each sender is a _Strategy_ for one
channel, and the relay selects it by data, the `channel` of the delivery. It is Strategy-like
because there is no separate context class: the relay itself is the context, and the selection is
a lookup in a list of senders, not a configured object.

**Mapping to the implementation.**

| Pattern role     | Concrete implementation                                                                                   | Explanation                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Port             | [`DeliverySender`](../apps/api/src/domain/notification/delivery-sender.ts): `channel` and `send(request)` | In the domain; the request carries the idempotency key and the notification.                            |
| Adapter, current | [`InAppSender`](../apps/api/src/application/notification/in-app-sender.ts)                                | "Sending" is making the notification visible; it always succeeds.                                       |
| Adapter, future  | `EmailSender` (not implemented)                                                                           | Would call the external Notification Provider of the component diagram.                                 |
| Context          | [`RelayPendingDeliveries`](../apps/api/src/application/notification/relay-pending-deliveries.ts)          | Finds the sender with `senders.find(s => s.channel === delivery.channel)`; none means a failed attempt. |
| Configuration    | [`createNotificationUseCases`](../apps/api/src/application/notification/index.ts), option `senders`       | Defaults to the in-app sender only.                                                                     |

**Illustration:** structure.

```mermaid
classDiagram
  direction LR
  class DeliverySender {
    <<interface>>
    +channel: DeliveryChannel
    +send(request) void
  }
  class InAppSender
  class EmailSender {
    <<future>>
  }
  class RelayPendingDeliveries {
    +execute() RelayResult
  }
  class Delivery {
    +channel
    +status
    +attempts
  }
  InAppSender ..|> DeliverySender
  EmailSender ..|> DeliverySender
  RelayPendingDeliveries --> DeliverySender : by channel
  RelayPendingDeliveries ..> Delivery : claims
```

#### Consequences and alternatives

- **+** A new channel is a new class and an entry in the list of senders; the handlers, the model
  and the relay do not change.
- **+** The relay is tested with a fake sender that fails.
- **−** One more interface, and the only adapter today does nothing, so the port is not yet proven
  by a second implementation.
- **−** Channels share the retry policy of the relay. E-mail may need its own (see 5.9).

_Alternatives:_ an `if (channel === "EMAIL")` in the relay (simple, but every channel changes it);
a full Strategy with a registry class (more structure than two channels need).

### 5.8 One consistency unit for a notification and its deliveries — Aggregate and Repository

#### Problem in context

A notification and its deliveries must change together: the relay records the outcome of a
delivery and the visible time of the notification in one step, and a notification is
read at most once. The rules (a delivery is final after `SENT` or `FAILED`, channels are unique,
the first read time is kept) must not be spread over use cases.

#### The pattern: selection and implementation

**Pattern and rationale.** _Aggregate_ (Evans) with `Notification` as the root and `Delivery` as an
owned entity, and _Repository_ (Evans) as the port to load and save it. Outside code changes
a delivery only through the root.

**Mapping to the implementation.**

| Pattern role    | Concrete implementation                                                                                                                                                                                                               | Explanation                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Aggregate root  | [`Notification`](../apps/api/src/domain/notification/notification.ts): `create`, `markRead`, `recordDeliverySuccess`, `recordDeliveryFailure`                                                                                         | Validates its invariants; `isVisibleInApp` and `visibleAt` derive visibility from the `IN_APP` delivery. |
| Owned entity    | [`Delivery`](../apps/api/src/domain/notification/delivery.ts): `PENDING`, `SENT`, `FAILED`                                                                                                                                            | `recordSuccess` and `recordFailure` reject a delivery that is not `PENDING`.                             |
| Repository port | [`NotificationRepository`](../apps/api/src/domain/notification/repositories.ts)                                                                                                                                                       | Named in domain terms: `addIfAbsent`, `listForRecipient`, `claimPendingDeliveries`.                      |
| Adapter         | [`MikroOrmNotificationRepository`](../apps/api/src/infrastructure/persistence/repositories/mikro-orm-notification.repository.ts) with the [`EntitySchema`](../apps/api/src/infrastructure/persistence/schemas/notification.schema.ts) | The domain classes have no ORM decorators.                                                               |
| Identity        | Other contexts are referenced by ID only (`recipientId`, `matchId`)                                                                                                                                                                   | No association to `Match` or `Player`, so the Notification context stays independent.                    |

**Illustration:** structure.

```mermaid
classDiagram
  direction LR
  class Notification {
    <<aggregate root>>
    +create(id, input, createdAt)$
    +markRead(at)
    +recordDeliverySuccess(deliveryId, at)
    +recordDeliveryFailure(deliveryId, error, at, maxAttempts)
    +isVisibleInApp() bool
  }
  class Delivery {
    +channel
    +status
    +attempts
  }
  class NotificationRepository {
    <<interface>>
    +addIfAbsent(notification) bool
    +save(notification)
    +listForRecipient(recipientId, options)
    +claimPendingDeliveries(limit)
  }
  class MikroOrmNotificationRepository
  Notification *-- "1..*" Delivery : deliveries
  NotificationRepository ..> Notification : loads and saves
  NotificationRepository <|.. MikroOrmNotificationRepository
```

#### Consequences and alternatives

- **+** The state rules of a delivery are tested without a database.
- **+** The repository hides `FOR UPDATE SKIP LOCKED` and the cursor query from the use cases.
- **−** The rule "visible in the bell" is written twice: in `Notification.isVisibleInApp` and as a
  filter (`VISIBLE`) in the repository. This is the same smell as 5.1 and 6.1; a _Specification_
  would fix it (see 5.9).
- **−** The repository needs raw SQL for two methods, so the in-memory repository of the tests can
  drift from the real one.

_Alternatives:_ `Delivery` as an aggregate of its own (the relay would not be able to update the
visible time of the notification in the same step); one table with the channel state in JSON (no
queries for the relay).

### 5.9 Keeping the bell up to date — fixed-interval polling with cursor

#### Problem in context

The client must show a new notification within a few seconds. There is no push connection to
the browser, and the update frequency is low: a few notifications per match.

#### The pattern: selection and implementation

**Pattern and rationale.** _Fixed-interval polling_ (Anubhav): the client asks at a constant
interval, here every 5 s, which is far from the 300 ms "short polling" anti-pattern. A _cursor_
makes each request return only what is new, so the common answer (nothing new) is small. The client
is kept lean: merge, deduplicate, and resynchronise fully on focus and after marking as read.

**Mapping to the implementation.**

| Pattern role     | Concrete implementation                                                                                                                                             | Explanation                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Polling endpoint | [`notificationRoutes`](../apps/api/src/http/routes/notifications.ts) `GET /`, [`ListNotifications`](../apps/api/src/application/notification/list-notifications.ts) | Returns `{ items, unreadCount, cursor }`; `limit` 1 to 50, default 20.                                              |
| Cursor           | [`encodeCursor` and `decodeCursor`](../apps/api/src/application/notification/cursor.ts)                                                                             | Opaque; `(sentAt, id)` of the newest item returned; oldest-first page after the cursor, newest first in the answer. |
| Client policy    | [`useNotifications`](../apps/web/src/lib/notifications.ts)                                                                                                          | 5 s interval, paused when hidden, error backoff up to 60 s, full resync on focus and after mark-read.               |
| Cache bound      | `NOTIFICATIONS_PAGE_SIZE` = 20                                                                                                                                      | Equal to the server page size, so the cache never holds more than a full fetch.                                     |

**Illustration:** behaviour. Most requests find nothing new, so the answer is small.

```mermaid
sequenceDiagram
  participant W as :useNotifications (web)
  participant A as GET /api/notifications
  participant L as :ListNotifications
  W->>+A: first request (no cursor)
  A->>+L: execute(playerId)
  L-->>-A: items, unreadCount, cursor c1
  A-->>-W: 200
  loop every 5 s while the tab is visible
    W->>+A: ?since=c1
    A->>+L: execute(playerId, since c1)
    L-->>-A: [] or new items, cursor
    A-->>-W: 200 (merged into the cache)
  end
  Note over W: when the tab gets focus again, or after "mark as read": one request without cursor
```

#### Consequences and alternatives

- **+** Plain HTTP, no extra infrastructure, easy to test and to debug.
- **+** The cursor keeps the idle answer small and a backlog is delivered without gaps.
- **−** Constant traffic and a delay of up to 5 s (plus the relay cycle).
- **−** With several relays a `sentAt` cursor can skip an item until the next focus resync ([D9](decisions/notification.md)).

- **Alternatives considered and not adopted.**
  - _ETag / conditional GET (`If-None-Match`):_ built first, then removed. The cursor already keeps
    an idle poll small; the ETag needed server state and about doubled the client logic for a
    negligible gain at our scale. Applying a pattern for its own sake can add more complexity than
    it removes.
  - _Long polling, SSE, WebSocket:_ the next step if scale or latency demand it; only the transport
    changes, and the Real-Time Gateway (4.1) could host it.
  - _Transaction log tailing:_ the other relay implementation of the Transactional Outbox; no
    polling delay, but it needs CDC tooling.
  - _Message broker (Kafka, RabbitMQ):_ would still need the outbox and adds operations; in-process
    events and the database are enough in one deployable.
  - _Jitter and adaptive polling:_ few clients and no synchronised start, so a fixed interval is
    enough.
  - _Periodic full resync on the client:_ replaced by a resync on focus and the accepted risk of
    [D9](decisions/notification.md).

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

## Deliverables Iteration 2

| Artifact                         | Location                                                                  |
| -------------------------------- | ------------------------------------------------------------------------- |
| This design document             | `docs/design.md` (4.3 change scenario, 5.5 to 5.9 patterns)               |
| Event contract (authoritative)   | `apps/api/src/domain/shared/events/`; subscriber side in `docs/events.md` |
| Notification decisions (D1–D9)   | `docs/decisions/notification.md`                                          |
| Domain model (draw.io XML)       | `docs/DomainModel.drawio`                                                 |
| Component diagram (draw.io XML)  | `docs/ComponentDiagram.drawio`                                            |
| Domain model (UML class diagram) | `docs/DomainModel.pdf`                                                    |
| Component diagram (PDF)          | `docs/ComponentDiagram.pdf`                                               |

### References

- Transactional Outbox, microservices.io: https://microservices.io/patterns/data/transactional-outbox.html
- Anubhav, "System Design Day 14: Polling — The Simplest Communication Pattern in Distributed Systems", Medium, 29/12/2025: https://medium.com/@anubhav020909/system-design-day-14-polling-the-simplest-communication-pattern-in-distributed-systems-ebd78057e9eb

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
