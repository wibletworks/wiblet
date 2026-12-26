// Offline render of the same stage projection used in window.test.mts.
import { delimiter } from 'node:path'
import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { bindStage, prepareRegistration } from './registered.mts'
import { approve, provision } from './stage.mts'
import { sample } from './calendar.mts'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const script = require('esbuild').buildSync({
  entryPoints: [fileURLToPath(new URL('./interactive.check.tsx', import.meta.url))],
  nodePaths: process.env.NODE_PATH?.split(delimiter), bundle: true, write: false, platform: 'browser', jsx: 'automatic',
}).outputFiles[0].text
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, headless: true })
try {
  for (const width of [390, 1200]) {
    const db = new DatabaseSync(':memory:')
    const page = await browser.newPage({ viewport: { width, height: 850 }, offline: true })
    try {
      provision(db)
      prepareRegistration(db)
      const scope = { site: 'demo', stage: 'test' }
      const staff = bindStage(db, { ...scope, session: 'staff', person: 'p1', realm: 'staff' })
      const agent = bindStage(db, { ...scope, agent: 'owner-agent', sponsor: 'p1', preset: 'owner-v1' })
      const member = bindStage(db, { ...scope, session: 'member', person: 'm1', realm: 'member' })
      const held = member.call('website', 'bookings.hold', 1, { ref: 's2', revision: 1, units: 2, key: 'hold' })
      assert.equal(held.state, 'held')
      const access = sample()
      access.person = access.grant.person = 'p1'
      access.rows = [held.ref]
      access.slots = ['s2']
      const refresh = async () => {
        const view = JSON.parse(JSON.stringify(staff.calendarView(access) ?? null))
        await page.evaluate(data => window.showCalendar(data), view)
      }
      page.setDefaultTimeout(3000)
      await page.setContent('<div id="root"></div>')
      await page.addScriptTag({ content: script })
      await refresh()
      const row = page.locator('tbody')
      await row.getByText('Held', { exact: true }).waitFor()
      assert.match(await row.innerText(), /09:30/)
      assert.doesNotMatch(await page.locator('body').innerText(), /s1|s3|capacity|remaining|m1/i)
      const command = { ref: held.ref, revision: 1, key: 'cancel', plan: 'p', approval: 'a' }
      assert.equal(agent.mcp('bookings_cancel_v1', command).structuredContent.error, 'denied')
      approve(db, 'bookings.cancel', command)
      assert.equal(agent.mcp('bookings_cancel_v1', command).structuredContent.state, 'cancelled')
      await refresh()
      await row.getByText('Cancelled', { exact: true }).waitFor()
      db.exec("DELETE FROM rights WHERE operation='bookings.calendar'")
      await refresh()
      await page.getByText('Calendar unavailable').waitFor()
      assert.equal(await row.count(), 0)
      console.log('Offline website hold, native calendar, approved MCP cancellation and withdrawal passed at', width)
    } finally { db.close(); await page.close() }
  }
} finally { await browser.close() }
