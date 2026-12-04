import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import type { UseCases } from "../../application";
import { playerIdOf, type SessionAuthEnv } from "../player-id";
import { requireSession } from "../session-auth";
import { UUID_PATTERN } from "../uuid";

const badRequest = (message: string) => new HTTPException(400, { message });

const matchIdParam = validator("param", (params: Record<string, string>) => {
  const id = params.id ?? "";
  if (!UUID_PATTERN.test(id)) throw new HTTPException(404, { message: "Match not found" });
  return { id };
});

const chooseCategoryBody = validator("json", (body: { categoryId?: unknown }) => {
  if (typeof body?.categoryId !== "string") throw badRequest("categoryId is required");
  return { categoryId: body.categoryId };
});

// The time needed is measured by the server, so the client only sends its choice.
const answerBody = validator("json", (body: { questionId?: unknown; optionId?: unknown }) => {
  const { questionId, optionId } = body ?? {};
  // optionId is null when the time ran out without an answer.
  if (typeof questionId !== "string" || (typeof optionId !== "string" && optionId !== null)) {
    throw badRequest("questionId and optionId are required");
  }
  return { questionId, optionId };
});

export const matchRoutes = (useCases: UseCases) =>
  new Hono<SessionAuthEnv>()
    .use("*", requireSession(useCases))
    .get("/", async (c) => c.json(await useCases.listMyMatches.execute(playerIdOf(c))))
    .get("/:id", matchIdParam, async (c) =>
      c.json(await useCases.getMatchView.execute(c.req.valid("param").id, playerIdOf(c))),
    )
    .get("/:id/points", matchIdParam, async (c) =>
      c.json(await useCases.getMatchPoints.execute(c.req.valid("param").id, playerIdOf(c))),
    )
    .post("/:id/category", matchIdParam, chooseCategoryBody, async (c) => {
      const { categoryId } = c.req.valid("json");
      await useCases.chooseCategory.execute(c.req.valid("param").id, playerIdOf(c), categoryId);
      return c.body(null, 204);
    })
    // Reveals the next question and starts its clock; repeating it returns the same question.
    .post("/:id/questions/next", matchIdParam, async (c) =>
      c.json(await useCases.showQuestion.execute(c.req.valid("param").id, playerIdOf(c))),
    )
    .post("/:id/answers", matchIdParam, answerBody, async (c) => {
      const { questionId, optionId } = c.req.valid("json");
      return c.json(
        await useCases.answerQuestion.execute(
          c.req.valid("param").id,
          playerIdOf(c),
          questionId,
          optionId,
        ),
      );
    });
