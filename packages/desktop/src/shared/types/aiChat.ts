/**
 * AI copilot chat contract: provider configuration, the unified conversation
 * representation shared by renderer and main, and the normalized streaming
 * events the main-process LLM proxies push to the renderer.
 */

export type AiProviderType = 'openai-compatible' | 'anthropic'

export interface AiProviderConfig {
  id: string
  name: string
  type: AiProviderType
  // Origin including the version path, e.g. `https://api.openai.com/v1`.
  baseUrl: string
  apiKey: string
  models: string[]
  // Context window in tokens; bounds how much document text rides in the
  // system prompt. Absent = built-in default.
  contextTokens?: number
  // Output token cap sent with each completion request.
  maxOutputTokens?: number
  // Sampling temperature (0-2); Anthropic clamps to 0-1 and only when
  // thinking is off.
  temperature?: number
}

export type AiThinkingLevel = 'off' | 'low' | 'medium' | 'high'

export type AiMcpTransport = 'stdio' | 'http' | 'sse'

export interface AiMcpServerConfig {
  // Tool names are joined as `mcp__<name>__<tool>`, so underscores are
  // forbidden here to keep the joined name parseable.
  name: string
  transport: AiMcpTransport
  // stdio transport: local command to spawn.
  command?: string
  args?: string[]
  env?: Record<string, string>
  cwd?: string
  // http / sse transport: remote endpoint.
  url?: string
  headers?: Record<string, string>
  enabled: boolean
}

export interface AiMcpToolInfo {
  server: string
  name: string
  description?: string
  // JSON schema of the tool arguments.
  inputSchema: Record<string, unknown>
}

export type AiMcpToolResult = { ok: true; content: string } | { ok: false; error: string }

export interface AiMcpListResult {
  tools: AiMcpToolInfo[]
  errors: Array<{ server: string; error: string }>
}

export interface AiSkillMeta {
  name: string
  description: string
  enabled: boolean
}

export interface AiSkillContent extends AiSkillMeta {
  content: string
}

export interface AiChatConfig {
  providers: AiProviderConfig[]
  activeProviderId: string
  activeModel: string
  thinkingLevel: AiThinkingLevel
  mcpServers: AiMcpServerConfig[]
  // Skills default to enabled; the list holds the exceptions.
  disabledSkills: string[]
}

export interface AiTextPart {
  type: 'text'
  text: string
}

export interface AiThinkingPart {
  type: 'thinking'
  text: string
  // Anthropic requires the signed thinking block replayed verbatim while the
  // tool loop continues; other providers ignore it.
  signature?: string
}

export interface AiToolCallPart {
  type: 'tool-call'
  id: string
  name: string
  args: Record<string, unknown>
}

export interface AiToolResultPart {
  type: 'tool-result'
  toolCallId: string
  ok: boolean
  result: string
}

export type AiMessagePart = AiTextPart | AiThinkingPart | AiToolCallPart | AiToolResultPart

export type AiChatRole = 'user' | 'assistant'

export interface AiChatMessage {
  id: string
  role: AiChatRole
  parts: AiMessagePart[]
  createdAt: number
}

export interface AiChatSessionMeta {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messageCount: number
}

export interface AiChatSession {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messages: AiChatMessage[]
}

export interface AiToolSchema {
  name: string
  description: string
  // JSON schema for the tool arguments.
  parameters: Record<string, unknown>
}

export interface AiChatRequest {
  requestId: string
  provider: Pick<
    AiProviderConfig,
    'type' | 'baseUrl' | 'apiKey' | 'maxOutputTokens' | 'temperature'
  >
  model: string
  thinkingLevel: AiThinkingLevel
  // Session messages verbatim; document context and references ride in `system`.
  system?: string
  messages: AiChatMessage[]
  tools: AiToolSchema[]
}

export interface AiProviderCredentials {
  type: AiProviderType
  baseUrl: string
  apiKey: string
}

export type AiModelListResult = { ok: true; models: string[] } | { ok: false; error: string }

export interface AiModelProbeRequest extends AiProviderCredentials {
  model: string
}

export type AiModelProbeResult =
  { ok: true; detail: string; latencyMs: number } | { ok: false; error: string }

export type AiStreamEvent =
  | { type: 'text-delta'; text: string }
  | { type: 'thinking-delta'; text: string }
  | { type: 'thinking-signature'; signature: string }
  | { type: 'tool-call'; id: string; name: string; argsJson: string }
  | { type: 'done'; finishReason: string }
  | { type: 'aborted' }
  | { type: 'error'; message: string }
