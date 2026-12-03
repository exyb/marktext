import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import { launchWithMarkdown, waitForEditor } from './helpers'

// Electron flips a checkbox menu item before calling its click handler. When
// the click arrives without a focused window the handler used to send nothing,
// leaving the check mark inverted while the editor mode stayed unchanged.
const markdown = '# Alpha\n\nBody text.\n\n## Beta\n\nMore body text.\n'

let app: ElectronApplication
let page: Page

interface ToggleState {
  menuChecked: boolean
  storeTypewriter: boolean
  hasClass: boolean
}

const readState = async(): Promise<ToggleState> => {
  const menuChecked = await app.evaluate(({ Menu }) => {
    const item = Menu.getApplicationMenu()?.getMenuItemById('typewriterModeMenuItem')
    return !!item?.checked
  })
  const dom = await page.evaluate(() => {
    const root = document.querySelector('#app') as Element & {
      __vue_app__: { config: { globalProperties: {
        $pinia: { _s: Map<string, { typewriter: boolean }> }
      } } }
    }
    const prefs = root.__vue_app__.config.globalProperties.$pinia._s.get('preferences')
    const wrapper = document.querySelector('.editor-wrapper')
    return {
      storeTypewriter: !!prefs?.typewriter,
      hasClass: !!wrapper?.classList.contains('typewriter')
    }
  })
  return { menuChecked, ...dom }
}

// Deliberately pass no focused window, like a click on the application menu
// while no editor window holds focus.
const clickWithoutFocus = (): Promise<void> => app.evaluate(({ Menu }) => {
  const item = Menu.getApplicationMenu()?.getMenuItemById('typewriterModeMenuItem')
  if (!item) throw new Error('typewriterModeMenuItem not found')
  item.click(undefined, null, null)
})

test.beforeAll(async() => {
  const launched = await launchWithMarkdown(markdown, {
    preferences: { language: 'en' }
  })
  app = launched.app
  page = launched.page
  await waitForEditor(page)
  await expect(page.locator('.editor-wrapper')).toBeVisible()
})

test.afterAll(async() => { await app?.close() })

test('menu check mark stays in sync with typewriter mode without a focused window', async() => {
  expect(await readState()).toEqual({
    menuChecked: false,
    storeTypewriter: false,
    hasClass: false
  })

  await clickWithoutFocus()
  await expect.poll(readState).toEqual({
    menuChecked: true,
    storeTypewriter: true,
    hasClass: true
  })

  await clickWithoutFocus()
  await expect.poll(readState).toEqual({
    menuChecked: false,
    storeTypewriter: false,
    hasClass: false
  })
})
