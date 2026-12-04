import { Badge } from "../../../../domain";
import { privateStateSchema } from "../private-state";
import { BadgeConditionType } from "./badge-condition.type";

export const BadgeSchema = privateStateSchema(Badge, {
  tableName: "badge",
  properties: {
    id: { type: "uuid", primary: true },
    name: { type: "string" },
    logo: { type: "string" },
    condition: { type: BadgeConditionType },
  },
});
