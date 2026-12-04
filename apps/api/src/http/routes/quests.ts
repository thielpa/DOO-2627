import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { UseCases } from "../../application";
import { playerIdOf, type SessionAuthEnv } from "../player-id";
import { requireSession } from "../session-auth";
import { UUID_PATTERN } from "../uuid";

export const questRoutes = (useCases: UseCases) =>
  new Hono<SessionAuthEnv>()
    .use("*", requireSession(useCases))
    .post("/:id/claim", async (c) => {
      const id = c.req.param("id");
      if (!UUID_PATTERN.test(id)) throw new HTTPException(400, { message: "Invalid quest ID" });
      return c.json(await useCases.claimReward.execute(playerIdOf(c), id));
    });
