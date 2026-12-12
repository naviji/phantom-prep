// Copies the browser build of Stockfish (lite, single-threaded: 1.8 MB, needs
// no cross-origin isolation) from node_modules into public/engine/.
import { copyFileSync, mkdirSync } from 'node:fs'

const src = new URL('../node_modules/stockfish/bin/', import.meta.url)
const dest = new URL('../public/engine/', import.meta.url)
mkdirSync(dest, { recursive: true })
for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) copyFileSync(new URL(f, src), new URL(f, dest))
