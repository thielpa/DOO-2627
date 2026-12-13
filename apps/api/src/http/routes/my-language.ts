import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import type { UseCases } from "../../application";
import { isLanguage } from "../../domain";
import { playerIdOf, type SessionAuthEnv } from "../player-id";
import { requireSession } from "../session-auth";

const languageBody = validator("json", (body: { language?: unknown }) => {
  if (!isLanguage(body?.language)) {
    throw new HTTPException(400, { message: "language must be DE or EN" });
  }
  return { language: body.language };
});

export const myLanguageRoutes = (useCases: UseCases) =>
  new Hono<SessionAuthEnv>()
    .use("*", requireSession(useCases))
    .get("/", async (c) =>
      c.json({ language: await useCases.getPlayerLanguage.execute(playerIdOf(c)) }),
    )
    .put("/", languageBody, async (c) =>
      c.json({
        language: await useCases.chooseLanguage.execute(
          playerIdOf(c),
          c.req.valid("json").language,
        ),
      }),
    );
