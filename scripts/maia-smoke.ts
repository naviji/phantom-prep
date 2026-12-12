// Runs Maia-3 in Node on a few positions to check the encoding end to end.
// Usage: npx tsx scripts/maia-smoke.ts path/to/maia3_simplified.onnx
import * as ort from 'onnxruntime-web'
import { readFile } from 'node:fs/promises'
ort.env.wasm.numThreads = 1
import { encodePosition, decodePolicy, decodeValue } from '../src/maia/encode'

const session = await ort.InferenceSession.create(await readFile(process.argv[2]))
console.log('inputs', session.inputNames, 'outputs', session.outputNames)
const fens = [
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
  // Black to move, can take a hanging queen on d4
  'rnbqkbnr/ppp1pppp/8/3p4/3Q4/8/PPPPPPPP/RNB1KBNR b KQkq - 0 1',
]
for (const fen of fens) {
  for (const elo of [800, 1500, 2300]) {
    const inp = encodePosition(fen)
    const r = await session.run({
      tokens: new ort.Tensor('float32', inp.tokens, [1, 64, 12]),
      elo_self: new ort.Tensor('float32', Float32Array.from([elo]), [1]),
      elo_oppo: new ort.Tensor('float32', Float32Array.from([elo]), [1]),
    })
    const pol = decodePolicy(inp, r.logits_move.data as Float32Array)
    const top = Object.entries(pol).sort((a, b) => b[1] - a[1]).slice(0, 4)
      .map(([m, p]) => `${m} ${(p * 100).toFixed(1)}%`).join(', ')
    console.log(elo, fen.split(' ')[1], 'W%', decodeValue(inp, r.logits_value.data as Float32Array).toFixed(2), top)
  }
}
