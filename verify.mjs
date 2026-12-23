// Headless check of the built app. Loads dist/index.html straight from disk (the build is one self-contained file),
// waits for the island, fails on any console error and saves the views below to verification/.
//   npm run build && node verify.mjs [view ...]          node verify.mjs --url http://localhost:5173 downtown
//   node verify.mjs name=#aerial/x/z/yaw/pitch/distance   any other camera, same link format as the app's address bar
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const VIEWS = {
  // high aerial
  island: '#aerial/-560/-760/0.42/0.72/3900', centro: '#aerial/-1700/-2740/0.5/0.95/900', south: '#aerial/900/2000/0.6/0.8/1500',
  // medium aerial
  downtown: '#aerial/-1745/-2790/1.73/0.62/330', waterfront: '#aerial/-1960/-2960/1.2/0.55/330', salina: '#aerial/-120/20/0.35/0.7/620', marina: '#aerial/-930/-370/0.5/0.75/560', airport: '#aerial/150/1300/-0.75/0.6/620', suburb: '#aerial/20/640/0.6/0.62/300', punta: '#aerial/1480/2850/0.6/0.6/620',
  // individual plots
  hospital: '#aerial/-250/-50/0.55/0.8/300', hotel: '#aerial/-1985/-2965/1.1/0.8/210', cinema: '#aerial/-1580/-2640/0.4/0.85/190', school: '#aerial/-660/-605/0.4/0.85/210', park: '#aerial/-1745/-2990/0.3/0.85/230', petrol: '#aerial/355/1200/0.5/0.85/130', dealership: '#aerial/-690/-795/0.9/0.8/170', houses: '#aerial/-60/470/0.9/0.75/120',
  // street level
  'street-downtown': '#street/-1674.2/-2711.2/-0.6/0.05', 'street-hub': '#street/-185.4/-63.6/2.33/0.05', 'street-houses': '#street/-81.7/567.3/-3.06/0.06', 'street-promenade': '#street/-2003.9/-2939.6/-2.52/0.05', 'street-rural': '#street/1524/2939/2.27/0.03',
}
const args = process.argv.slice(2), at = args.indexOf('--url')
const url = at >= 0 ? args.splice(at, 2)[1] : pathToFileURL('dist/index.html').href
const quick = args.indexOf('--dir') >= 0 ? args.splice(args.indexOf('--dir'), 2)[1] : 'verification'
const shots = args.length ? args : [...Object.keys(VIEWS), 'inspect', 'map', 'zones', 'panel', 'report']
mkdirSync(quick, { recursive: true })
const browser = await chromium.launch({ args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--allow-file-access-from-files'] })
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 820 } })
  page.on('console', (m) => {
    if (m.type() !== 'error' && m.type() !== 'warning') return
    if (m.type() === 'error') errors.push(m.text())
    console.log(m.type(), m.text().slice(0, 900))
  })
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log('pageerror', e.message, (e.stack ?? '').slice(0, 500))
  })
  const began = Date.now()
  await page.goto(url)
  await page.waitForFunction(() => !document.querySelector('.loading') || /Unable/.test(document.querySelector('.loading')?.textContent ?? ''), null, { timeout: 420000 })
  const failed = await page.locator('.loading').count()
  console.log(failed ? 'LOAD FAILED: ' + (await page.locator('.loading').textContent()) : `ready in ${((Date.now() - began) / 1000).toFixed(1)} s`)
  assert.equal(failed, 0)
  await page.addStyleTag({ content: 'button{transition:none!important}' })
  // The view redraws on demand; give the software rasteriser time to finish a frame before each capture.
  const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 300)))))
  for (const arg of shots) {
    const [name, link = VIEWS[arg]] = arg.split('=')
    const t = Date.now()
    if (link) await page.evaluate((h) => (location.hash = h), link)
    else if (name === 'map') await page.keyboard.press('m')
    else if (name === 'zones') {
      await page.keyboard.press('Escape')
      await page.evaluate((h) => (location.hash = h), VIEWS.centro)
      await page.getByTitle(/^Plan overlay/).click()
    } else if (name === 'panel') {
      await page.getByTitle(/^Plan overlay/).click()
      await page.getByTitle(/^Plan overlay/).click()
      await page.getByTitle('City plan and report').click()
      await page.locator('.plan button', { hasText: 'Hotel' }).first().click()
      await page.locator('.plan button[title*="Fly to this plot"]').first().click()
    } else if (name === 'report') await page.locator('.plan button', { hasText: 'Report' }).click()
    else if (name === 'inspect') {
      await page.evaluate((h) => (location.hash = h), VIEWS.hospital)
      await frame()
      await page.mouse.move(700, 430)
      await frame()
      assert.match(await page.locator('#tip').innerText(), /Hospital_01[\s\S]*Hospital General[\s\S]*H-shaped/)
    } else throw Error('unknown view ' + name)
    await frame()
    await page.screenshot({ path: `${quick}/${name}.jpg`, quality: 88, timeout: 240000 })
    console.log('view', name.padEnd(16), `${((Date.now() - t) / 1000).toFixed(1)} s`, await page.locator('canvas.world').getAttribute('data-stats'))
  }
  assert.deepEqual(errors, [])
  console.log('VERIFY PASSED')
} finally {
  await browser.close()
}
