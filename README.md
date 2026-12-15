# Quizduel for Language Learning

Learning a language is easier and more fun with friends. This app lets you practice vocabulary and grammar by playing short quiz games against other people. You answer questions, your opponent does the same, and whoever gets more right wins.

## How it works

Pick the language you want to practice and how hard you want the questions to be. Then choose how you want to play:

- **Solo:** You are matched with a random player at a similar level.
- **Against a friend:** You challenge someone you know.
- **In teams:** You team up with friends and play against another team.
- **In a tournament:** You compete against many players in a group phase, and the best ones move on to a knockout phase until a winner is found.

A game has several rounds. In each round you choose a topic, such as food or travel, and answer a few questions. You don't need to be online at the same time as your opponent. You take your turn whenever you like, and you get a notification when it's your move again.

## Learning while playing

After every answer, you see right away whether you were correct. If you didn't know it, or the time ran out, the app shows you the right answer, so you learn something new even when you lose.

## Playing with friends

You can send friend requests, challenge friends to a game, invite them to your team, and share your results on social media. A leaderboard shows how you rank against other players.

## Staying motivated

- **Badges** reward achievements, such as winning several games in a row.
- **Daily quests** give you small goals, like "play three games today", and you can claim a reward when you finish them.

## Who is it for?

Anyone learning a language who wants short, playful practice sessions instead of boring drills, whether alone, with friends, or with classmates.

## What is built so far

Random 1vs1 matches and friend challenges, German and English questions (multiple choice, typed
answers, word order), turn deadlines, badges, daily quests and the leaderboard. Teams,
tournaments, choosing the difficulty, notifications, friend requests and sharing results are
not built yet.

## Development

Requirements: [Bun](https://bun.sh) and Docker.

```sh
bun install
cp apps/api/.env.example apps/api/.env
bun run db:up          # start Postgres
bun run --filter @languageduel/api orm migration:up   # create tables
bun run --filter @languageduel/api seed               # add categories and questions
bun run dev            # API on http://localhost:3000, web on http://localhost:5173
```

| Command             | Description                   |
| ------------------- | ----------------------------- |
| `bun run build`     | Build all packages            |
| `bun run test`      | Run all tests                 |
| `bun run typecheck` | Type-check all packages       |
| `bun run lint`      | Lint and format check (Biome) |
| `bun run format`    | Apply Biome fixes             |

Database migrations: `bun run --filter @languageduel/api orm migration:create` / `migration:up`.

A database seeded before the question types were added (#27) still has questions in the old
format, and choosing a German category then fails. Replace the catalog with
`cd apps/api && bun run seed --reset` (this also deletes lobbies and matches).

The integration tests need their own database. Create it once and point the tests to it:

```sh
docker compose exec postgres createdb -U languageduel languageduel_friend_challenge_test
export FRIEND_CHALLENGE_TEST_DATABASE_URL=postgres://languageduel:languageduel@localhost:5432/languageduel_friend_challenge_test
bun run test
```

To try a match locally, open the web app in a normal and a private browser window: each window
plays as its own player.

See [docs/architecture.md](docs/architecture.md) for the project structure.
