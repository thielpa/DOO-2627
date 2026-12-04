import { Score } from "../../../../domain";
import { privateStateSchema } from "../private-state";

export const ScoreSchema = privateStateSchema(Score, {
  tableName: "score",
  properties: {
    id: { type: "uuid", primary: true },
    playerId: { type: "uuid" },
    matchId: { type: "uuid", nullable: true },
    points: { type: "integer" },
    reason: { type: "string" },
    calculatedAt: { type: "datetime" },
  },
  // One score per player and match, so a match cannot be scored twice.
  uniques: [{ name: "score_player_match_unique", properties: ["playerId", "matchId"] }],
  // To check whether a match was scored; the unique index above serves lookups by player.
  indexes: [{ properties: ["matchId"] }],
});
