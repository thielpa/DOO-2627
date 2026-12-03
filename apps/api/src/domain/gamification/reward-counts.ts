/**
 * What a player has achieved towards a reward so far. Each RewardProgress keeps its own counts,
 * so a reward counts only the matches finished after it started to be evaluated.
 */
export interface RewardCounts {
  readonly matchesPlayed: number;
  readonly matchesWon: number;
  readonly correctAnswers: number;
}

export const NO_COUNTS: RewardCounts = { matchesPlayed: 0, matchesWon: 0, correctAnswers: 0 };

export function addCounts(a: RewardCounts, b: RewardCounts): RewardCounts {
  return {
    matchesPlayed: a.matchesPlayed + b.matchesPlayed,
    matchesWon: a.matchesWon + b.matchesWon,
    correctAnswers: a.correctAnswers + b.correctAnswers,
  };
}
