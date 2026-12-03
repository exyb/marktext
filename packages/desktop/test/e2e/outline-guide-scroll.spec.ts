import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import { launchWithMarkdown, waitForEditor } from './helpers'

// Far taller than the panel, so .el-tree itself becomes the scroll container and
// the rule has to be clamped to its viewport on both ends.
const markdown = Array.from({ length: 40 }, (_, i) => `# Heading ${i + 1}\n\nBody text.\n`).join('\n')

interface GuideClamp {
  height: number
  // Positive => the rule spills past the tree viewport on that side.
  spillTop: number
  spillBottom: number
  treeScrollable: number
  containerOverflow: number
  panelOverflow: number
}

let app: ElectronApplication
let page: Page

const guideClamp = (): Promise<GuideClamp | null> => page.evaluate(() => {
  const guide = document.querySelector<HTMLElement>('.outline-guide')
  const tree = document.querySelector<HTMLElement>('.side-bar-toc .el-tree')
  const panel = document.querySelector<HTMLElement>('.document-outline')
  const container = document.querySelector<HTMLElement>('.container')
  if (!guide || !tree || !panel || !container) return null
  const g = guide.getBoundingClientRect()
  const t = tree.getBoundingClientRect()
  return {
    height: Math.round(g.height),
    spillTop: Math.round(t.top - g.top),
    spillBottom: Math.round(g.bottom - t.bottom),
    treeScrollable: tree.scrollHeight - tree.clientHeight,
    containerOverflow: container.scrollHeight - container.clientHeight,
    panelOverflow: panel.scrollHeight - panel.clientHeight
  }
})

const scrollTree = async(where: 'top' | 'middle' | 'bottom'): Promise<void> => {
  await page.evaluate(position => {
    const tree = document.querySelector<HTMLElement>('.side-bar-toc .el-tree')
    if (!tree) return
    const max = tree.scrollHeight - tree.clientHeight
    tree.scrollTop = position === 'top' ? 0 : position === 'bottom' ? max : Math.round(max / 2)
  }, where)
  await page.waitForTimeout(300)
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

test('keeps the boundary inside the tree viewport while the entries scroll', async() => {
  // Sanity: this document really does overflow the panel.
  await expect.poll(async() => (await guideClamp())?.treeScrollable ?? 0).toBeGreaterThan(0)

  for (const where of ['bottom', 'middle', 'top'] as const) {
    await scrollTree(where)
    const clamp = await guideClamp()
    expect(clamp, where).not.toBeNull()
    if (!clamp) return
    // The rule never escapes the scroll viewport, whichever entries are visible.
    expect(clamp.spillTop, `${where} spillTop`).toBeLessThanOrEqual(0)
    expect(clamp.spillBottom, `${where} spillBottom`).toBeLessThanOrEqual(0)
    expect(clamp.height, `${where} height`).toBeGreaterThan(0)
    // And it still adds no scrollable overflow anywhere above the editor.
    expect(clamp.containerOverflow, `${where} container`).toBe(0)
    expect(clamp.panelOverflow, `${where} panel`).toBe(0)
  }
})
