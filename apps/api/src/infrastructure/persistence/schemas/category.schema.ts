import { Category } from "../../../domain";
import { privateStateSchema } from "./private-state";

export const CategorySchema = privateStateSchema(Category, {
  tableName: "category",
  properties: {
    id: { type: "string", primary: true },
    name: { type: "string" },
    language: { type: "string", length: 2 },
  },
  indexes: [{ name: "category_language_index", properties: ["language"] }],
});
