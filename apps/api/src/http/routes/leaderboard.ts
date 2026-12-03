import { Hono } from "hono";
import type { UseCases } from "../../application";
import { playerIdOf, type SessionAuthEnv } from "../player-id";
import { requireSession } from "../session-auth";

export const leaderboardRoutes = (useCases: UseCases) =>
  new Hono<SessionAuthEnv>()
    .use("*", requireSession(useCases))
    .get("/", async (c) => c.json(await useCases.getLeaderboard.execute(playerIdOf(c))));
