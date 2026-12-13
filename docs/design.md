# Design Document

## 1. Project overview

**Quizduel** is a multiplayer quiz game for practising languages. Players create an account,
choose a language and compete in asynchronous matches by answering questions by category and
difficulty. The current implementation includes username/password accounts, random 1vs1 matches,
Friend Challenges, German and English question catalogs, turn deadlines and match expiry. It also
includes scores, badges, a leaderboard, daily quests and reward claims. The broader product model
below includes future modes and social features; Teams, Tournaments and real-time play are not part
of the current implementation.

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

The EventStorming board follows a player from creating an account to the end of a match. It records
the intended domain flow and includes planned contexts and events as well as implemented ones; it
does not imply that every policy below is already available in the application. It splits the
domain into five bounded contexts:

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
- _When a category is chosen,_ the opponent gets a "question ready" notification. This is a
  planned policy; the current repository does not integrate an external push provider.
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

- **Account / Profile:** a **Player** has a username, credential hash and active **Language**. The
  active language is part of the domain model and is used by matchmaking and question selection.
  The current `Player` aggregate owns identity, credential hash and language selection; application
  use cases coordinate score queries and invitations rather than placing those operations on
  `Player`.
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
- **Catalog:** a **Category** and its **Question**s each have a language. A question has text,
  difficulty and time limit, and exactly four **AnswerOption**s, one of them correct. Matches and
  lobbies also carry a language so matchmaking and question selection stay within it.
- **Gamification:** a **Score** records a player's points. **Reward** is an interface implemented
  by **Badge** and **DailyQuest**. **RewardProgress** tracks a player's progress towards a reward.
- **Social:** a **FriendRequest** has a status and an expiry date; a **SocialShare** records
  results shared on another platform.

**Implemented language flow (Part B).** `Language` is the union `"DE" | "EN"`; it is not a
separate entity or class-based value object. `Player` defaults to `DE` and changes its
`activeLanguage` through `chooseLanguage`. The authenticated `/api/me/language` route delegates to
`ChooseLanguage`, which updates a waiting random-match lobby under the matchmaking lock. Random
matchmaking uses `OpenLobbyFor` with the Player's language; accepted Friend Challenges create the
match in the challenger's active language at acceptance time. `QuestionFitsRound` includes the
match language, and category/question repositories filter by that language. The schema and
`Migration20261213120000_MultilingualSupport` define persistence for those values;
`seed-catalog.ts` supplies the German and English catalog entries. The multilingual migration is
committed in this branch but, according to the current project status, has not been applied to the
database. Evidence includes `test/domain/language-specifications.test.ts`,
`test/infrastructure/persistence/multilingual-repositories.test.ts`,
`test/application/friend-challenge.test.ts`, `test/match-flow.test.ts`,
`test/domain/player.test.ts`, and `test/infrastructure/persistence/mikro-orm-player.repository.test.ts`.

**Why these decisions?**

- **`Match` is the aggregate root of `Round` and `PlayerAnswer`.** Rounds and answers only change
  through the match, so it can enforce whose turn it is and the deadline.
- **`Catalog` as its own package.** Questions and categories are read by the match, but they are
  maintained independently of any match.
- **`Reward` is an interface.** `Badge` and `DailyQuest` share reward behavior while keeping
  their type-specific data and progress rules.
- **`RewardProgress` as a separate class.** It sits between `Player` and `Reward` and tracks
  progress and claiming without changing either class.
- **`MatchInvitation` separate from `FriendRequest`.** Game invitations and friend requests have
  different lifecycles.
- **`Tournament` owns `TournamentGroup` and `EliminationRound`.** The two phases have different
  structures, so each is its own owned object.
- **`PlayMode` and `PlayerConnection`** appear in the proposed target model for the real-time
  scenario in 4.1; they are not implemented in the current API. Online-status tracking and WebSocket
  functionality are also proposed, not implemented.

---

## 3. High-level architecture

> Full diagram: [`docs/ComponentDiagram.pdf`](./ComponentDiagram.pdf) (source:
> [`ComponentDiagram.drawio`](./ComponentDiagram.drawio))

The component diagram describes the target architecture. The implemented runtime is one Hono/Bun
API and a React SPA backed by PostgreSQL/MikroORM. No Redis/Valkey cache, WebSocket gateway or
external identity provider is currently wired. Login uses the Player repository, Bun Argon2id
password hashing and database-backed sessions. The repository also has no external push-notification
provider integration. The remaining systems in the diagram are future architecture, not current
runtime components.

The diagram groups the target architecture into four subsystems:

1. **Client:** the current `React Web App (SPA)` talks to the API over REST/HTTP. WebSocket support
   for real-time matches is planned.
2. **Server / API:** the current backend is one Hono/Bun deployable with domain modules inside it;
   the separate `Real-Time Gateway` in the diagram is planned (see 4.1).
3. **Persistence & Cache:** the current `Main Database` is PostgreSQL through MikroORM. Redis /
   Valkey appears in the target diagram but is not currently used.
4. **External systems (planned):** an `Identity Provider` and a `Notification Provider` appear in
   the target diagram. Login currently uses the local Player and Session model, and no external push
   provider is integrated.

| Module            | Responsibilities                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------- |
| Account / Profile | Username/password login, database sessions, choose language. Aggregate: Player.                         |
| Matchmaking       | Random search and Friend Challenges. Teams/tournaments are planned. Aggregates: Lobby, FriendChallenge. |
| Match / Gameplay  | Asynchronous 1vs1 rounds, questions, turn deadlines, expiry and completion.                             |
| Gamification      | Scores, leaderboard, badges, daily quests and reward claims.                                            |
| Social            | No separate Social context is implemented; result sharing and general friend requests are planned.      |
| Real-Time Gateway | Planned: live match session (WebSocket), presence and reconnection.                                     |

| From              | To                    | Trigger                                  |
| ----------------- | --------------------- | ---------------------------------------- |
| Account / Profile | Matchmaking           | authenticated Player selects a mode      |
| Matchmaking       | Match / Gameplay      | match created                            |
| Match / Gameplay  | Gamification          | match completed → calculate score        |
| Real-Time Gateway | Match / Gameplay      | planned: answer received in a live match |
| Match, Social     | Notification Provider | planned push delivery                    |
| Account / Profile | Player / Session      | username/password login                  |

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

This section distinguishes patterns added or changed by Part B from patterns already present at
its base (`origin/main`, `ffe3868`) and from a pattern used only by the original Daily Quest design.
The code smell refactorings and their before/after evidence are described in section 6.

### 5.1 Keeping rules in one place with the Specification pattern

**Status and category.** Specification is a DDD tactical pattern (not a GoF pattern) already used
by `OverdueMatch` and badge conditions before Part B. Commit `1f736c4` added three typed selection specifications
for matchmaking and catalog queries; it did not introduce the pattern to the project.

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

**Pattern and rationale.** [_Specification_](https://martinfowler.com/apsupp/spec.pdf):
the rule becomes an object of its own with `isSatisfiedBy(candidate)`. It can be used to check one
object and to select objects from a repository. For overdue matches, `OverdueMatch` defines the
domain predicate `isSatisfiedBy(candidate)`. `Match.isOverdue()` delegates to that specification
when checking one Match, and the in-memory repository calls `isSatisfiedBy()` when selecting
matches. The MikroORM repository does not call the predicate; it translates the specification's
state and time criteria (`state`, `now`) into a database query. The repository method takes the
specification instead of a date, so the rule a caller selects by is visible in its signature.
The matchmaking and catalog selection rules are also represented by specifications (see 6.2).
These specifications have separate, typed contracts rather than one general `Specification<T>`
interface.

**Mapping to the implementation.**

| Pattern role                | Concrete implementation                                                                                                                      | Explanation                                                                                                                                                                                                        |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Specification               | [`OverdueMatch`](../apps/api/src/domain/match/overdue-match.ts#L11-L25)                                                                      | A value object holding the moment (`now`) and the required state (`StartedState`).                                                                                                                                 |
| `isSatisfiedBy`             | [`OverdueMatch.isSatisfiedBy`](../apps/api/src/domain/match/overdue-match.ts#L18-L24)                                                        | The domain predicate for an individual match.                                                                                                                                                                      |
| Candidate                   | [`Match`](../apps/api/src/domain/match/match.ts#L25) via its getters `status` and `turnDeadline`                                             |                                                                                                                                                                                                                    |
| Check of one object         | [`Match.isOverdue`](../apps/api/src/domain/match/match.ts#L126-L128)                                                                         | Delegates to the specification; it is used to reject moves ([`requirePlayableRound`](../apps/api/src/domain/match/match.ts#L360)) and to expire ([`expireIfOverdue`](../apps/api/src/domain/match/match.ts#L243)). |
| Selection from a repository | [`MatchRepository.findIdsSatisfying`](../apps/api/src/domain/match/repositories.ts#L11)                                                      | Takes the specification instead of a date.                                                                                                                                                                         |
| Selection in memory         | [`InMemoryMatchRepository.findIdsSatisfying`](../apps/api/test/support/in-memory-repositories.ts#L117-L119)                                  | Evaluates `isSatisfiedBy` directly.                                                                                                                                                                                |
| Translation into a query    | [`MikroOrmMatchRepository.findIdsSatisfying`](../apps/api/src/infrastructure/persistence/repositories/mikro-orm-match.repository.ts#L25-L34) | Translates the specification's state and time criteria into `status = 'STARTED' AND turn_deadline <= now`; `MatchStateType` (5.4) turns the state into its name. A `NULL` deadline never matches `<=`.             |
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

The related lobby and question selection rules were later extracted as domain specifications;
section 6.2 describes that refactoring. Their predicate tests are in
[`language-specifications.test.ts`](../apps/api/test/domain/language-specifications.test.ts), while
[`multilingual-repositories.test.ts`](../apps/api/test/infrastructure/persistence/multilingual-repositories.test.ts)
checks the MikroORM query criteria with a test EntityManager. These tests do not execute the query
against PostgreSQL, so semantic equivalence with the database remains a limitation.

### 5.2 Strategy Pattern for changing calculation of scores

**Status and category.** Strategy is a GoF behavioral pattern that was already present in the
Part B base (`24b75b4`). Part B did not add or refactor it; the existing friend-match flow continues
to select `FRIENDLY` scoring while random matches use `RANKED`.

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
  choose ranked or friendly scoring without any change in Gamification. Friendly matches use
  `FriendlyScoring`; a future match type can select another strategy.
- **−** Because the choice crosses a context boundary as a name, a lookup table is still needed to
  restore the object. It lives next to the strategies, in the domain,
  because which object stands behind a mode is a game rule, not a technical choice.
- **−** For two rules that differ only in the bonus, a flag would be shorter. The pattern pays off
  with the planned rules (speed bonus, tournaments).

_Alternatives:_ a conditional on the game mode in Gamification (shorter now, but Gamification would
decide for every kind of match, and a tournament could not choose).

### 5.3 Badge conditions as objects, nested like a tree — Specification and Composite

**Status and category.** Badge `Specification<T>` and the Composite tree were already present in
the Part B base (`4506f86`). They are DDD Specification and GoF structural Composite instances,
respectively; the Part B commits did not change their implementation.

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
  matches won, correct answers). Besides the yes/no answer, every badge condition reports its
  `progress` from 0 to 1, which the "locked" (progress) list of the web app shows. The generic
  `Specification<T>` interface is used by badge conditions only. `OverdueMatch` and the
  lobby/question selector specifications use separate typed contracts and do not implement it.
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

**Status and category.** State is a GoF behavioral pattern. The implementation was merged into
`main` in `2c9b559`, before this Part B branch; it is existing project design, not a Part B
refactoring.

#### Problem in context

A match goes through four statuses: `UPCOMING to STARTED to COMPLETED or EXPIRED`. What a player may
do, and how the result is decided, depends on the status:

- Only an upcoming match can be started.
- Choosing a category, showing a question and answering are only allowed while the match runs.
- Only a running match can be completed or expire.
- A completed match is won by the higher score. An expired one is won by the player who did _not_ miss the
  deadline, whatever the scores.

Before, `Match` made these decisions with conditionals on its status string, spread over several
methods (_Switch Statements_). Section 6.3 lists where they were, their consequences, and the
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
- **+** A new status such as `FORFEITED` (from 6.3) is a `ForfeitedState` with `isOver` and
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

### 5.5 Value Object for UTC calendar days

**Status and category.** `UtcDay` is the Part B DDD Value Object introduced by `41ef252`.

Daily quest applicability is based on the UTC calendar date of a finished match, not an arbitrary
instant or the server's local date. [`UtcDay`](../apps/api/src/domain/shared/utc-day.ts) has no
identity, is immutable, parses strict `YYYY-MM-DD` dates, derives a day from an instant, and checks
whether an instant falls within that day. `DailyQuest.appliesTo` delegates its date comparison to
the value object. The daily-quest repository converts to and from PostgreSQL `DATE` at the
persistence boundary; the public `validOn` contract remains a string.

[`utc-day.test.ts`](../apps/api/test/domain/shared/utc-day.test.ts) covers strict parsing, offset
instants, the last millisecond of a day, the following midnight, invalid dates and the persistence
conversion value. [`daily-quest.test.ts`](../apps/api/test/domain/gamification/quest/daily-quest.test.ts)
checks that quest applicability uses the UTC date. The extra type centralizes rules, but callers
still need an explicit conversion where the API or database uses strings or `Date` values; the
object does not provide an `equals` method because current comparisons use its canonical date.

### 5.6 Decorator for transaction policy

**Status and category.** `Transactional` is a Part B application-layer implementation of the GoF
structural Decorator, introduced by `c792046`.

Use cases need transactions, while transaction boundaries belong to application composition rather
than being repeated inside every use case. [`Transactional`](../apps/api/src/application/transactional.ts)
wraps an executable use case and delegates its `execute` call inside the existing `Transaction`.
[`createUseCases`](../apps/api/src/application/index.ts) applies it to selected use cases, so the
use-case classes do not need transaction boilerplate in their own `execute` methods. The
[`transactional.test.ts`](../apps/api/test/application/transactional.test.ts) verifies argument and
result forwarding and error propagation; the use-case tests verify their domain outcomes.

`ExpireOverdueMatches` remains outside the general wrapper. It discovers overdue matches, then
opens one transaction per match so a failure for one match does not prevent later matches from
being processed; it aggregates errors after the loop. The trade-off is that transaction boundaries
are less visible inside decorated use cases and depend on composition wiring. Keeping explicit
`transaction.run` calls in each use case is a possible alternative with more local visibility but
repeated policy code; repository history does not establish that the team evaluated it.

### 5.7 Template Method in the original Daily Quest design (historical)

Template Method is a GoF behavioral pattern. At commit `ffe3868`, abstract
[`DailyQuest`](https://github.com/thielpa/DOO-2627/blob/ffe3868/apps/api/src/domain/gamification/quest/daily-quest.ts)
defined the shared progress workflow. `isCompletedBy` and `progressOf` called its abstract
`measure(counts)` step. [`PlayMatchesQuest.measure`](https://github.com/thielpa/DOO-2627/blob/ffe3868/apps/api/src/domain/gamification/quest/play-matches-quest.ts),
[`WinMatchesQuest.measure`](https://github.com/thielpa/DOO-2627/blob/ffe3868/apps/api/src/domain/gamification/quest/win-matches-quest.ts),
and [`CorrectAnswersQuest.measure`](https://github.com/thielpa/DOO-2627/blob/ffe3868/apps/api/src/domain/gamification/quest/correct-answers-quest.ts)
selected `matchesPlayed`, `matchesWon`, and `correctAnswers`, respectively. This was Template
Method: the base class controlled the operation while subclasses supplied the variable measurement
step.

This fit the original design because the three quests shared date applicability, completion and
progress clamping, but measured different counters. It kept the common lifecycle in one base class
and each metric next to its quest type. Tests at `ffe3868` in
[`daily-quest.test.ts` at `ffe3868`](https://github.com/thielpa/DOO-2627/blob/ffe3868/apps/api/test/domain/gamification/quest/daily-quest.test.ts)
verified the separate measurements and UTC applicability.

Commit `6d72ef2` removed those three subclasses and the abstract hook, replacing them with
`DAILY_QUEST_DEFINITIONS` and a private counter-based measurement in the concrete `DailyQuest`.
Template Method is therefore a historical pattern, not a pattern in the current Daily Quest
implementation. The current domain test still verifies each counter independently. A subclass
could support quest-specific algorithms if their behavior diverged, but the current three quests
are data-driven counters; the repository does not show that this alternative was debated.

### 5.8 Observer-style domain event subscription (pre-existing)

This is a behavioral, Observer-style publish/subscribe pattern. The application exposes
[`EventDispatcher`](../apps/api/src/application/event-dispatcher.ts), and
[`InProcessEventDispatcher`](../apps/api/src/infrastructure/events/in-process-event-dispatcher.ts)
stores handlers by event type through `subscribe` and invokes them from `dispatch`. Domain events
are recorded by aggregates and dispatched by application use cases, as described in
[`architecture.md`](architecture.md). This is an existing publish/subscribe, Observer-style
mechanism from the earlier event work (`08aeefe`), not a Part B addition. It keeps publishers
independent of subscribers; the in-process implementation is synchronous in the sense that it
awaits handlers and does not provide a durable queue or retry by itself.

### 5.9 Template Method in badge count conditions (current)

**Status and category.** `CountCondition` is a current GoF behavioral Template Method instance.

`isSatisfiedBy(counts)` fixes the algorithm for checking a threshold, and `progress(counts)` fixes
how progress is calculated and capped at 1. Both call the abstract `countOf(counts)` hook. The
concrete [`WinMatches`](../apps/api/src/domain/gamification/badge/conditions.ts),
[`CorrectAnswers`](../apps/api/src/domain/gamification/badge/conditions.ts), and
[`PlayMatches`](../apps/api/src/domain/gamification/badge/conditions.ts) classes supply the
metric; each also supplies its description. [`conditions.test.ts`](../apps/api/test/domain/gamification/badge/conditions.test.ts)
checks the different metrics, thresholds, and progress calculations. This is distinct from the
historical Daily Quest Template Method in 5.7, which was removed when quests became data-driven.

### 5.10 Aggregate: consistency boundaries

**Status and category.** Aggregates are DDD tactical patterns, not GoF patterns. They are part of
the existing domain model and were not introduced as a new Part B abstraction.

[`Match`](../apps/api/src/domain/match/match.ts) is the clearest consistency boundary: it owns its
rounds and player answers and controls operations such as choosing a category, answering, advancing
turns, completing, and expiring. Those operations enforce rules about the current player, round,
state, and deadlines. [`Player`](../apps/api/src/domain/account/player.ts) protects account
identity, credential data, and active-language changes; [`FriendChallenge`](../apps/api/src/domain/matchmaking/friend-challenge.ts)
controls its pending-to-accepted/declined lifecycle. The Part B response-validation refactoring
made the invited-player and pending-state checks explicit aggregate invariants. Application use
cases coordinate work that spans aggregates and repositories; they do not make those objects one
aggregate. This keeps local invariants encapsulated, while cross-aggregate operations still need
application coordination and transaction boundaries.

### 5.11 Repository: domain-oriented persistence access

**Status and category.** Repository is a DDD tactical pattern. The project keeps repository
interfaces in the domain layer and their implementations in infrastructure.

Application code needs to retrieve and persist domain objects without depending on MikroORM query
syntax or table layout. For example, [`MatchRepository`](../apps/api/src/domain/match/repositories.ts)
exposes operations in match terms, including lookup, locking, player matches, and selection by
`OverdueMatch`; [`DailyQuestRepository`](../apps/api/src/domain/gamification/repositories.ts)
exposes lookup by player and UTC date. The [`MikroORM adapters`](../apps/api/src/infrastructure/persistence/repositories/)
map between domain objects and persistence records. Test-only in-memory implementations in
[`in-memory-repositories.ts`](../apps/api/test/support/in-memory-repositories.ts) let use cases run
without a database; they are not production repositories.

This boundary keeps ORM types and SQL details out of application/domain rules and gives callers a
collection-like, intention-revealing API. It also has costs: every adapter must preserve the same
meaning, query translation can hide performance, and an in-memory or mocked-EntityManager test does
not prove PostgreSQL behavior. Specifications make selection criteria explicit, but the MikroORM
adapter still translates them into database queries (see 6.2).

### 5.12 Domain Event: facts shared across contexts

**Status and category.** Domain Event is a DDD tactical pattern already used by Match and
Gamification; Part B did not add a separate event framework.

[`DomainEvent`](../apps/api/src/domain/shared/events/domain-event.ts) gives events an identity,
type, version, and occurrence time. [`Match`](../apps/api/src/domain/match/match.ts) records facts
such as `MatchCompleted` and `MatchExpired`; [`RewardProgress`](../apps/api/src/domain/gamification/reward-progress.ts)
records `RewardCompleted` and `RewardClaimed`. The application use case pulls those facts and sends
them through [`EventDispatcher`](../apps/api/src/application/event-dispatcher.ts), whose
implementation is [`InProcessEventDispatcher`](../apps/api/src/infrastructure/events/in-process-event-dispatcher.ts).
`main.ts` wires handlers such as Gamification's match-completion handlers. Event contracts live in
a shared domain-events package so consumers depend on the fact and its payload rather than on the
publishing aggregate.

The event is the domain fact; the dispatcher is a separate Observer-style publish/subscribe
mechanism described in 5.8. In this implementation handlers are awaited in-process as part of the
calling transaction. There is no durable outbox, retry queue, or guarantee of delivery after a
process failure, so this mechanism is appropriate for the current internal handlers but does not
provide reliable external delivery by itself.

## 6. Existing code smells and possible refactorings

### 6.1 Primitive Obsession — UTC calendar dates in Daily Quests

**Original implementation.** At the Part B base (`ffe3868`), `DailyQuest.validOn` was a primitive
`string` in `YYYY-MM-DD` form. `DailyQuest` had a private `isUtcDate` validator and used
`match.finishedAt.toISOString().slice(0, 10)` inside `appliesTo`. This represented a calendar day
with the same primitive type used for arbitrary text and repeated date-specific operations at the
domain boundary. The original implementation is visible in
[`DailyQuest` at `ffe3868`](https://github.com/thielpa/DOO-2627/blob/ffe3868/apps/api/src/domain/gamification/quest/daily-quest.ts#L32-L38).

**Why it mattered here.** A match finish is an instant, while a daily quest is valid for a UTC
calendar date. Confusing the two could put a match in the wrong quest day near midnight or make
validation differ between quest logic and persistence conversion.

**Refactoring steps.** Commit `41ef252` introduced `UtcDay` in the shared domain. It moved strict
date parsing, conversion from an instant, day containment, and canonical formatting to that type.
`DailyQuest` now stores the validated day object internally and delegates applicability to
`UtcDay.contains`. The MikroORM repository uses `UtcDay.toDate()` for PostgreSQL `DATE` writes and
`UtcDay.fromInstant()` when reconstructing the aggregate. The database mapping and public
`validOn: string` contract stayed unchanged.

**Verification.** [`utc-day.test.ts`](../apps/api/test/domain/shared/utc-day.test.ts) tests strict
date parsing, UTC/offset conversion, 23:59:59.999Z and the following midnight, invalid dates and
the returned midnight `Date`. [`daily-quest.test.ts`](../apps/api/test/domain/gamification/quest/daily-quest.test.ts)
tests date applicability and invalid finished-match timestamps. The repository adapter tests
check conversion without connecting to PostgreSQL.

**Trade-offs and limits.** The extra type makes the date concept and operations explicit, but the
API and persistence still require boundary conversions. `UtcDay` currently has no equality method;
its consumers use canonical string/date representations. Keeping a validated string plus helper
functions would be a possible smaller alternative, but history does not show that the team
considered it.

### 6.2 Duplicated Code — selection rules in repository adapters

**Location and evidence.** Before the refactoring, each selection rule was expressed separately
in the in-memory and MikroORM adapters. For example, `findOpenFor` checked searching status,
mode and player membership in both adapters; `findSearchingBy` repeated the status and membership
checks; and `pickRandom` repeated category, difficulty and excluded-question filtering. The
[in-memory question filter](https://github.com/thielpa/DOO-2627/blob/6d72ef24c42c58a0d4019972513a0dc5fd0fb515/apps/api/test/support/in-memory-repositories.ts#L54-L65);
the original lobby filters are in
[`InMemoryLobbyRepository.findOpenFor` and `findSearchingBy`](https://github.com/thielpa/DOO-2627/blob/6d72ef24c42c58a0d4019972513a0dc5fd0fb515/apps/api/test/support/in-memory-repositories.ts#L82-L95).
The MikroORM lobby and question adapters in the same commit are shown in
[MikroORM lobby](https://github.com/thielpa/DOO-2627/blob/6d72ef24c42c58a0d4019972513a0dc5fd0fb515/apps/api/src/infrastructure/persistence/repositories/mikro-orm-lobby.repository.ts#L17-L35)
and
[question adapters](https://github.com/thielpa/DOO-2627/blob/6d72ef24c42c58a0d4019972513a0dc5fd0fb515/apps/api/src/infrastructure/persistence/repositories/mikro-orm-question.repository.ts#L7-L22)
show those parallel conditions. Adding language-aware selection made it necessary to keep the
same business criteria aligned in both implementations. This was **Duplicated Code**: a change
to a selection rule could update one adapter and leave the other with different behavior.
The before-state is the commit immediately before `1f736c4`: the repository signatures accepted
primitive criteria (`mode`, `playerId`, `categoryId`, `difficulty`, and excluded IDs), and each
adapter encoded the filter independently.

**Specification refactoring.** The rules now have domain names and predicates:

| Rule                                                                                               | Specification                                                                  | Repository use                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lobby "open for a player": searching, same mode and language, player not already in it             | [`OpenLobbyFor`](../apps/api/src/domain/matchmaking/open-lobby-for.ts)         | [`MikroOrmLobbyRepository.findOpenFor`](../apps/api/src/infrastructure/persistence/repositories/mikro-orm-lobby.repository.ts), [`InMemoryLobbyRepository.findOpenFor`](../apps/api/test/support/in-memory-repositories.ts)         |
| Lobby "the player is searching": searching and contains the player                                 | [`SearchingLobbyOf`](../apps/api/src/domain/matchmaking/searching-lobby-of.ts) | [`MikroOrmLobbyRepository.findSearchingBy`](../apps/api/src/infrastructure/persistence/repositories/mikro-orm-lobby.repository.ts), [`InMemoryLobbyRepository.findSearchingBy`](../apps/api/test/support/in-memory-repositories.ts) |
| Question "fits the round": category, difficulty and language match, and question has not been used | [`QuestionFitsRound`](../apps/api/src/domain/catalog/question-fits-round.ts)   | [`MikroOrmQuestionRepository.pickRandom`](../apps/api/src/infrastructure/persistence/repositories/mikro-orm-question.repository.ts), [`InMemoryQuestionRepository.pickRandom`](../apps/api/test/support/in-memory-repositories.ts)  |

Each specification defines its own predicate through `isSatisfiedBy()`. In-memory repositories
evaluate those predicates by calling `isSatisfiedBy()`. MikroORM adapters do not call the
predicate; they translate the specifications' typed criteria into database queries. The contracts
remain separate and typed; no common `Specification<T>` abstraction was added.

**Design consequences.**

- The domain names each selection rule, and callers see the rule in the repository method
  signature.
- Before extraction, the same criteria had to be changed in both adapters; leaving one unchanged
  could make in-memory and persisted behavior disagree.
- The database query must remain semantically equivalent to the domain predicate. The predicate
  and query translation therefore still need separate verification.

**Refactoring.** `OpenLobbyFor`, `SearchingLobbyOf`, and `QuestionFitsRound` make the selection
rules explicit at repository call sites. In-memory adapters use `isSatisfiedBy`; MikroORM adapters
translate the criteria into queries. The latter translation remains a persistence responsibility,
but the domain rule and its inputs are no longer implicit in two repository implementations.

**Implementation status: implemented in `1f736c4`.**

**Verification.** `language-specifications.test.ts` exercises the three domain predicates, including
language, mode, membership, category, difficulty and already-used questions.
`multilingual-repositories.test.ts` checks that the MikroORM adapters translate the same criteria
into query filters; `match-flow.test.ts` verifies different-language players are not paired and
that matches receive questions in their selected language. The repository test uses a mock Entity
Manager, not PostgreSQL. That leaves database-level semantic equivalence as a separate validation
concern.

### 6.3 Switch Statements — status checks in `Match` (pre-existing refactoring)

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

**Refactoring used before Part B.** The smell page recommends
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

**Status:** completed before this Part B branch in `2c9b559`; not introduced by commits
`41ef252`–`c792046`. The result is the State pattern instance in section 5.4.

### 6.4 Duplicated Code — Friend Challenge response validation

**Location and evidence.** The commit immediately before the refactoring was
[`41ef2521a1fc323f806a42c8eb7d401d15193243`](https://github.com/thielpa/DOO-2627/commit/41ef2521a1fc323f806a42c8eb7d401d15193243),
the parent of `72c29bc`. In that version, both response use cases repeated the same two checks
after loading the challenge: its status had to be `PENDING`, and the acting player had to match
`challenge.challengedPlayerId`. The original checks are pinned to their exact lines in
[accept](https://github.com/thielpa/DOO-2627/blob/41ef2521a1fc323f806a42c8eb7d401d15193243/apps/api/src/application/accept-friend-challenge.ts#L30-L34)
and
[decline](https://github.com/thielpa/DOO-2627/blob/41ef2521a1fc323f806a42c8eb7d401d15193243/apps/api/src/application/decline-friend-challenge.ts#L17-L21).
This was **Duplicated Code**: the same response eligibility rules were implemented separately in
two use cases, so a change to one could leave the other with different behavior. The aggregate's
original `respond` checked pending state and timestamp validity, but its signature did not receive
the responder ID. It therefore could not enforce invited-player authorization itself.

The response invariant now belongs to the aggregate:

- [`FriendChallenge.accept(playerId, at)` and `decline(playerId, at)`](../apps/api/src/domain/matchmaking/friend-challenge.ts)
  delegate to `respond`, which checks that the challenge is pending, the caller is the invited
  Player, and the timestamp is valid and does not precede creation.
- [`AcceptFriendChallenge.execute`](../apps/api/src/application/accept-friend-challenge.ts)
  and [`DeclineFriendChallenge.execute`](../apps/api/src/application/decline-friend-challenge.ts)
  load the challenge, handle not-found cases, call the aggregate, and persist the result. They
  keep repository locking and transaction coordination in the application layer.
- `FriendChallenge.create` rejects self-challenges, and `InviteFriend.execute` also checks the
  same player IDs before calling it. That self-challenge check is still duplicated; commit
  `72c29bc` did not remove it.

The confirmed smell is [_Duplicate Code_](https://refactoring.guru/smells/duplicate-code) in the
response validation. Moving the invariant to the aggregate also follows the domain boundary: the
challenge itself now decides whether a transition is legal. Calling the old use-case checks
[_Feature Envy_](https://refactoring.guru/smells/feature-envy) is debatable. The use cases read
challenge state, but they also legitimately coordinate repositories, transactions and match
creation; the stronger, directly evidenced issue is duplicated validation and an invariant that
the aggregate could not enforce without the responder ID. The two repeated checks also meant a
rule change could require multiple edits, a possible
[_Shotgun Surgery_](https://refactoring.guru/smells/shotgun-surgery) risk rather than a separately
measured smell.

**Design consequences.**

- The aggregate now protects its response invariant for every caller.
- Response validation and its error precedence are centralized and covered by domain tests.
- The use cases still coordinate loading, locking, match creation on acceptance, and
  persistence.

**Refactoring steps.** In `72c29bc`, `accept` and `decline` gained the acting `playerId`. Both call
the private `respond` method, which checks in order that the challenge is pending, the caller is
the invited Player, and the response time is valid and does not precede creation. The order
preserves the prior conflict/authorization error precedence. The use cases still load the
challenge, return NOT_FOUND when absent, use the transaction-scoped row lock, persist the change,
and only acceptance creates the existing friendly `SOLO_FRIEND` match. Decline creates no match.

**Verification.** `domain/friend-challenge.test.ts` covers allowed transitions, unauthorized
responders, already-resolved state, repeated attempts, invalid timestamps and validation order.
`application/friend-challenge.test.ts` covers missing challenges, successful acceptance and
decline, match creation on acceptance, and the absence of match creation on decline.

**Implementation status: implemented.**

### 6.5 Parallel Inheritance Hierarchies — Daily Quest and badge metrics

**Original implementation.** At the Part B base (`ffe3868`), each daily-quest measure had a
[`DailyQuest` subclass](https://github.com/thielpa/DOO-2627/tree/ffe3868/apps/api/src/domain/gamification/quest)
and the badge system had a corresponding count-condition subclass. For example,
[`PlayMatchesQuest`](https://github.com/thielpa/DOO-2627/blob/ffe3868/apps/api/src/domain/gamification/quest/play-matches-quest.ts#L4-L17)
measured matches played while the badge
[`PlayMatches`](https://github.com/thielpa/DOO-2627/blob/ffe3868/apps/api/src/domain/gamification/badge/conditions.ts#L68-L82)
condition read that same count; the same pairing existed for wins and correct answers in the quest
subclasses and badge condition classes. This was a project-specific Parallel Inheritance
Hierarchies smell: the same metric choices appeared in two class families, so understanding or
extending the available measures meant navigating both structures.

**Refactoring steps.** Commit `6d72ef2` removed the three Daily Quest subclasses and introduced the
central [`DAILY_QUEST_DEFINITIONS`](../apps/api/src/domain/gamification/quest/daily-quest.ts)
list. It did not make `DailyQuest` contain or delegate to badge `Condition` objects. Badge
conditions remain their own composable model; the change removed the parallel quest hierarchy by
representing its three current metrics as data.

**Result and limits.** The daily quest name, target, points, and counter now come from one
definition list, while badge condition composition remains independent. A future quest with a
new counter still requires `RewardCounts` support. This refactoring reduced parallel class
structures without merging two distinct reward concepts.

**Implementation status: addressed in `6d72ef2`.**

### 6.6 Shotgun Surgery — Daily Quest definitions

**Original implementation.** At the Part B base (`ffe3868`), quest-specific fields and measurement
were split among [`PlayMatchesQuest`](https://github.com/thielpa/DOO-2627/blob/ffe3868/apps/api/src/domain/gamification/quest/play-matches-quest.ts),
[`WinMatchesQuest`](https://github.com/thielpa/DOO-2627/blob/ffe3868/apps/api/src/domain/gamification/quest/win-matches-quest.ts),
and [`CorrectAnswersQuest`](https://github.com/thielpa/DOO-2627/blob/ffe3868/apps/api/src/domain/gamification/quest/correct-answers-quest.ts).
Adding a quest also required registering its constructor in a module-level `questFactories`
list and adding a type-to-constructor entry in `createByType`. In the old
[`ensure-daily-quests.ts`](https://github.com/thielpa/DOO-2627/blob/ffe3868/apps/api/src/application/gamification/daily-quest/ensure-daily-quests.ts#L10-L14),
`questFactories` was outside `execute()`. In the old
[`mikro-orm-daily-quest.repository.ts`](https://github.com/thielpa/DOO-2627/blob/ffe3868/apps/api/src/infrastructure/persistence/repositories/gamification/mikro-orm-daily-quest.repository.ts#L54-L61),
`toDomain` was a module-level function, not a repository method; the `createByType` mapping was
local to that function. `DailyQuestKind` was declared with the persistence schema.

For each new quest type, the name, target, points and metric could be distributed over the
subclass, ensure factory, persistence reconstruction and kind declaration. That is the project-
specific [_Shotgun Surgery_](https://refactoring.guru/smells/shotgun-surgery) concern: a change to
one concept required synchronized edits across several classes/files. The old independent metric
tests are in [`daily-quest.test.ts` at `ffe3868`](https://github.com/thielpa/DOO-2627/blob/ffe3868/apps/api/test/domain/gamification/quest/daily-quest.test.ts).

**Refactoring steps.** Commit `6d72ef2` removed the three subclass files and their exports. It
introduced `DAILY_QUEST_DEFINITIONS` in `domain/gamification/quest/daily-quest.ts`, holding
`questType`, `name`, `target`, `rewardPoints`, and the `RewardCounts` counter. `DailyQuest.create`
selects the definition, and the aggregate uses its private `measure` method to access the chosen
counter. `EnsureDailyQuests` derives its creation order and instances from the same definitions.
The MikroORM adapter now reconstructs via `DailyQuest.create`; `daily-quest.schema.ts` takes
`DailyQuestKind` from the domain rather than declaring a parallel type. Reward progress and claim
lifecycle were retained.

**Verification.** `daily-quest.test.ts` isolates the matches-played, matches-won and correct-answer
counters, including below-target and target-reaching cases. `reward-progress.test.ts` and
`claim-reward.test.ts` cover the progress/claim lifecycle. `mikro-orm-daily-quest.repository.test.ts`
checks that persistence round-trips the quest type and uses the centralized definitions; it does
not use PostgreSQL.

**Consequences and limits.** For another quest measured by an existing count, the definition list
is the single place for its display and target data. A genuinely new metric still requires a
`RewardCounts` change and its production/test coverage. The centralized table is data-driven design,
not a GoF Factory pattern. Separate subclasses remain a possible option if quest types acquire
distinct algorithms, but there is no repository evidence that this alternative was considered.

**Implementation status: implemented in `6d72ef2`.**

### 6.7 Duplicated Code — transaction handling in application use cases

**Original implementation.** Before `c792046`, use cases injected `Transaction` and repeated
`transaction.run(async () => ...)` around their `execute` work. Examples at the parent commit
[`1f736c4`](https://github.com/thielpa/DOO-2627/commit/1f736c4cd459a224ed6ff1b448462e9d086b968d)
include [`ChooseCategory`](https://github.com/thielpa/DOO-2627/blob/1f736c4cd459a224ed6ff1b448462e9d086b968d/apps/api/src/application/choose-category.ts#L18-L47),
[`InviteFriend`](https://github.com/thielpa/DOO-2627/blob/1f736c4cd459a224ed6ff1b448462e9d086b968d/apps/api/src/application/invite-friend.ts#L18-L42),
and [`ClaimReward`](https://github.com/thielpa/DOO-2627/blob/1f736c4cd459a224ed6ff1b448462e9d086b968d/apps/api/src/application/gamification/daily-quest/claim-reward.ts#L30-L57); other examples include
`AnswerQuestion`, `AcceptFriendChallenge`, and `SearchRandomOpponent`. This repeated wrapper code
was a transaction-policy duplication: it made each use case carry the same boundary boilerplate in
addition to its application responsibility.

**Refactoring steps and roles.** Commit `c792046` introduced `Transactional` and the structural
`Executable<Args, Result>` shape in `application/transactional.ts`. Its `execute(...args)` delegates
to the wrapped use case inside the injected `Transaction.run`, returning the result and propagating
errors. `application/index.ts` wraps transaction-scoped use cases when composing them. Nine properties
in the returned use-case object are direct transactional wrappers. `EnsureDailyQuests` is also
wrapped internally because both the GET use case and reward source use its transactional lazy
creation operation; it is not an additional top-level returned use case. The work inside each use
case remains unchanged in responsibility; the wrapper centralizes the boundary.

`ExpireOverdueMatches` is deliberately not wrapped as one whole operation. It first obtains the
overdue IDs, then uses `transaction.run` separately for each ID, re-locks and rechecks that match,
saves and dispatches its events, and continues after an individual failure before reporting an
`AggregateError`. A single outer transaction would change this per-match failure behavior.

**Verification.** `test/application/transactional.test.ts` checks that the wrapper runs one execution
inside a transaction, forwards arguments and the result, and propagates a use-case failure.
Use-case tests exercise their application behavior; the decorator unit test does not itself verify
the MikroORM transaction manager.

**Consequences and alternatives.** Composition makes transaction policy reusable and keeps the
ordinary use-case body focused. The boundary is less visible when reading that body and correctness
depends on the composition root wrapping the right use cases. Explicit transaction calls in each
use case are a possible alternative with more local visibility and more repeated code; history
does not establish that the team considered or rejected that alternative.

**Implementation status: implemented in `c792046`.**

### 6.8 Temporary Field — state-specific data in `Match` (deferred)

[`Match`](../apps/api/src/domain/match/match.ts#L31-L33) still stores `_startedAt`,
`_turnDeadline` and `_expiredBy` on the aggregate, although they apply at different lifecycle
stages. These are candidates for the [_Temporary Field_](https://refactoring.guru/smells/temporary-field)
smell. The [`Match` EntitySchema](../apps/api/src/infrastructure/persistence/schemas/match.schema.ts#L47-L50)
persists them as nullable columns, and [`MatchStateType`](../apps/api/src/infrastructure/persistence/schemas/match-state.type.ts#L12-L37)
reconstructs a state object from the status value; it does not reconstruct state-specific timestamps
or player identity. [`MikroOrmMatchRepository.findIdsSatisfying`](../apps/api/src/infrastructure/persistence/repositories/mikro-orm-match.repository.ts#L25-L34)
queries `_turnDeadline` to select overdue matches, while [`ExpiredState.winner`](../apps/api/src/domain/match/match-state.ts#L113-L116)
reads `match.expiredBy`.

Moving fields into `StartedState`/`ExpiredState` would therefore require changes beyond the
aggregate: the persistence representation and rehydration path must restore the correct state data,
and expiry must still efficiently query the deadline column/index. The relevant behavior is
covered by `test/domain/match.test.ts`, `test/domain/overdue-match.test.ts`,
`test/infrastructure/persistence/match-state.type.test.ts`, and expiry cases in
`test/match-flow.test.ts`. No Part B change moved these fields; the refactoring remains deferred
until a state persistence design can preserve those query and reconstruction requirements.

**Implementation status: deferred, not completed by Part B.**

## Deliverables Iteration 1

| Artifact                         | Location                       |
| -------------------------------- | ------------------------------ |
| This design document             | `docs/design.md`               |
| Domain model (UML class diagram) | `docs/DomainModel.pdf`         |
| Domain model (draw.io XML)       | `docs/DomainModel.drawio`      |
| Component diagram (draw.io XML)  | `docs/ComponentDiagram.drawio` |
| Component diagram (PDF)          | `docs/ComponentDiagram.pdf`    |

Part B's implemented refactorings and multilingual behavior are described in the sections above.
The Match Temporary Field refactoring in section 6.8 remains deferred. The multilingual migration
file is committed in this branch but has not been applied to the database. Real-time play and
typed-answer/word-order question types are not implemented in this branch; section 4 describes
future scenarios and does not imply that they are implemented or that all sprint goals are
complete.

## Deliverables Iteration 0

| Artifact                         | Location                                                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| This design document             | [`docs/design.md`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/design.md)                             |
| Domain model (UML class diagram) | [`docs/DomainModel.pdf`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/DomainModel.pdf)                 |
| Domain model (draw.io XML)       | [`docs/DomainModel.drawio`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/DomainModel.drawio)           |
| Component diagram (draw.io XML)  | [`docs/ComponentDiagram.drawio`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/ComponentDiagram.drawio) |
| Component diagram (PDF)          | [`docs/ComponentDiagram.pdf`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/ComponentDiagram.pdf)       |
| Event Storming source            | [`docs/Eventstorming.pdf`](https://github.com/thielpa/DOO-2627/blob/iteration-0/docs/Eventstorming.pdf)             |
