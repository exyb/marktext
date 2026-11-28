import { app, ipcMain, net, shell } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import type {
  AiChatConfig,
  AiChatRequest,
  AiChatSession,
  AiMcpServerConfig,
  AiMcpToolResult,
  AiModelProbeRequest,
  AiProviderCredentials,
  AiStreamEvent
} from '@shared/types/aiChat'
import { AiChatStore } from './store'
import { SkillStore } from './skills'
import { McpManager } from './mcp'
import { streamChatCompletion } from './providers'
import { listProviderModels, testProviderModel } from './providers/probe'

// Handler registration runs before Accessor exists, so the store is bound to
// the user data path lazily, mirroring the plantuml server source pattern.
let storeSource: (() => string) | null = null
let store: AiChatStore | null = null

export const setAiChatStoreSource = (source: () => string): void => {
  storeSource = source
}

const getStore = (): AiChatStore => {
  if (!store) {
    if (!storeSource) throw new Error('AI chat store is not initialized')
    store = new AiChatStore(storeSource())
  }
  return store
}

let skillStore: SkillStore | null = null
const getSkillStore = (): SkillStore => {
  if (!skillStore) {
    if (!storeSource) throw new Error('AI chat store is not initialized')
    skillStore = new SkillStore(storeSource())
  }
  return skillStore
}

const mcpManager = new McpManager()

const activeRequests = new Map<string, AbortController>()

const registerConfigHandlers = (): void => {
  ipcMain.handle('mt::ai::config-get', () => getStore().getConfig())
  ipcMain.handle('mt::ai::config-update', (_event: IpcMainInvokeEvent, config: AiChatConfig) =>
    getStore().updateConfig(config)
  )
}

const registerSessionHandlers = (): void => {
  ipcMain.handle('mt::ai::session-list', () => getStore().listSessions())
  ipcMain.handle('mt::ai::session-load', (_event: IpcMainInvokeEvent, id: string) =>
    getStore().loadSession(id)
  )
  ipcMain.handle('mt::ai::session-save', (_event: IpcMainInvokeEvent, session: AiChatSession) =>
    getStore().saveSession(session)
  )
  ipcMain.handle('mt::ai::session-delete', (_event: IpcMainInvokeEvent, id: string) =>
    getStore().deleteSession(id)
  )
}

const registerChatHandlers = (): void => {
  ipcMain.handle('mt::ai::chat-start', (event: IpcMainInvokeEvent, request: AiChatRequest) => {
    const controller = new AbortController()
    activeRequests.set(request.requestId, controller)
    const sender = event.sender
    const push = (streamEvent: AiStreamEvent): void => {
      if (!sender.isDestroyed()) sender.send('mt::ai::chat-event', request.requestId, streamEvent)
    }
    // The streaming loop runs detached; completion and errors are pushed as
    // events, and the renderer drives any tool-call continuation rounds.
    void streamChatCompletion(request, net.fetch, push, controller.signal)
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          push({ type: 'aborted' })
          return
        }
        push({
          type: 'error',
          message: error instanceof Error ? error.message : String(error)
        })
      })
      .finally(() => {
        activeRequests.delete(request.requestId)
      })
    return true
  })

  ipcMain.handle('mt::ai::chat-abort', (_event, requestId: string) => {
    const controller = activeRequests.get(requestId)
    if (!controller) return false
    controller.abort()
    return true
  })
}

const registerProbeHandlers = (): void => {
  ipcMain.handle(
    'mt::ai::fetch-models',
    (_event: IpcMainInvokeEvent, credentials: AiProviderCredentials) =>
      listProviderModels(credentials, net.fetch)
  )
  ipcMain.handle('mt::ai::test-model', (_event: IpcMainInvokeEvent, request: AiModelProbeRequest) =>
    testProviderModel(request, net.fetch)
  )
}

const registerSkillHandlers = (): void => {
  ipcMain.handle('mt::ai::skills-list', async() => {
    const config = await getStore().getConfig()
    return getSkillStore().listSkills(config.disabledSkills)
  })
  ipcMain.handle('mt::ai::skill-read', async(_event: IpcMainInvokeEvent, name: string) => {
    const config = await getStore().getConfig()
    return getSkillStore().readSkill(name, config.disabledSkills)
  })
  ipcMain.handle('mt::ai::skills-open-folder', async() => {
    const skillsDir = await getSkillStore().openFolder()
    void shell.openPath(skillsDir)
    return skillsDir
  })
}

const registerMcpHandlers = (): void => {
  ipcMain.handle(
    'mt::ai::mcp-list-tools',
    async(): Promise<Awaited<ReturnType<McpManager['listTools']>>> => {
      const config = await getStore().getConfig()
      return mcpManager.listTools(config.mcpServers)
    }
  )
  ipcMain.handle(
    'mt::ai::mcp-call-tool',
    (
      _event: IpcMainInvokeEvent,
      request: { server: string; tool: string; args: Record<string, unknown> }
    ): Promise<AiMcpToolResult> =>
      getStore()
        .getConfig()
        .then((config) => mcpManager.callTool(config.mcpServers, request))
  )
  ipcMain.handle(
    'mt::ai::mcp-refresh',
    async(_event: IpcMainInvokeEvent, server: string | AiMcpServerConfig) => {
      if (typeof server !== 'string') return mcpManager.refresh(server)
      const config = await getStore().getConfig()
      const saved = config.mcpServers.find((item) => item.name === server)
      if (!saved) return { ok: false, error: `MCP 服务器未配置: ${server}` }
      return mcpManager.refresh(saved)
    }
  )
  // stdio transports own child processes; they must not outlive the app.
  app.once('will-quit', () => {
    void mcpManager.closeAll()
  })
}

export const registerAiChatHandlers = (): void => {
  registerConfigHandlers()
  registerSessionHandlers()
  registerChatHandlers()
  registerProbeHandlers()
  registerSkillHandlers()
  registerMcpHandlers()
}
