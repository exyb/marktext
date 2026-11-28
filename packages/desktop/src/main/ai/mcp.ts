import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { AiMcpListResult, AiMcpServerConfig, AiMcpToolResult } from '@shared/types/aiChat'

const CONNECT_TIMEOUT_MS = 15_000
const TOOL_TIMEOUT_MS = 60_000
const CLIENT_INFO = { name: 'marktext-copilot', version: '1.0.0' }

const asErrorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

// Text blocks are joined verbatim; structured or non-text blocks ride as JSON
// so the model still sees their shape.
const serializeToolContent = (result: unknown): string => {
  const raw = (result as { content?: unknown }).content
  if (!Array.isArray(raw)) return JSON.stringify(result ?? {})
  const text = raw
    .filter(
      (item) =>
        typeof item === 'object' && item !== null && (item as { type?: unknown }).type === 'text'
    )
    .map((item) => String((item as { text?: unknown }).text ?? ''))
    .join('\n')
  if (text) return text
  return raw.map((item) => (typeof item === 'string' ? item : JSON.stringify(item))).join('\n')
}

// `process.env` values are `string | undefined`; the SDK wants plain strings.
const parentEnv = (): Record<string, string> => {
  const entries: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) entries[key] = value
  }
  return entries
}

const createTransport = (server: AiMcpServerConfig) => {
  if (server.transport === 'stdio') {
    // User env entries merge over the parent environment so PATH and friends
    // survive a user filtering variables like HOME.
    return new StdioClientTransport({
      command: server.command ?? '',
      ...(server.args ? { args: server.args } : {}),
      ...(server.env ? { env: { ...parentEnv(), ...server.env } } : {}),
      ...(server.cwd ? { cwd: server.cwd } : {})
    })
  }
  const url = new URL(server.url ?? '')
  if (server.transport === 'http') {
    return new StreamableHTTPClientTransport(
      url,
      server.headers ? { requestInit: { headers: server.headers } } : undefined
    )
  }
  // The SSE endpoint cannot take headers through `EventSourceInit`; a custom
  // fetch injects them on every request the transport makes.
  if (server.headers) {
    const transportFetch: typeof fetch = (input, init) =>
      fetch(input, { ...init, headers: { ...init?.headers, ...server.headers } })
    return new SSEClientTransport(url, {
      fetch: transportFetch,
      requestInit: { headers: server.headers }
    })
  }
  return new SSEClientTransport(url)
}

type McpToolCallRequest = { server: string; tool: string; args: Record<string, unknown> }

/**
 * Lazily-connected MCP client cache keyed by server name. A failed connect or
 * call evicts the entry so the next use retries; `refresh` forces a reconnect.
 */
export class McpManager {
  private readonly _clients = new Map<string, Promise<Client>>()

  private async _connect(server: AiMcpServerConfig): Promise<Client> {
    const cached = this._clients.get(server.name)
    if (cached) return cached
    const attempt = (async(): Promise<Client> => {
      const client = new Client(CLIENT_INFO)
      const transport = createTransport(server)
      let timer: NodeJS.Timeout | undefined
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`MCP 服务器 ${server.name} 连接超时`)),
          CONNECT_TIMEOUT_MS
        )
      })
      try {
        await Promise.race([client.connect(transport), timeout])
        clearTimeout(timer)
        return client
      } catch (error) {
        clearTimeout(timer)
        void client.close().catch(() => {})
        throw error
      }
    })()
    this._clients.set(server.name, attempt)
    try {
      return await attempt
    } catch (error) {
      this._clients.delete(server.name)
      throw error
    }
  }

  private async _close(name: string): Promise<void> {
    const pending = this._clients.get(name)
    this._clients.delete(name)
    if (!pending) return
    try {
      const client = await pending
      await client.close()
    } catch {
      // Closing an already-broken connection is best effort.
    }
  }

  async listTools(servers: readonly AiMcpServerConfig[]): Promise<AiMcpListResult> {
    const enabled = servers.filter((server) => server.enabled)
    const settled = await Promise.all(
      enabled.map(async(server) => {
        try {
          const client = await this._connect(server)
          const { tools } = await client.listTools(undefined, { timeout: TOOL_TIMEOUT_MS })
          return {
            tools: tools.map((tool) => ({
              server: server.name,
              name: tool.name,
              ...(tool.description ? { description: tool.description } : {}),
              inputSchema: (tool.inputSchema ?? {}) as Record<string, unknown>
            })),
            error: null as string | null
          }
        } catch (error) {
          return { tools: [], error: asErrorText(error) }
        }
      })
    )
    return {
      tools: settled.flatMap((result) => result.tools),
      errors: settled.flatMap((result, index) =>
        result.error ? [{ server: enabled[index].name, error: result.error }] : []
      )
    }
  }

  async callTool(
    servers: readonly AiMcpServerConfig[],
    request: McpToolCallRequest
  ): Promise<AiMcpToolResult> {
    const server = servers.find((item) => item.name === request.server)
    if (!server || !server.enabled) {
      return { ok: false, error: `MCP 服务器未配置或已禁用: ${request.server}` }
    }
    let client: Client
    try {
      client = await this._connect(server)
    } catch (error) {
      return { ok: false, error: `MCP 服务器连接失败: ${asErrorText(error)}` }
    }
    try {
      const result = await client.callTool(
        { name: request.tool, arguments: request.args },
        undefined,
        { timeout: TOOL_TIMEOUT_MS }
      )
      const content = serializeToolContent(result)
      if ((result as { isError?: unknown }).isError === true) {
        return { ok: false, error: content || 'MCP 工具返回错误' }
      }
      return { ok: true, content }
    } catch (error) {
      // A failed call usually means a dead transport; evict and reconnect next use.
      this._clients.delete(server.name)
      void client.close().catch(() => {})
      return { ok: false, error: asErrorText(error) }
    }
  }

  async refresh(server: AiMcpServerConfig): Promise<{ ok: boolean; error?: string }> {
    await this._close(server.name)
    try {
      await this._connect(server)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: asErrorText(error) }
    }
  }

  async closeAll(): Promise<void> {
    await Promise.all(Array.from(this._clients.keys(), (name) => this._close(name)))
  }
}
