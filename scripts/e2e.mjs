// End-to-end check in Chromium: chess.com is answered from tests/fixtures and
// the Maia model from a local file, then a game is played against the phantom.
// Usage: npm run build && node scripts/e2e.mjs path/to/maia3_simplified.onnx [screenshot.png]
import { createRequire } from 'node:module'
// require() also finds a globally installed Playwright
const { chromium } = createRequire(import.meta.url)('playwright')
import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'

const [modelPath, shot] = process.argv.slice(2)
const fixture = (n) => readFileSync(new URL(`../tests/fixtures/${n}`, import.meta.url))
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '4317', '--strictPort'], { stdio: 'pipe' })
await new Promise((r) => server.stdout.on('data', (d) => String(d).includes('4317') && r()))

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.route('https://api.chess.com/**', (route) => {
    const u = route.request().url()
    const body = u.endsWith('/archives') ? fixture('archives.json')
      : u.endsWith('/2025/12') ? fixture('2025-12.json') : u.endsWith('/2025/11') ? fixture('2025-11.json') : null
    return body ? route.fulfill({ body, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } })
      : route.fulfill({ status: 404, body: '{}' })
  })
  await page.route('https://raw.githubusercontent.com/**', (route) =>
    route.fulfill({ path: modelPath, headers: { 'access-control-allow-origin': '*' } }))

  await page.goto('http://localhost:4317/')
  await page.getByPlaceholder('e.g. hikaru').fill('PhantomTester')
  await page.getByLabel("Time control you'll face").selectOption('blitz')
  await page.getByLabel('Games from').selectOption('0')
  await page.getByRole('button', { name: 'Load games' }).click()
  await page.getByText('6 games as White, 3 as Black').waitFor()

  // By default you face the colour they have more games with (White here)
  const sideText = await page.locator('.side .card').first().innerText()
  console.log(sideText.replace(/\n/g, ' | '))
  if (!sideText.includes('against their white repertoire')) throw new Error('expected to face their White')
  // Play as White against their Black repertoire: 1. e4 -> they answered c5 twice (Najdorf, Alapin)
  await page.getByRole('button', { name: 'White', exact: true }).click()
  const sq = async (s) => {
    const box = await page.locator('cg-board').boundingBox()
    const f = s.charCodeAt(0) - 97, r = Number(s[1]) - 1
    const size = box.width / 8
    return { x: box.x + (f + 0.5) * size, y: box.y + (7 - r + 0.5) * size }
  }
  const move = async (from, to) => {
    const a = await sq(from), b = await sq(to)
    await page.mouse.click(a.x, a.y)
    await page.mouse.click(b.x, b.y)
  }
  await move('e2', 'e4')
  await page.locator('.decision').waitFor()
  console.log('after 1.e4:', await page.locator('.decision').innerText())
  await move('g1', 'f3')
  await page.waitForFunction(() => document.querySelectorAll('.movelist .mv').length === 4)
  console.log('after 2.Nf3:', await page.locator('.decision').innerText())
  // Leave their history: 3. a3 (never played) -> Maia must answer
  await move('a2', 'a3')
  await page.waitForFunction(() => document.querySelectorAll('.movelist .mv').length === 6, null, { timeout: 120000 })
  const d = await page.locator('.decision').innerText()
  console.log('after 3.a3:', d)
  if (!/Maia/.test(d)) throw new Error('expected a Maia move')
  console.log('moves:', await page.locator('.movelist').innerText())
  if (shot) await page.screenshot({ path: shot })

  // As Black, the phantom opens with White from its tree: e4 in 5 of 6 games.
  await page.getByRole('button', { name: 'Black', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('.movelist .mv').length === 1)
  const first = await page.locator('.decision').innerText()
  console.log('phantom as White:', first)
  if (!/from their games played (e4|d4)/.test(first)) throw new Error('expected an opening move from the tree')
  if (errors.length) throw new Error('console errors: ' + errors.join('\n'))
  console.log('E2E OK')
} finally {
  await browser.close()
  server.kill()
}
