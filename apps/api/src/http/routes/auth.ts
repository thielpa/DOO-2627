import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import type { UseCases } from "../../application";
import { playerIdOf } from "../player-id";
import { requireSession } from "../session-auth";
import { SESSION_COOKIE_NAME, sessionCookieOptions } from "../session-cookie";

const loginBody = validator("json", (body: { username?: unknown; password?: unknown }) => {
  // Spaces around a username are a typing slip, not part of the name.
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  if (username.length === 0 || typeof body.password !== "string" || body.password.length === 0) {
    throw new HTTPException(400, { message: "username and password are required" });
  }
  return { username, password: body.password };
});

export const authRoutes = (useCases: UseCases) =>
  new Hono()
    .get("/me", requireSession(useCases), async (c) => {
      const player = await useCases.getPlayerIdentity.execute(playerIdOf(c));
      if (!player) throw new HTTPException(401, { message: "Authentication required" });
      return c.json({ id: player.id, username: player.username });
    })
    .post("/login", loginBody, async (c) => {
      const credentials = c.req.valid("json");
      const player = await useCases.authenticatePlayer.execute(credentials);
      const session = await useCases.createSession.execute(player.id);
      setCookie(c, SESSION_COOKIE_NAME, session.token, sessionCookieOptions(c.req.url));
      return c.json({ id: player.id, username: player.username });
    })
    .post("/logout", async (c) => {
      const token = getCookie(c, SESSION_COOKIE_NAME);
      try {
        if (token) await useCases.invalidateSession.execute(token);
      } finally {
        setCookie(c, SESSION_COOKIE_NAME, "", {
          ...sessionCookieOptions(c.req.url),
          maxAge: 0,
        });
      }
      return c.body(null, 204);
    });
