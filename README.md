# Phantom Prep

Enter a chess.com or Lichess username and play against a phantom of that player. Live at **https://naviji.github.io/phantom-prep/**.

- **In their opening tree, it plays their moves.** The phantom picks a move at random, weighted by how often the player chose each move from that position in their games. For example, if they answered 1.e4 with c5 in 9 games and e6 in 3, it plays c5 75% of the time.
- **Outside their history, it plays like a human at their rating.** If they reached a position fewer times than the threshold (2 games by default), or never reached it, the phantom asks [Maia](https://github.com/CSSLab/maia-platform-frontend), CSSLab's human-move prediction network, at a rating close to theirs.

- **Variety.** By default the phantom rolls the dice over the player's real move frequencies. A slider in Settings goes from "always their most-played move" to "flatter than reality".

The side panel explains every phantom move ("from their games: c5, chosen in 9 of 12 games" or "Maia 1600: they reached this position only once"). It also shows what the player and their opponents played from the current position, with the player's score after each move, so you can prepare against them.

## Features

- **Looks like the real person:** avatar, title, flag, ratings and record from the chess.com or Lichess profile. Phantoms are built from public games and are not affiliated with the player.
- **Swap either side at any time** for anyone on chess.com or Lichess, for Stockfish at a chosen strength, or for yourself. For example, let a GM's phantom play your side to see how they would punish this opponent's repertoire. After a game, "See how a grandmaster or Stockfish would play your side" replays it from move 1.
- **Clocks** (1|0 to 30|0, or none). With "Take human time" the phantom thinks for a human-like time: quick in its book, slower in unclear positions, faster when short of time. "Instant" plays at once.
- **Analysis:** Stockfish 19 evaluation bar and engine line (lite build, single-threaded, runs in the browser), the player's book with scores, Copy PGN, and Analyse on Lichess.
- **Cache and files:** games are kept in IndexedDB. Finished chess.com months are never downloaded again, and Lichess games are fetched incrementally. You can save a player's games as PGN or as a Phantom Prep file and load them back later, offline.
- **Sounds, chat bubbles, cartoon ghost avatars** for players without a photo, and a phone layout with a bottom bar.
- **Deep links:** `?site=chesscom&u=hikaru&tc=blitz`.

### Keyboard shortcuts

| Key | Action |
|---|---|
| ← → / ↑ ↓ / Home End | Step through moves |
| f | Flip board |
| e | Toggle engine |
| b | Take back |
| t | Swap players |
| n | New opponent |
| space | Pause or resume |
| s | Settings |
| c | Copy PGN |
| l | Analyse on Lichess |
| m | Sound on or off |
| ? | Show shortcuts |

## How it works

Everything runs in the browser, so the site can be hosted as static files.

| Part | Source |
|---|---|
| `src/tree/openingTree.ts` | Port of [OpeningTree](https://github.com/openingtree/openingtree)'s `OpeningGraph` and `PGNReader` replay: positions keyed by simplified FEN (so transpositions merge), move counts and results per position. |
| `src/tree/chessCom.ts` | Port of OpeningTree's `ChessComIterator`: reads the player's monthly archives from the chess.com public API one month at a time and keeps standard-chess games that pass the filters (the one time control you'll face, rapid by default; rated; the last 12 months by default). |
| `src/tree/lichess.ts` | Streams the player's games from the Lichess API (NDJSON), at most 2000 per time control. |
| `src/tree/player.ts`, `src/lib/cache.ts` | Loading stages, the IndexedDB cache, and file import and export. |
| `src/engine/stockfish.ts` | Stockfish 19 lite (WASM, single-threaded) for the eval bar and the Stockfish seat. The multi-threaded build needs cross-origin isolation, which GitHub Pages can't set. |
| `src/game/` | The game loop with seats, clocks, human-like think times, chat lines and PGN. |
| `src/bot/phantom.ts` | Chooses the phantom's move: sampled from the tree, or from Maia when the history is too thin. |
| `src/maia/` | Runs Maia-3 with onnxruntime-web in a Web Worker. Input encoding is adapted from CSSLab's maia-platform-frontend. The model (46 MB) downloads once and is kept in the browser's Cache Storage. |

### About Maia

The app uses **Maia-3** (`maia3_simplified.onnx` from CSSLab's maia-platform-frontend, pinned to a commit). Unlike the original Maia-1 nets, which come at fixed 1100–1900 levels, Maia-3 takes the player's rating and the opponent's rating as continuous inputs between 600 and 2600. The phantom therefore plays at their actual rating, not the nearest 100.

- The default rating is the player's current chess.com rating in the chosen time control. You can change it in Settings.
- Maia was trained on Lichess games, where ratings run higher than on chess.com. Raise the number if the phantom seems too weak.
- By default the phantom samples from Maia's move probabilities, ignoring moves below 5%, so it varies like a human. A setting makes it always play Maia's top move instead.

To host the model yourself, set `VITE_MAIA_MODEL_URL` when building.

## Development

```sh
npm install
npm run dev          # http://localhost:5173
npm test             # unit tests (tree, loaders, bot, Maia encoding, game helpers)
npm run build        # static site in dist/
```

End-to-end check, which plays games on desktop and phone sizes in Chromium with chess.com answered from `tests/fixtures` (pass a folder as a second argument to save screenshots):

```sh
curl -L -o /tmp/maia3.onnx https://raw.githubusercontent.com/CSSLab/maia-platform-frontend/6c6694a53bdbb606ab59ba9bf36cd5bd37b3d73f/public/maia3/maia3_simplified.onnx
npm run build && node scripts/e2e.mjs /tmp/maia3.onnx
npx tsx scripts/maia-smoke.ts /tmp/maia3.onnx   # Maia's top moves for a few positions, in Node
```

## Limitations

- The tree keeps the first 60 plies of each game.

## License

GPL-3.0, as are OpeningTree and Maia, from which parts of this code are adapted.

The game sounds in `public/sound/lichess-sfx/` are Lichess's "sfx" sound set by [Enigmahack](https://github.com/Enigmahack), from [lila](https://github.com/lichess-org/lila), under the AGPLv3+ (see the README in that folder).
