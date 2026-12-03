import { ipcMain, BrowserWindow, type Menu, type MenuItem } from 'electron'
import log from 'electron-log'
import { COMMANDS } from '../../commands'
import type { CommandManager } from '../../commands'
import { requireMenuItem } from '../lookup'

type Win = BrowserWindow | null | undefined

const typewriterModeMenuItemId = 'typewriterModeMenuItem'
const focusModeMenuItemId = 'focusModeMenuItem'

// Electron flips a checkbox item *before* invoking `click`. The renderer is the
// source of truth for view modes and writes the real value back to the menu;
// if the IPC cannot be delivered, the flipped mark would be the only visible
// state and would disagree with the editor. Resolve a usable window and, when
// none exists, undo the optimistic flip.
const resolveEditorWindow = (win: Win): BrowserWindow | undefined => {
  if (win?.webContents) return win
  const focused = BrowserWindow.getFocusedWindow()
  if (focused?.webContents) return focused
  return BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && !!w.webContents)
}

const undoCheckboxFlip = (item: MenuItem | undefined): void => {
  if (item?.type === 'checkbox') item.checked = !item.checked
}

const toggleTypeMode = (win: Win, type: string, item?: MenuItem): void => {
  const target = resolveEditorWindow(win)
  if (target?.webContents) {
    target.webContents.send('mt::toggle-view-mode-entry', type)
  } else {
    undoCheckboxFlip(item)
  }
}

const toggleLayout = (win: Win, type: string, item?: MenuItem): void => {
  const target = resolveEditorWindow(win)
  if (target?.webContents) {
    target.webContents.send('mt::toggle-view-layout-entry', type)
  } else {
    undoCheckboxFlip(item)
  }
}

export const debugToggleDevTools = (win: Win): void => {
  if (win && global.MARKTEXT_DEBUG) {
    win.webContents.toggleDevTools()
  }
}

export const debugReloadWindow = (win: Win): void => {
  if (win && global.MARKTEXT_DEBUG) {
    ipcMain.emit('window-reload-by-id', win.id)
  }
}

export const showCommandPalette = (win: Win): void => {
  if (win && win.webContents) {
    win.webContents.send('mt::show-command-palette')
  }
}

export const toggleFocusMode = (win: Win, item?: MenuItem): void => {
  toggleTypeMode(win, 'focus', item)
}

export const toggleSourceCodeMode = (win: Win, item?: MenuItem): void => {
  toggleTypeMode(win, 'sourceCode', item)
}

export const toggleSideBySideMode = (win: Win, item?: MenuItem): void => {
  toggleTypeMode(win, 'sideBySide', item)
}

export const toggleSideBySideSourceLeft = (win: Win, item?: MenuItem): void => {
  const target = resolveEditorWindow(win)
  if (target?.webContents) {
    target.webContents.send('mt::toggle-view-mode-entry', 'sideBySideSourceLeft')
  } else {
    undoCheckboxFlip(item)
  }
}

export const toggleSidebar = (win: Win, item?: MenuItem): void => {
  toggleLayout(win, 'showSideBar', item)
}

export const toggleTabBar = (win: Win, item?: MenuItem): void => {
  toggleLayout(win, 'showTabBar', item)
}

export const toggleRightToc = (win: Win, item?: MenuItem): void => {
  log.info('[main/menu/view] toggleRightToc called, winId:', win?.id)
  toggleLayout(win, 'showRightToc', item)
}

export const showTableOfContents = (win: Win, item?: MenuItem): void => {
  toggleLayout(win, 'showToc', item)
}

export const toggleTypewriterMode = (win: Win, item?: MenuItem): void => {
  toggleTypeMode(win, 'typewriter', item)
}

export const reloadImageCache = (win: Win): void => {
  if (win && win.webContents) {
    win.webContents.send('mt::invalidate-image-cache')
  }
}


export const loadViewCommands = (commandManager: CommandManager): void => {
  commandManager.add(COMMANDS.VIEW_READ_ONLY_MODE, (win: Win) =>
    win?.webContents.send('mt::toggle-read-only')
  )
  commandManager.add(COMMANDS.VIEW_COMMAND_PALETTE, showCommandPalette)
  commandManager.add(COMMANDS.VIEW_FOCUS_MODE, toggleFocusMode)
  commandManager.add(COMMANDS.VIEW_FORCE_RELOAD_IMAGES, reloadImageCache)
  commandManager.add(COMMANDS.VIEW_SOURCE_CODE_MODE, toggleSourceCodeMode)
  commandManager.add(COMMANDS.VIEW_TOGGLE_SIDE_BY_SIDE_SOURCE_LEFT, toggleSideBySideSourceLeft)
  commandManager.add(COMMANDS.VIEW_TOGGLE_SIDEBAR, toggleSidebar)
  commandManager.add(COMMANDS.VIEW_TOGGLE_TABBAR, toggleTabBar)
  commandManager.add(COMMANDS.VIEW_TOGGLE_TOC, showTableOfContents)
  commandManager.add(COMMANDS.VIEW_TOGGLE_RIGHT_TOC, toggleRightToc)
  for (const id of [COMMANDS.VIEW_OUTLINE_COLLAPSE_ALL, COMMANDS.VIEW_OUTLINE_EXPAND_ALL]) {
    commandManager.add(id, (win: Win) => win?.webContents.send('mt::execute-command-by-id', id))
  }
  commandManager.add(COMMANDS.VIEW_TYPEWRITER_MODE, toggleTypewriterMode)

  commandManager.add(COMMANDS.VIEW_DEV_RELOAD, debugReloadWindow)
  commandManager.add(COMMANDS.VIEW_TOGGLE_DEV_TOOLS, debugToggleDevTools)
}


// NOTE: Don't use static `getMenuItemById` here, instead request the menu by
//       window id from `AppMenu` manager.

export const viewLayoutChanged = (
  applicationMenu: Menu,
  changes: Record<string, unknown>
): void => {
  log.info('[main/menu/view] viewLayoutChanged:', changes)
  const disableMenuByName = (id: string, value: boolean): void => {
    const menuItem = requireMenuItem(applicationMenu, id)
    menuItem.enabled = value
  }
  const changeMenuByName = (id: string, value: unknown): void => {
    const menuItem = requireMenuItem(applicationMenu, id)
    menuItem.checked = !!value
  }

  for (const key in changes) {
    const value = changes[key]
    switch (key) {
      case 'showToc':
        changeMenuByName('tocMenuItem', value)
        break
      case 'showSideBar':
        changeMenuByName('sideBarMenuItem', value)
        break
      case 'showTabBar':
        changeMenuByName('tabBarMenuItem', value)
        break
      case 'showRightToc':
        changeMenuByName('rightTocMenuItem', value)
        break
      case 'sourceCode':
        changeMenuByName('sourceCodeModeMenuItem', !!value)
        changeMenuByName('sideBySideModeMenuItem', false)
        disableMenuByName(focusModeMenuItemId, !value)
        disableMenuByName(typewriterModeMenuItemId, !value)
        break
      case 'sideBySide':
        changeMenuByName('sideBySideModeMenuItem', !!value)
        changeMenuByName('sourceCodeModeMenuItem', false)
        break
      case 'sideBySideSourceLeft':
        changeMenuByName('sideBySideSourceLeftMenuItem', !!value)
        break
      case 'typewriter':
        changeMenuByName(typewriterModeMenuItemId, value)
        break
      case 'focus':
        changeMenuByName(focusModeMenuItemId, value)
        break
    }
  }
}
