import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { UseCases } from "../../application";
import { isLanguage } from "../../domain";

export const categoryRoutes = (useCases: UseCases) =>
  new Hono().get("/", async (c) => {
    const requestedLanguage = c.req.query("language") ?? "DE";
    if (!isLanguage(requestedLanguage)) {
      throw new HTTPException(400, { message: "language must be DE or EN" });
    }
    return c.json(await useCases.listCategories.execute(requestedLanguage));
  });
