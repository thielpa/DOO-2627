import { MikroORM } from "@mikro-orm/postgresql";
import { createUseCases } from "./application";
import { loadConfig } from "./config";
import type { GamificationEvent, MatchEvent } from "./domain";
import { createApp } from "./http/app";
import { InProcessEventDispatcher } from "./infrastructure/events/in-process-event-dispatcher";
import ormConfig from "./infrastructure/persistence/mikro-orm.config";
import { mikroOrmRepositories } from "./infrastructure/persistence/repositories";
import { withRequestContext } from "./infrastructure/persistence/request-context";
import { BunPasswordHasher } from "./infrastructure/security/bun-password-hasher";
import { startExpiryJob } from "./jobs/expiry-job";
import { startNotificationRelayJob } from "./jobs/notification-relay-job";

const {
  port,
  turnTimeoutMs,
  expiryIntervalMs,
  notificationRelayIntervalMs,
  notificationMaxAttempts,
} = loadConfig();

// Composition root: build infrastructure, wire it into the application and HTTP layer.
const orm = await MikroORM.init(ormConfig);
const events = new InProcessEventDispatcher<MatchEvent | GamificationEvent>();
const useCases = createUseCases(mikroOrmRepositories(orm.em), new BunPasswordHasher(), events, {
  turnTimeoutMs,
  notification: { maxAttempts: notificationMaxAttempts },
});

// Handlers of other contexts (gamification) subscribe here.
for (const type of ["TurnPassed", "MatchCompleted", "MatchExpired"] as const) {
  events.subscribe(type, (event) => console.info(`[event] ${type} match=${event.matchId}`));
}

// Gamification: scores finished matches in the transaction that finished them.
const { gamificationEventHandlers } = useCases;
events.subscribe("MatchCompleted", gamificationEventHandlers.MatchCompleted);
events.subscribe("MatchExpired", gamificationEventHandlers.MatchExpired);
// Notifications: each event creates the notifications in the transaction that dispatched it.
const { notificationEventHandlers } = useCases;
events.subscribe("TurnPassed", notificationEventHandlers.TurnPassed);
events.subscribe("MatchCompleted", notificationEventHandlers.MatchCompleted);
events.subscribe("MatchExpired", notificationEventHandlers.MatchExpired);
const aroundRequest = withRequestContext(orm);
const app = createApp({ useCases, aroundRequest, orm });
const stopExpiryJob = startExpiryJob({
  useCase: useCases.expireOverdueMatches,
  aroundRequest,
  intervalMs: expiryIntervalMs,
});
const stopNotificationRelayJob = startNotificationRelayJob({
  useCase: useCases.relayPendingDeliveries,
  aroundRequest,
  intervalMs: notificationRelayIntervalMs,
});

// Stop the jobs and close the database connection before exiting.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    stopExpiryJob();
    stopNotificationRelayJob();
    await orm.close();
    process.exit(0);
  });
}

export default {
  port,
  fetch: app.fetch,
};
