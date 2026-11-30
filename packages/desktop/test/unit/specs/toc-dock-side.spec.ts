import { beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
vi.hoisted(() => {
  Object.assign(window, {
    electron: { ipcRenderer: { send: vi.fn(), on: vi.fn(), invoke: vi.fn(async() => {}) } },
    path: { sep: '/', dirname: (p: string) => p }
  })
})
vi.mock('@/services/notification', () => ({ default: { notify: vi.fn() } }))
import { useLayoutStore } from '@/store/layout'
import { usePreferencesStore } from '@/store/preferences'
import { createDefaultLayout } from '../../../src/shared/applicationState/defaults'

const preferenceWrites = (type: string): unknown[] =>
  (window.electron.ipcRenderer.send as unknown as { mock: { calls: unknown[][] } }).mock.calls
    .filter(call => call[0] === 'mt::set-user-preference')
    .map(call => (call[1] as Record<string, unknown>)[type])
    .filter(value => value !== undefined)

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

it('flips the docked table of contents between the upstream left default and the right side', () => {
  const layout = useLayoutStore()
  layout.INITIALIZE_WINDOW_LAYOUT(createDefaultLayout())
  expect(layout.outlinePosition).toBe('left')

  layout.TOGGLE_LAYOUT_ENTRY('showRightToc')
  expect(layout.outlinePosition).toBe('right')
  expect(layout.showToc).toBe(true)
  expect(preferenceWrites('tocPosition')).toEqual(['right'])

  layout.TOGGLE_LAYOUT_ENTRY('showRightToc')
  expect(layout.outlinePosition).toBe('left')
  expect(preferenceWrites('tocPosition')).toEqual(['right', 'left'])
  expect(layout.CAPTURE_WINDOW_LAYOUT().outline.position).toBe('left')
})

it('reveals a collapsed outline when the side is flipped and follows the shared preference', () => {
  const layout = useLayoutStore()
  const preferences = usePreferencesStore()
  layout.INITIALIZE_WINDOW_LAYOUT(createDefaultLayout())
  layout.TOGGLE_LAYOUT_ENTRY('showToc')
  expect(layout.showToc).toBe(false)

  layout.TOGGLE_LAYOUT_ENTRY('showRightToc')
  expect(layout.showToc).toBe(true)
  expect(layout.outlinePosition).toBe('right')

  // The Settings dropdown writes the same preference, so both stay in sync.
  preferences.SET_USER_PREFERENCE({ tocPosition: 'left' })
  expect(layout.outlinePosition).toBe('left')
})

it('reports the docked side to the view menu independently of outline visibility', async() => {
  const layout = useLayoutStore()
  layout.INITIALIZE_WINDOW_LAYOUT(createDefaultLayout())
  layout.TOGGLE_LAYOUT_ENTRY('showRightToc')
  layout.TOGGLE_LAYOUT_ENTRY('showToc')
  await nextTick()

  const calls = (window.electron.ipcRenderer.send as unknown as { mock: { calls: unknown[][] } }).mock.calls
    .filter(call => call[0] === 'mt::view-layout-changed')
  const [latestCall] = calls.slice(-1)
  const latest = (latestCall?.[2] ?? {}) as Record<string, unknown>
  expect(latest.showToc).toBe(false)
  expect(latest.showRightToc).toBe(true)
})
