import { SelectionType } from '@muyajs/core'
import type { Muya, TState } from '@muyajs/core'
import { sanitize, PREVIEW_DOMPURIFY_CONFIG } from '@/util/dompurify'

export interface AiToolExecution {
  ok: boolean
  result: string
}

interface ActiveAiEditor {
  muya: Muya
  // Read-only state is dynamic (preference + file state), so it is read
  // through a callback at tool execution time.
  getReadOnly: () => boolean
}

let activeEditor: ActiveAiEditor | null = null

export const setActiveAiEditor = (editor: ActiveAiEditor | null): void => {
  activeEditor = editor
}

export const hasActiveAiEditor = (): boolean => activeEditor !== null

export const getActiveDocumentMarkdown = (): string | null => {
  if (!activeEditor) return null
  return activeEditor.muya.getMarkdown()
}

/** Pure helper so the uniqueness rules are unit-testable without muya. */
export const applyUniqueReplacement = (
  markdown: string,
  search: string,
  replace: string
): { ok: boolean; nextMarkdown?: string; reason?: string } => {
  if (!search) return { ok: false, reason: 'search 不能为空' }
  const first = markdown.indexOf(search)
  if (first < 0) return { ok: false, reason: '在文档中找不到 search 文本,请逐字从文档复制后再试' }
  if (markdown.indexOf(search, first + search.length) >= 0) {
    return { ok: false, reason: 'search 文本在文档中出现多次,请加入更多上下文使其唯一' }
  }
  return {
    ok: true,
    nextMarkdown: markdown.slice(0, first) + replace + markdown.slice(first + search.length)
  }
}

const MAX_SVG_LENGTH = 512 * 1024
const MAX_DIAGRAM_LENGTH = 256 * 1024

export type AiDiagramType = 'mermaid' | 'plantuml'

// First words mermaid accepts as diagram declarations. The renderer shows a
// broken preview for anything else, so rejecting early lets the model retry
// with valid source instead of reporting success on a dead block.
const MERMAID_KEYWORDS = new Set([
  'flowchart',
  'graph',
  'sequencediagram',
  'classdiagram',
  'statediagram',
  'erdiagram',
  'journey',
  'gantt',
  'pie',
  'quadrantchart',
  'requirementdiagram',
  'gitgraph',
  'mindmap',
  'timeline',
  'zenuml',
  'sankey-beta',
  'xychart-beta',
  'block-beta',
  'architecture-beta',
  'packet-beta',
  'c4context',
  'c4container',
  'c4component',
  'c4dynamic',
  'c4deployment'
])

/**
 * Strip a code fence the model wrapped around the source and, for mermaid,
 * skip frontmatter/directives before the diagram keyword. Returns the first
 * meaningful line, or '' when the source has none.
 */
const firstMeaningfulLine = (source: string): string => {
  const lines = source.split(/\r?\n/)
  if (lines[0]?.startsWith('```')) lines.shift()
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  if (lines.length && lines[lines.length - 1].trim() === '```') lines.pop()

  let start = 0
  // Mermaid frontmatter (`---\ntitle: …\n---`) precedes the keyword line.
  if (lines[0]?.trim() === '---') {
    start = lines.findIndex((line, index) => index > 0 && line.trim() === '---')
    if (start < 0) return ''
    start += 1
  }
  for (let index = start; index < lines.length; index++) {
    const line = lines[index].trim()
    if (!line || line.startsWith('%%')) continue
    return line
  }
  return ''
}

const looksLikeMermaid = (source: string): boolean => {
  let line = firstMeaningfulLine(source)
  // An inline init directive may share the line with the keyword.
  line = line.replace(/^%%\{.*?\}%%\s*/, '')
  return MERMAID_KEYWORDS.has(line.split(/\s+/)[0]?.toLowerCase() ?? '')
}

/** Diagram states are the only states this helper produces. */
export type AiDiagramState = Extract<TState, { name: 'diagram' }>

/**
 * Pure helper so diagram validation is unit-testable without muya. Normalizes
 * a fenced/bare source into a muya diagram state; PlantUML gets the
 * @startuml/@enduml envelope the public server requires.
 */
export const buildDiagramState = (
  type: AiDiagramType,
  rawSource: string
): { ok: true; state: AiDiagramState } | { ok: false; reason: string } => {
  let source = rawSource.trim()
  if (!source) return { ok: false, reason: `${type} 参数不能为空` }
  if (source.length > MAX_DIAGRAM_LENGTH) return { ok: false, reason: '图表源码过大' }

  const lines = source.split(/\r?\n/)
  if (lines[0]?.startsWith('```')) {
    const closing = lines.length > 1 && lines[lines.length - 1].trim() === '```'
    if (closing) {
      source = lines.slice(1, -1).join('\n').trim()
      if (!source) return { ok: false, reason: `${type} 参数不能为空` }
    }
  }

  if (type === 'mermaid') {
    if (!looksLikeMermaid(source)) {
      return {
        ok: false,
        reason:
          'mermaid 源码必须以图类型关键字开头(如 flowchart、sequenceDiagram、classDiagram、stateDiagram、erDiagram、gantt、pie、mindmap)'
      }
    }
  } else {
    const hasStart = /@startuml/i.test(source)
    const hasEnd = /@enduml/i.test(source)
    if (!hasStart && !hasEnd) source = `@startuml\n${source}\n@enduml`
    else if (hasStart && !hasEnd) source = `${source}\n@enduml`
    else if (!hasStart && hasEnd) source = `@startuml\n${source}`
  }

  return { ok: true, state: { name: 'diagram', meta: { type, lang: 'yaml' }, text: source } }
}

const insertIndexFromSelection = (states: TState[]): number => {
  if (!activeEditor) return states.length
  const selection = activeEditor.muya.getSelectionState()
  if (!selection || selection.kind !== SelectionType.TEXT) return states.length
  const topLevel = selection.anchor.path[0]
  return typeof topLevel === 'number' && topLevel >= 0 && topLevel < states.length
    ? topLevel + 1
    : states.length
}

const insertSvg = (svg: string): AiToolExecution => {
  if (!activeEditor) return { ok: false, result: '没有打开的文档' }
  const trimmed = svg.trim()
  if (!trimmed.toLowerCase().startsWith('<svg')) {
    return { ok: false, result: 'svg 参数必须是以 <svg 开头的完整 <svg>...</svg> 元素' }
  }
  if (trimmed.length > MAX_SVG_LENGTH) {
    return { ok: false, result: 'SVG 内容过大' }
  }
  // One physical line: CommonMark html blocks end at blank lines, so a
  // multi-line SVG would reparse as several blocks and break the round trip.
  const oneLine = trimmed.replace(/\r?\n/g, ' ')
  const clean = sanitize(oneLine, PREVIEW_DOMPURIFY_CONFIG)
  if (!clean.toLowerCase().includes('<svg')) {
    return { ok: false, result: 'SVG 内容未通过安全过滤' }
  }

  const { muya } = activeEditor
  const states = muya.getState()
  const selection = muya.getSelectionState()
  const insertIndex = insertIndexFromSelection(states)
  const svgBlock: TState = { name: 'html-block', text: clean }
  states.splice(insertIndex, 0, svgBlock)
  const applied = muya.replaceContent(states, selection)
  if (!applied) return { ok: false, result: '插入 SVG 失败(文档内容没有变化)' }
  return { ok: true, result: 'SVG 图谱已插入文档' }
}

const insertDiagram = (type: AiDiagramType, rawSource: string): AiToolExecution => {
  if (!activeEditor) return { ok: false, result: '没有打开的文档' }
  const built = buildDiagramState(type, rawSource)
  if (!built.ok) return { ok: false, result: built.reason }

  const { muya } = activeEditor
  const states = muya.getState()
  const selection = muya.getSelectionState()
  const insertIndex = insertIndexFromSelection(states)
  states.splice(insertIndex, 0, built.state)
  const applied = muya.replaceContent(states, selection)
  if (!applied) return { ok: false, result: `插入 ${type} 图表失败(文档内容没有变化)` }
  return { ok: true, result: `${type} 图表已插入文档,MarkText 会原生渲染` }
}

const updateDocument = (newMarkdown: string): AiToolExecution => {
  if (!activeEditor) return { ok: false, result: '没有打开的文档' }
  if (!newMarkdown.trim()) return { ok: false, result: 'new_markdown 不能为空' }
  const { muya } = activeEditor
  const applied = muya.replaceContent(newMarkdown, muya.getSelectionState())
  if (!applied) return { ok: false, result: '文档内容没有变化' }
  return { ok: true, result: '文档已更新' }
}

const replaceText = (search: string, replace: string): AiToolExecution => {
  if (!activeEditor) return { ok: false, result: '没有打开的文档' }
  const replacement = applyUniqueReplacement(activeEditor.muya.getMarkdown(), search, replace)
  if (!replacement.ok || replacement.nextMarkdown === undefined) {
    return { ok: false, result: replacement.reason ?? '替换失败' }
  }
  const { muya } = activeEditor
  const applied = muya.replaceContent(replacement.nextMarkdown, muya.getSelectionState())
  if (!applied) return { ok: false, result: '文档内容没有变化' }
  return { ok: true, result: '文档片段已替换' }
}

// Skill bodies and MCP payloads ride back as tool results; oversized ones
// would crowd out the document context, so they are truncated with a marker.
const MAX_TOOL_RESULT_LENGTH = 20000

const truncateResult = (text: string): string =>
  text.length > MAX_TOOL_RESULT_LENGTH
    ? `${text.slice(0, MAX_TOOL_RESULT_LENGTH)}\n…(结果过长已截断)`
    : text

const loadSkill = async(name: string): Promise<AiToolExecution> => {
  if (!name) return { ok: false, result: 'name 参数不能为空' }
  try {
    const skill = await window.aiChat.readSkill(name)
    if (!skill) return { ok: false, result: `未找到技能: ${name}` }
    if (!skill.enabled) return { ok: false, result: `技能已被禁用: ${name}` }
    return { ok: true, result: truncateResult(skill.content) }
  } catch (error) {
    return {
      ok: false,
      result: `读取技能失败: ${error instanceof Error ? error.message : String(error)}`
    }
  }
}

/** MCP tool names are `mcp__<server>__<tool>`; server names cannot contain underscores. */
export const MCP_TOOL_PREFIX = 'mcp__'

export const isMcpToolName = (name: string): boolean => name.startsWith(MCP_TOOL_PREFIX)

export const parseMcpToolName = (name: string): { server: string; tool: string } | null => {
  if (!isMcpToolName(name)) return null
  const rest = name.slice(MCP_TOOL_PREFIX.length)
  const separator = rest.indexOf('__')
  if (separator <= 0 || separator === rest.length - 2) return null
  return { server: rest.slice(0, separator), tool: rest.slice(separator + 2) }
}

const callMcpTool = async(
  name: string,
  args: Record<string, unknown>
): Promise<AiToolExecution> => {
  const parsed = parseMcpToolName(name)
  if (!parsed) return { ok: false, result: `无效的 MCP 工具名: ${name}` }
  try {
    const outcome = await window.aiChat.mcpCallTool({
      server: parsed.server,
      tool: parsed.tool,
      args
    })
    if (!outcome.ok) return { ok: false, result: `MCP 工具调用失败: ${outcome.error}` }
    return { ok: true, result: truncateResult(outcome.content) }
  } catch (error) {
    return {
      ok: false,
      result: `MCP 工具调用失败: ${error instanceof Error ? error.message : String(error)}`
    }
  }
}

/** Guards are evaluated per call: document state can change between rounds. */
export const executeAiTool = async(call: {
  name: string
  args: Record<string, unknown>
}): Promise<AiToolExecution> => {
  // Skills and MCP tools do not touch the document, so the editor/read-only
  // guards below must not gate them.
  if (call.name === 'load_skill') return loadSkill(String(call.args.name ?? ''))
  if (isMcpToolName(call.name)) return callMcpTool(call.name, call.args)

  if (!activeEditor) return { ok: false, result: '没有打开的文档' }
  if (activeEditor.getReadOnly()) return { ok: false, result: '文档是只读的,无法修改' }

  switch (call.name) {
    case 'update_document':
      return updateDocument(String(call.args.new_markdown ?? ''))
    case 'replace_text':
      return replaceText(String(call.args.search ?? ''), String(call.args.replace ?? ''))
    case 'insert_svg':
      return insertSvg(String(call.args.svg ?? ''))
    case 'insert_mermaid':
      return insertDiagram('mermaid', String(call.args.mermaid ?? ''))
    case 'insert_plantuml':
      return insertDiagram('plantuml', String(call.args.plantuml ?? ''))
    default:
      return { ok: false, result: `未知工具: ${call.name}` }
  }
}

export type AiReplyDiagramLang = 'svg' | 'mermaid' | 'plantuml'

export interface AiReplyDiagram {
  lang: AiReplyDiagramLang
  source: string
}

const REPLY_FENCE_LANGS: Partial<Record<string, AiReplyDiagramLang>> = {
  mermaid: 'mermaid',
  plantuml: 'plantuml'
}

/** First fenced code block in an assistant reply that holds an insertable diagram. */
export const extractDiagramFence = (text: string): AiReplyDiagram | null => {
  for (const fence of text.matchAll(/```([a-zA-Z]*)\r?\n([\s\S]*?)```/g)) {
    const lang = REPLY_FENCE_LANGS[fence[1].toLowerCase()]
    if (lang) return { lang, source: fence[2].trim() }
    // Any fence whose content is self-describing SVG stays insertable, as before.
    if (fence[2].trim().toLowerCase().startsWith('<svg')) {
      return { lang: 'svg', source: fence[2].trim() }
    }
  }
  return null
}
