// End-to-end check in Chromium. chess.com and Lichess are answered from
// tests/fixtures and the Maia model from a local file; Stockfish runs for real.
// Usage: npm run build && node scripts/e2e.mjs path/to/maia3_simplified.onnx [screenshot-dir]
import { createRequire } from 'node:module'
import { readFileSync, mkdirSync } from 'node:fs'
import { spawn } from 'node:child_process'
// require() also finds a globally installed Playwright
const { chromium, devices } = createRequire(import.meta.url)('playwright')

const [modelPath, shots] = process.argv.slice(2)
if (shots) mkdirSync(shots, { recursive: true })
const fixture = (n) => readFileSync(new URL(`../tests/fixtures/${n}`, import.meta.url))
const AVATAR = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#c96"/><circle cx="5" cy="4" r="2.2" fill="#fde"/><rect x="2" y="7" width="6" height="3" rx="1.5" fill="#fde"/></svg>'

const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '4317', '--strictPort'], { stdio: 'pipe' })
await new Promise((r, j) => {
  server.stdout.on('data', (d) => String(d).includes('4317') && r())
  server.on('exit', () => j(new Error('preview server exited (port in use?)')))
})

async function mock(page) {
  await page.route('https://api.chess.com/**', (route) => {
    const u = route.request().url()
    const routes = [
      [/\/archives$/, 'archives.json'], [/\/2025\/12$/, '2025-12.json'], [/\/2025\/11$/, '2025-11.json'],
      [/\/player\/phantomtester$/, 'profile.json'], [/\/player\/phantomtester\/stats$/, 'stats.json'],
    ]
    const hit = routes.find(([re]) => re.test(u))
    return route.fulfill({ status: hit ? 200 : 404, body: hit ? fixture(hit[1]) : '{}', contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } })
  })
  await page.route('https://lichess.org/**', (route) => route.fulfill({ status: 404, body: '{}' }))
  await page.route('https://example.invalid/**', (route) => route.fulfill({ body: AVATAR, contentType: 'image/svg+xml' }))
  await page.route('https://raw.githubusercontent.com/**', (route) =>
    route.fulfill({ path: modelPath, headers: { 'access-control-allow-origin': '*' } }))
}

const errors = []
const watch = (page) => {
  page.on('pageerror', (e) => { console.log('PAGEERROR', e.message, e.stack?.slice(0, 600)); errors.push(e.message) })
  page.on('console', (m) => { if ((m.type() === 'error') && !/404|Failed to load resource/.test(m.text())) { console.log('CONSOLE', page.viewportSize()?.width, m.text().slice(0, 80), JSON.stringify(m.location())); errors.push(m.text()) } })
}
const shot = async (page, name) => { if (!shots) return; await page.waitForTimeout(450); await page.screenshot({ path: `${shots}/${name}.png` }) }
const movelist = (page) => page.locator('.move-table .move, .move-strip .strip-move').count()

async function square(page, s, orientation = 'white') {
  const box = await page.locator('cg-board').boundingBox()
  let f = s.charCodeAt(0) - 97, r = Number(s[1]) - 1
  if (orientation === 'black') { f = 7 - f; r = 7 - r }
  const size = box.width / 8
  return { x: box.x + (f + 0.5) * size, y: box.y + (7 - r + 0.5) * size }
}
async function move(page, from, to) {
  const a = await square(page, from), b = await square(page, to)
  await page.mouse.click(a.x, a.y)
  await page.mouse.click(b.x, b.y)
}

const browser = await chromium.launch()
try {
  // ---------------- desktop ----------------
  const page = await browser.newPage({ viewport: { width: 1366, height: 860 } })
  watch(page)
  await mock(page)
  await page.goto('http://localhost:4317/')
  await page.getByRole('heading', { name: /phantom/i }).waitFor()
  await shot(page, '1-home')

  await page.getByLabel('chess.com username').fill('PhantomTester')
  await page.getByRole('radio', { name: /Blitz/ }).click()
  await page.getByRole('button', { name: 'More options' }).click()
  await page.getByLabel('Games from').selectOption('0')
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await page.getByRole('heading', { name: 'PhantomTester' }).waitFor()
  const card = await page.locator('.opponent-card').innerText({ timeout: 8000 }).catch(async (e) => { await page.screenshot({ path: '/tmp/claude-0/s/570145209190/scratchpad/fail-desk.png' }); throw e })
  console.log('opponent card:', card.replace(/\n+/g, ' | ').slice(0, 300))
  if (!card.includes('1601') || !card.includes('FM')) throw new Error('profile stats missing')
  await page.getByRole('radio', { name: 'white' }).click()
  await page.getByRole('button', { name: '3 | 2' }).click()
  await page.getByRole('button', { name: 'Instant' }).click()
  await shot(page, '2-opponent')
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await page.locator('cg-board').waitFor()

  await move(page, 'e2', 'e4')
  await page.locator('.note.tree').waitFor()
  console.log('after 1.e4:', await page.locator('.note').innerText())
  await move(page, 'g1', 'f3')
  await page.waitForFunction(() => document.querySelectorAll('.move-table .move').length === 4, null, { timeout: 120000 })
  console.log('after 2.Nf3:', await page.locator('.note').innerText())
  if (!/Maia/.test(await page.locator('.note').innerText())) throw new Error('expected a Maia move after 2.Nf3')
  const clocks = await page.locator('.clock').allInnerTexts()
  console.log('clocks:', clocks)
  if (clocks.length !== 2) throw new Error('clocks missing')
  await shot(page, '3-game')

  // engine eval (keyboard shortcut)
  await page.keyboard.press('e')
  await page.waitForFunction(() => /depth \d+/.test(document.querySelector('.engine-line')?.textContent ?? ''), null, { timeout: 60000 })
  console.log('engine:', await page.locator('.engine-line').innerText())
  await page.locator('.eval-bar').waitFor()
  await shot(page, '4-eval')

  // navigation shortcuts
  await page.keyboard.press('ArrowLeft')
  await page.locator('.review-badge').waitFor()
  await page.keyboard.press('ArrowDown')
  await page.locator('.review-badge').waitFor({ state: 'detached' })

  // book tab
  await page.getByRole('tab', { name: /Their book/ }).click()
  await shot(page, '5-book')
  await page.getByRole('tab', { name: /Moves/ }).click()

  // hand our side to Stockfish and watch it play the phantom
  await page.getByRole('button', { name: 'Swap players' }).click()
  await page.getByRole('dialog').waitFor()
  await shot(page, '6-swap')
  await page.getByRole('dialog').getByRole('button', { name: 'Pick' }).click()
  const before = await movelist(page)
  await page.waitForFunction((n) => document.querySelectorAll('.move-table .move').length >= n + 3, before, { timeout: 120000 })
  const sfMoves = await page.locator('.move.sf').count()
  console.log('stockfish moves played:', sfMoves)
  if (!sfMoves) throw new Error('Stockfish did not play')
  await page.getByRole('button', { name: /Pause/ }).click()

  // take the side back, resign, check the game-over dialog
  await page.getByRole('button', { name: 'Swap players' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /^You/ }).click()
  await page.getByRole('button', { name: /Resume/ }).waitFor({ state: 'detached' }).catch(() => {})
  await page.getByRole('button', { name: /Resign/ }).click()
  await page.getByRole('button', { name: 'Confirm resign' }).click()
  await page.locator('.game-over').waitFor()
  const over = await page.locator('.game-over').innerText()
  console.log('game over:', over.replace(/\n+/g, ' | '))
  const href = await page.getByRole('link', { name: 'Analyse on Lichess' }).first().getAttribute('href')
  console.log('lichess link:', href)
  if (!href.startsWith('https://lichess.org/analysis/pgn/1._e4')) throw new Error('bad lichess link')
  await shot(page, '7-game-over')
  await page.getByRole('dialog').getByRole('button', { name: 'Rematch' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.move-table .move').length === 0)

  // help dialog
  await page.keyboard.press('?')
  await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).waitFor()
  await page.keyboard.press('Escape')

  // ---------------- phone ----------------
  const ctx = await browser.newContext({ ...devices['iPhone 13'] })
  const phone = await ctx.newPage()
  watch(phone)
  await mock(phone)
  await phone.goto('http://localhost:4317/?site=chesscom&u=phantomtester&tc=blitz')
  await phone.screenshot({ path: shots ? `${shots}/8-phone-loading.png` : undefined })
  // the link's 12-month default finds none of the 2025 fixture games: expect a clear message
  await phone.getByRole('alert').waitFor()
  console.log('phone message:', await phone.getByRole('alert').innerText())
  await phone.getByRole('button', { name: 'More options' }).click()
  await phone.getByLabel('Games from').selectOption('0')
  await phone.getByRole('button', { name: 'Play', exact: true }).click()
  await phone.getByRole('heading', { name: 'PhantomTester' }).waitFor()
  await phone.screenshot({ path: shots ? `${shots}/9-phone-opponent.png` : undefined, fullPage: true })
  await phone.getByRole('radio', { name: 'white' }).click()
  await phone.getByRole('button', { name: 'Play', exact: true }).click()
  await phone.locator('cg-board').waitFor()
  for (const [f, t] of [['e2', 'e4']]) {
    const a = await square(phone, f), b = await square(phone, t)
    await phone.touchscreen.tap(a.x, a.y)
    await phone.touchscreen.tap(b.x, b.y)
  }
  try {
    await phone.waitForFunction(() => document.querySelectorAll('.move-strip .strip-move').length === 2, null, { timeout: 30000 })
  } catch (e) {
    if (shots) await phone.screenshot({ path: `${shots}/fail-phone.png` })
    console.log('strip:', await phone.locator('.move-strip').innerText().catch(() => '?'))
    throw e
  }
  const widths = await phone.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  console.log('phone widths:', widths)
  if (widths[0] > widths[1]) throw new Error('phone layout overflows sideways')
  await phone.waitForTimeout(400)
  await phone.screenshot({ path: shots ? `${shots}/10-phone-game.png` : undefined })

  // home on the phone, with the recent player remembered
  await phone.getByRole('navigation', { name: 'Game controls' }).getByRole('button', { name: 'New opponent' }).click()
  await phone.getByRole('heading', { name: /phantom/i }).waitFor()
  await phone.screenshot({ path: shots ? `${shots}/11-phone-home.png` : undefined, fullPage: true })

  if (errors.length) throw new Error('console errors:\n' + errors.join('\n'))
  console.log('E2E OK')
} finally {
  await browser.close()
  server.kill()
}
