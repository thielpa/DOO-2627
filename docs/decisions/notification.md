# Notification context — implementation decisions (iteration 2)

These records belong to change scenario 4.3 of [`design.md`](../design.md). Each one lists the
options that were considered and the choice. **Outbox** refers to
[Transactional Outbox (microservices.io)](https://microservices.io/patterns/data/transactional-outbox.html)
and **Polling** to Anubhav,
[_System Design Day 14: Polling_](https://medium.com/@anubhav020909/system-design-day-14-polling-the-simplest-communication-pattern-in-distributed-systems-ebd78057e9eb)
(Medium, 29/12/2025). Section numbers (5.x) refer to `design.md`.

## D1. Event contract between Match and Notification

| Option                                                                 | Assessment                                                     |
| ---------------------------------------------------------------------- | -------------------------------------------------------------- |
| A. Notification calls Match code or queries its tables                 | Direct coupling to another context, no isolation               |
| B. Own event contract defined by Notification                          | Two contracts for the same facts; the publisher owns the facts |
| C. **Use the contract of the Match context in `domain/shared/events`** | One contract, versioned, already published by its owner        |

**Choice: C.** Notification subscribes to `TurnPassed`, `MatchCompleted` and `MatchExpired` with
`InProcessEventDispatcher.subscribe` in `main.ts`. It imports only `domain/shared/events`.
The contract is described in [events.md](events.md); the types are the authority.

**Rationale.** An early draft of the contract was replaced by the one the Match context published,
which has the same purpose and more detail (for example `TurnPassed.deadline`). The cost of the
change was one module of handlers, which shows that the isolation of D6 works.

## D2. Handlers run in the match transaction, deliveries go through the outbox

| Option                                                                                  | Assessment                                                             |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| A. Handler sends the message itself                                                     | The transaction can still roll back; a failing provider fails the move |
| B. In-app notification visible when saved; only e-mail uses the relay                   | Two code paths; the in-app channel would not exercise the pattern      |
| C. **Handler saves Notification + `PENDING` Deliveries; the relay sends every channel** | One path for all channels; a new channel needs only a new sender       |

**Choice: C.** The handlers run inside the transaction of the use case that dispatched the event
(the dispatcher is called after `save`), so the match change and its notifications are
saved together or not at all. `InAppSender` only succeeds and marks the delivery `SENT`. Read is a
separate state (`readAt`): a notification can be sent and unread.

**Rationale.** The table of `Delivery` rows with status `PENDING` is the Message outbox, the job is
the Message relay (Outbox). A handler that only writes rows is fast and cannot fail because of an
external system. This matters because a failing handler fails the whole move.

## D3. What the Notification stores

| Option                                                              | Assessment                                |
| ------------------------------------------------------------------- | ----------------------------------------- |
| A. Only the type and an id; read the rest from Match when shown     | Cross-context queries; breaks isolation   |
| B. Final text stored in the database                                | Fixes language and wording in the backend |
| C. **Type, `eventId`, `recipientId`, `matchId` and a small `data`** | Self-contained, no cross-context query    |

**Choice: C.** The `data` of each type is a small flat object, from the point of view of the
recipient: `TURN_PASSED` has `roundNumber`, `fromPlayerId` and `deadline`; `MATCH_COMPLETED` has
`outcome` (`WON`, `LOST`, `DRAW`) and `winnerId`; `MATCH_EXPIRED` has `outcome` (`WON`, `LOST`,
`NO_WINNER`), `winnerId` and `missedByPlayerId`. The text is built in the client from `type` and
`data`.

**Rationale.** The context must be readable without asking Match. An expired match where nobody
answered has no winner (rule of the Match context), so it is `NO_WINNER`, not a draw. Text stays in
the client, where language and wording change often.

## D4. Message relay and retries

| Option                                                            | Assessment (Outbox)                                                      |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------ |
| A. Transaction log tailing                                        | No delay, but needs database-specific tooling (CDC) and infrastructure   |
| B. **Polling publisher, fixed-interval retries, at most N tries** | Plain SQL on the current database; the cost is a small delay and queries |
| C. Polling publisher with exponential backoff per delivery        | Fewer wasted attempts, but needs a `nextAttemptAt` column and more rules |

**Choice: B.** An interval job started in `main.ts` (`NOTIFICATION_RELAY_INTERVAL_MS`, default
1000) selects `PENDING` deliveries in batches with `FOR UPDATE SKIP LOCKED` inside a transaction,
tries each once through the sender of its channel and records the result. A failure counts an
attempt; after `NOTIFICATION_MAX_ATTEMPTS` (default 5) the delivery is `FAILED` (terminal). A cycle
never overlaps with the previous one.

**Rationale.** The load is low (a few notifications per match). `SKIP LOCKED` lets two API
instances run the relay without taking the same row. If the volume grows, the relay can be replaced
by log tailing without changing handlers or senders. Backoff is a step for a real external channel.

## D5. Idempotency

| Option                                                              | Assessment                                                               |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| A. Check in the handler (`exists`), unique constraint as backstop   | Race: the losing insert fails and, in the match transaction, aborts it   |
| B. Savepoint per handler in the dispatcher                          | The dispatcher of the Match context does not do this; it would change it |
| C. **`INSERT ... ON CONFLICT (event_id, recipient_id) DO NOTHING`** | Atomic, no error, no change to the dispatcher                            |

**Choice: C.** `NotificationRepository.addIfAbsent` inserts the notification and, only when the row
was inserted, its deliveries. A duplicate returns `false` and is ignored. The `Delivery.id` is the
idempotency key passed to senders.

**Rationale.** The relay and the dispatcher are at-least-once, so consumers must be idempotent
(Outbox). A duplicate must never roll back the match change: a savepoint in the dispatcher was
considered and dropped, because the in-process dispatcher does not provide it and the database can
solve the case alone. Ordering between notifications is not guaranteed, which is acceptable since
each is independent and the list is ordered by when it became visible (D7).

## D6. Isolation enforced by tool

| Option                                      | Assessment                                   |
| ------------------------------------------- | -------------------------------------------- |
| A. Convention in the documentation          | Easy to break in a review that is in a hurry |
| B. **Biome `noRestrictedImports` override** | Fails the CI when the rule is broken         |

**Choice: B.** An override in the root `biome.json` for the notification files forbids imports of
`domain/match`, `domain/matchmaking` and the barrels that re-export them. Allowed: `domain/shared`
(events, errors) and the notification code itself.

**Rationale.** D1 is only worth something if it is enforced: low coupling is checked by
`bunx biome ci .`, not by memory.

## D7. Polling API: cursor, no ETag

| Option                         | Assessment (Polling)                                               |
| ------------------------------ | ------------------------------------------------------------------ |
| A. Always return the full list | Simple, but repeats data and the cost grows with the history       |
| B. **Cursor (`since`)**        | Returns only new items; an idle poll is a small body with no items |
| C. Cursor and ETag / `304`     | Saves a few bytes more, but needs server state and client logic    |

**Choice: B.** `GET /api/notifications?since=<cursor>&limit=<1..50, default 20>` returns
`{ items, unreadCount, cursor }`. The cursor is opaque: the position `(sentAt, id)` of the newest
item returned, and it stays the same if nothing is new. Items are ordered by the `sentAt` of the
`IN_APP` delivery, then by `id`. With `since`, the server returns the **oldest** `limit` items after
the cursor (shown newest first) and the cursor moves to the newest of them, so a backlog larger
than `limit` arrives over successive polls with no gap. `POST /api/notifications/:id/read` returns
`204`, is idempotent, and answers `404` when the notification is not the caller's.

**Rationale.** Sorting by `createdAt` would be wrong: an item is visible only after the relay sent
it, so one created earlier but sent later would land behind the client cursor and never be
returned. With `sentAt` the stream only grows at its end, as a cursor needs. ETag was built first
and then removed (see design.md, 5.13): with the cursor an idle poll is already tiny, and the ETag doubled the
client logic.

## D8. Client polling policy

| Option                                                 | Assessment (Polling)                                 |
| ------------------------------------------------------ | ---------------------------------------------------- |
| A. Short polling (around 300 ms)                       | Called an anti-pattern: load without benefit         |
| B. Long polling, SSE or WebSocket now                  | Connection handling; too much for infrequent updates |
| C. **Fixed interval, 5 s, with cursor, a lean client** | Simplest, plain HTTP, no extra infrastructure        |

**Choice: C.** React Query polls every 5 s with `since`, merges new items on top (deduplicated by
`id`) and takes `unreadCount` from the server. It pauses when the tab is hidden
(`refetchIntervalInBackground: false`), makes a **full resync** (no `since`) when the window gets
focus and after marking as read, and backs off on errors (5 s, 10 s, 20 s, up to 60 s, back to 5 s
after a success). The cache keeps the newest 20 items, the size of a full page of the server
(`NOTIFICATIONS_PAGE_SIZE`, equal to the server default `DEFAULT_LIMIT`, below its maximum).

**Rationale.** A turn-based game has infrequent updates and moderate scale, where Polling says that
polling fits. The client is deliberately small (one small file, `apps/web/src/lib/notifications.ts`). **Evolution path:** when
scale or latency demand it, replace polling by push (SSE or WebSocket); the outbox, handlers,
`Notification` model and API view stay, and the Real-Time Gateway (4.1) is a possible host.

## D9. Cursor on `sentAt` and the multi-relay risk

`sentAt` is set by the relay inside its transaction. If two relays run at the same time, relay X
may take `sentAt = t1` but commit after relay Y committed an item with `t2 > t1` and a client has
polled past `t2`; the item of X is then behind the cursor.

| Option                                  | Assessment                                                                              |
| --------------------------------------- | --------------------------------------------------------------------------------------- |
| A. Cursor lookback (overlap window)     | More data per poll, and the window must exceed the longest relay transaction            |
| B. Periodic full resync on the client   | Safety net, but more requests and more client state                                     |
| C. **Accept the risk, resync on focus** | No extra code. Today a single in-process relay with an overlap guard, so no race exists |

**Choice: C.** **Accepted risk:** with several relays an item may appear only after the next focus
resync. If the API is scaled out, option A is the next step.
