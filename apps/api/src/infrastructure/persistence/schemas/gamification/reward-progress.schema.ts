import { RewardProgress } from "../../../../domain";
import { privateStateSchema } from "../private-state";

export const RewardProgressSchema = privateStateSchema(RewardProgress, {
  tableName: "reward_progress",
  properties: {
    _id: { type: "uuid", primary: true, fieldName: "id" },
    _playerId: { type: "uuid", fieldName: "player_id" },
    _rewardId: { type: "string", fieldName: "reward_id" },
    _matchesPlayed: { type: "integer", fieldName: "matches_played", default: 0 },
    _matchesWon: { type: "integer", fieldName: "matches_won", default: 0 },
    _correctAnswers: { type: "integer", fieldName: "correct_answers", default: 0 },
    _status: { type: "string", fieldName: "status" },
    _completedAt: { type: "datetime", fieldName: "completed_at", nullable: true },
    _claimedAt: { type: "datetime", fieldName: "claimed_at", nullable: true },
  },
  // One progress per player and reward; also serves the lookup of a player's progress.
  uniques: [
    { name: "reward_progress_player_reward_unique", properties: ["_playerId", "_rewardId"] },
  ],
});
