import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import { launchWithMarkdown, waitForEditor } from './helpers'

// Short enough to fit the panel, so the dashed rule has to follow the entries
// instead of covering the panel's full height.
const markdown = [
  '# Alpha',
  '',
  'Body text.',
  '',
  '## Beta',
  '',
  'Body text.',
  '',
  '### Gamma',
  '',
  'Body text.',
  '',
  '# Delta',
  '',
  'Body text.',
  '',
  '# Epsilon',
  ''
].join('\n')

interface GuideGeometry {
  // Offsets against the entry span the rule is supposed to cover.
  top: number
  bottom: number
  height: number
  border: string
  // Distance to the panel edge that hosts the drag handle.
  edge: number
}

let app: ElectronApplication
let page: Page

const guideGeometry = (): Promise<GuideGeometry | null> => page.evaluate(() => {
  const guide = document.querySelector<HTMLElement>('.outline-guide')
  const tree = document.querySelector<HTMLElement>('.side-bar-toc .el-tree')
  const panel = document.querySelector<HTMLElement>('.document-outline')
  const nodes = tree?.querySelectorAll<HTMLElement>(':scope > .el-tree-node')
  if (!guide || !tree || !panel || !nodes?.length) return null
  const guideRect = guide.getBoundingClientRect()
  const treeRect = tree.getBoundingClientRect()
  const panelRect = panel.getBoundingClientRect()
  const dockedRight = panel.classList.contains('is-right')
  const style = getComputedStyle(guide)
  // Same clamp the component applies to its scroll viewport.
  const top = Math.max(nodes[0].getBoundingClientRect().top, treeRect.top)
  const bottom = Math.min(nodes[nodes.length - 1].getBoundingClientRect().bottom, treeRect.bottom)
  return {
    top: Math.round(guideRect.top - top),
    bottom: Math.round(guideRect.bottom - bottom),
    height: Math.round(guideRect.height),
    border: dockedRight ? style.borderLeftStyle : style.borderRightStyle,
    edge: Math.round(dockedRight
      ? guideRect.left - panelRect.left
      : panelRect.right - guideRect.right)
  }
})

// The docked side lives in the layout store; the Settings dropdown writes the
// same value, so flipping it here exercises the mirrored CSS branch.
const setOutlineSide = async(side: 'left' | 'right'): Promise<void> => {
  await page.evaluate(value => {
    const root = document.querySelector('#app') as Element & {
      __vue_app__: { config: { globalProperties: {
        $pinia: { _s: Map<string, { outlinePosition: string }> }
      } } }
    }
    const store = root.__vue_app__.config.globalProperties.$pinia._s.get('layout')
    if (store) store.outlinePosition = value
  }, side)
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

test('draws a dashed boundary that spans exactly the outline entries', async() => {
  await expect(page.locator('.document-outline')).toHaveClass(/is-expanded/)
  await expect(page.locator('.outline-guide')).toHaveCount(1)
  await expect.poll(guideGeometry).toEqual({
    top: 0,
    bottom: 0,
    height: expect.any(Number),
    border: 'dashed',
    edge: 0
  })
  // Four entries are far taller than a single row, so the rule is not a stub.
  expect((await guideGeometry())?.height).toBeGreaterThan(40)
  // The rule must not add scrollable overflow: .container scrolls on focus, so
  // any extra height there would shift the document when the editor is clicked.
  const overflow = await page.evaluate(() => {
    const container = document.querySelector('.container') as HTMLElement
    const outline = document.querySelector('.document-outline') as HTMLElement
    return {
      containerOverflow: container.scrollHeight - container.clientHeight,
      outlineOverflow: outline.scrollHeight - outline.clientHeight
    }
  })
  expect(overflow).toEqual({ containerOverflow: 0, outlineOverflow: 0 })
})

test('mirrors the boundary onto the left edge when the outline docks on the right', async() => {
  await setOutlineSide('right')
  await expect(page.locator('.document-outline')).toHaveClass(/is-right/)
  await expect.poll(guideGeometry).toEqual({
    top: 0,
    bottom: 0,
    height: expect.any(Number),
    border: 'dashed',
    edge: 0
  })
  await setOutlineSide('left')
  await expect(page.locator('.document-outline')).not.toHaveClass(/is-right/)
  await expect.poll(guideGeometry).toMatchObject({ border: 'dashed', edge: 0 })
})

test('shortens the boundary when entries collapse instead of covering the panel', async() => {
  const before = (await guideGeometry())?.height ?? 0
  const beta = page.locator('.side-bar-toc .el-tree > .el-tree-node').filter({ hasText: 'Beta' }).first()
  await beta.locator(':scope > .el-tree-node__content .el-tree-node__expand-icon').click()
  await expect(beta).toHaveAttribute('aria-expanded', 'false')
  // The rule follows the collapse animation rather than the panel height.
  await expect.poll(async() => (await guideGeometry())?.height ?? 0).toBeLessThan(before)
  await expect.poll(guideGeometry).toMatchObject({ top: 0, bottom: 0 })
})

test('hides the boundary once the document has no headings', async() => {
  await page.locator('.mu-editor').click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Plain paragraph')
  await expect(page.locator('.outline-empty')).toBeVisible()
  await expect(page.locator('.outline-guide')).toBeAttached()
  await expect.poll(async() => (await guideGeometry())?.height ?? 0).toBe(0)
})
