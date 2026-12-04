import { Hono } from "hono";
import type { UseCases } from "../../application";
import { playerIdOf, type SessionAuthEnv } from "../player-id";
import { requireSession } from "../session-auth";

export const myDailyQuestRoutes = (useCases: UseCases) =>
  new Hono<SessionAuthEnv>()
    .use("*", requireSession(useCases))
    .get("/", async (c) => c.json(await useCases.getMyDailyQuest.execute(playerIdOf(c))));
