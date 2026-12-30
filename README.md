# Gambit Journal

Gambit Journal is a local-first personal chess workspace for playing, reviewing games, practicing tactics, and saving opening lines.

## Run locally

Use Node.js 20.19+ in the 20.x line, or Node.js 22.12 or later.

```sh
npm install
npm run dev
```

```sh
npm run lint
npm run typecheck
npm test
npm run test:api
npm run build
npx playwright install chromium
npm run test:e2e
```

Select a piece and then its destination. On a keyboard, use the arrow keys to navigate the board, Enter or Space to select, and Escape to clear the selection. The move list and replay buttons show previous positions. Select Latest to return to the live game.

## Play and review

- **New game** supports two local players, or White against Stockfish. Choose untimed play, 5+2, or 10+5. Start or pause the clock explicitly. The active clock uses elapsed wall time across backgrounding or reload. Switching games or leaving play pauses it. Stockfish errors pause a timed game and offer a retry.
- The last updated unfinished game opens on reload. Records keep an ordered move history and rebuild from the standard starting position, including position repetition. Casual play automatically draws at threefold repetition or 50 moves and uses chess.js's insufficient-material check. For casual timeout adjudication, a lone opposing king draws, and an opposing side with another piece wins. Full FIDE claim, automatic-draw, and mating-possibility adjudication still require separate rules.
- **Review** evaluates individual positions at depth 10 and keeps the result on this device. Scores are displayed from White's perspective. Estimated centipawn loss combines the before and after engine scores from the mover's perspective. Mate scores stay separate. These estimates vary with search depth and engine version. Retry a reviewed position by matching the engine's top move.
- **Training** includes original puzzles, first-try results, spaced reviews, and a daily goal. A puzzle-theme pattern uses the last 30 days and at least three attempts. A reviewed-move pattern uses at least three centipawn-scored moves in the last 30 days. **Repertoire** stores named lines played on the board locally.

## Offline use and game backups

Serve `dist` on HTTPS or use `npm run preview` on localhost. The service worker is registered only in the production build. Open the app online at least once to cache its shell. Visit **Game data** and select **Download offline engine** before relying on offline bot play and analysis. The worker and its WASM are versioned separately. Close older app tabs for an installed update to activate.

`npm run dev` and `npm run build` copy the pinned [Stockfish.js 19.0.2 release](https://github.com/nmrugg/stockfish.js/releases/tag/v19.0.2) lite single-thread assets, GPL notice, and source link into the served engine directory. Stockfish runs on its own worker. The single-thread build does not require cross-origin isolation.

Games live in IndexedDB and can be exported or merged from a versioned JSON file. Imports keep the newer timestamp per game ID. Puzzle attempts, repertoire lines, and review records are stored locally in the browser. Game backup currently covers game records.

## Optional services

For a Vercel build, configure only the services you want, using server-side environment variables. Keep a unique access token of at least 32 ASCII bearer characters in `GAMBIT_ACCESS_TOKEN`. Users enter it when opening a cloud operation or asking the coach. The frontend keeps it in memory for that view.

| Service | Server environment | App entry |
| --- | --- | --- |
| AI coach | `GAMBIT_ACCESS_TOKEN`, `OPENAI_API_KEY`; optional `OPENAI_MODEL` | Review → Analyze position → Ask the AI coach |
| Cloud game backup | `GAMBIT_ACCESS_TOKEN`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Game data → Optional cloud backup |

The coach sends a position, legal moves, supplied engine scores, and the question only after submission. The cloud backup is designed for a single user per backing store. A revision check protects concurrent writes and deletions. Conflicting writes require refreshing the cloud revision. Cloud deletion removes the backup while preserving the revision; the copy on each device remains available. The optional services require an external account and network access.
