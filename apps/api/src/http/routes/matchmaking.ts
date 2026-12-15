import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import type { UseCases } from "../../application";
import { playerIdOf, type SessionAuthEnv } from "../player-id";
import { requireSession } from "../session-auth";
import { UUID_PATTERN } from "../uuid";

const lobbyIdParam = validator("param", (params: Record<string, string>) => {
  const id = params.id ?? "";
  if (!UUID_PATTERN.test(id)) throw new HTTPException(404, { message: "Lobby not found" });
  return { id };
});

export const matchmakingRoutes = (useCases: UseCases) =>
  new Hono<SessionAuthEnv>()
    .use("*", requireSession(useCases))
    .post("/search", async (c) =>
      c.json(await useCases.searchRandomOpponent.execute(playerIdOf(c))),
    )
    .get("/lobbies/:id", lobbyIdParam, async (c) =>
      c.json(await useCases.getLobby.execute(c.req.valid("param").id, playerIdOf(c))),
    )
    .post("/lobbies/:id/cancel", lobbyIdParam, async (c) => {
      await useCases.cancelSearch.execute(c.req.valid("param").id, playerIdOf(c));
      return c.body(null, 204);
    });
