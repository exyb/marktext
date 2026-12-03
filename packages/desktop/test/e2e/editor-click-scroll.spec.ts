import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import { launchWithMarkdown, waitForEditor } from './helpers'

// Long enough to scroll, so a stray "reveal caret" scroll is observable.
const markdown = Array.from({ length: 20 }, (_, i) =>
  `# Section ${i + 1}\n\n${('Body text for this section.\n\n').repeat(4)}`
).join('\n')

let app: ElectronApplication
let page: Page

const scrollTop = (): Promise<number> => page.locator('.mu-editor').evaluate(el => Math.round(el.scrollTop))
const clickAt = async(fraction: number): Promise<void> => {
  const box = await page.locator('.mu-editor').boundingBox()
  if (!box) throw new Error('Missing editor bounds')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * fraction)
  await page.waitForTimeout(500)
}

test.beforeAll(async() => {
  const launched = await launchWithMarkdown(markdown, {
    windowLayout: { showSideBar: true, showTabBar: true },
    preferences: { language: 'en' }
  })
  app = launched.app
  page = launched.page
  await waitForEditor(page)
})

test.afterAll(async() => { await app?.close() })

test('clicking anywhere in the editor leaves the scroll position alone', async() => {
  for (const offset of [0, 3000]) {
    await page.locator('.mu-editor').evaluate((el, value) => { el.scrollTop = value }, offset)
    await page.waitForTimeout(300)
    // Top edge, middle and bottom edge: the caret cushion used to fire on all
    // three, scrolling the document out from under the pointer.
    for (const fraction of [0.05, 0.5, 0.95]) {
      const before = await scrollTop()
      await clickAt(fraction)
      expect(await scrollTop(), `offset ${offset} click ${fraction}`).toBe(before)
    }
  }
})

test('keyboard caret movement still scrolls the document', async() => {
  await page.locator('.mu-editor').evaluate(el => { el.scrollTop = 0 })
  await page.locator('.mu-editor').click()
  await page.waitForTimeout(300)
  const before = await scrollTop()
  await page.keyboard.press('ControlOrMeta+End')
  await expect.poll(scrollTop, { message: 'keyboard jump should reveal the caret' }).toBeGreaterThan(before)
})
