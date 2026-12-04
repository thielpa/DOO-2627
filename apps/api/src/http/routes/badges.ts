import { Hono } from "hono";
import type { UseCases } from "../../application";
import { playerIdOf, type SessionAuthEnv } from "../player-id";
import { requireSession } from "../session-auth";

/** Mounted under /api/me/badges: the badges of the signed-in player. */
export const myBadgesRoutes = (useCases: UseCases) =>
  new Hono<SessionAuthEnv>()
    .use("*", requireSession(useCases))
    .get("/", async (c) => c.json(await useCases.listMyBadges.execute(playerIdOf(c))));
