# Demo script (≈ 5 min)

Two players, one screen: **Window A** = normal browser window, **Window B** = private window,
side by side. Each window is its own player.

## Before the demo (10 min ahead)

1. Start from a clean database so the leaderboard and match lists are empty:

   ```sh
   bun run db:up
   docker compose exec postgres createdb -U languageduel languageduel_demo   # once
   cd apps/api
   export DATABASE_URL=postgres://languageduel:languageduel@localhost:5432/languageduel_demo
   bun run orm migration:up && bun run seed
   cd ../.. && bun run dev          # keep DATABASE_URL set in this shell
   ```

   For another rehearsal, stop `bun run dev`, run
   `docker compose exec postgres dropdb -U languageduel languageduel_demo` and repeat these steps
   (`seed --reset` would keep the players and their points).
2. Open `http://localhost:5173` in both windows. Zoom to ~125 % so the audience can read.
3. Decide the two usernames now and type them carefully: a typo silently creates a new player.
   Suggested: `anna` (A) and `ben` (B), password `demo`.

## Script

| Time | Window | Do                                                                                                                     | Say                                                                                                                                                                          |
| ---- | ------ | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00 | A      | Show login page, log in as `anna`.                                                                                     | Login and registration are one step: a new username creates the player.                                                                                                      |
| 0:20 | A      | Home: point at practice language, daily quests, friend challenges, match list.                                         | Everything a player needs is on one page.                                                                                                                                    |
| 0:40 | B      | Log in as `ben`.                                                                                                       | Second player in a private window.                                                                                                                                           |
| 0:50 | A      | **Play against a random player** → lobby spinner.                                                                      | Matchmaking puts you in a lobby for your language; _Cancel search_ takes you out again.                                                                                      |
| 1:00 | B      | **Play against a random player** → match opens; A follows within ~2 s. Point at the opponent's name in the score line. | Ben finds Anna's lobby, the match starts for both.                                                                                                                           |
| 1:10 | A      | Round 1: choose **Everyday Life**, press **Start**.                                                                    | The chooser picks the topic; the clock only starts on _Start_.                                                                                                               |
| 1:20 | A      | Answer the 3 questions (one wrong on purpose). Click **Next question** after each.                                     | Three question types: multiple choice, typed answer (small typos count as "Almost"), word order. After each answer you see the right solution, so you learn even when wrong. |
| 2:10 | A      | "Waiting for your opponent…" with the round table.                                                                     | Asynchronous: the opponent can play hours later. Turn deadline: 24 h.                                                                                                        |
| 2:20 | B      | Ben sees "Round 1: Everyday Life", plays the same 3 questions, then chooses round 2 and plays it.                      | Same questions for both; the chooser alternates per round.                                                                                                                   |
| 3:00 | A/B    | Finish rounds 2 and 3 (go quickly).                                                                                    |                                                                                                                                                                              |
| 3:30 | A      | Result: _You won/lost_, **+points**, round table.                                                                      | Points depend on the result; matches feed badges, quests and the leaderboard.                                                                                                |
| 3:45 | Winner | Home → daily quest _Win 1 match_ → **Claim**.                                                                          | Daily quests reward small goals; claiming adds points.                                                                                                                       |
| 4:00 | Winner | **Badges** page: _First win_ earned, others with progress bars.                                                        | Badges are combinable conditions (AND / OR).                                                                                                                                 |
| 4:10 | A      | **Leaderboard**: own row highlighted.                                                                                  |                                                                                                                                                                              |
| 4:20 | A      | Friend challenges: invite `ben` → "Invitation sent".                                                                   |                                                                                                                                                                              |
| 4:30 | B      | Home page: the invitation appears within ~5 s. **Accept** → match opens.                                               | Playing against a friend uses the same match flow.                                                                                                                           |
| 4:45 | A      | Switch practice language to **English**.                                                                               | Language decides which questions you get and who you are matched with.                                                                                                       |
| 5:00 |        | End.                                                                                                                   |                                                                                                                                                                              |

## Tips

- A question has **10 s** (multiple choice) or **20 s** (typed, word order). Talk _before_
  pressing **Start**/**Next question**, not while a question is open.
- The opponent's screen polls every 3 s; wait a moment after a turn before switching windows.
- Not built yet, so don't promise it (see "What is built so far" in the README): teams, tournaments, choosing the
  difficulty (all questions are _Easy_), notifications, friend requests, sharing on social media.
