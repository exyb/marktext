import type { AiToolSchema } from '@shared/types/aiChat'

export const AI_SYSTEM_PROMPT = `You are MarkText Copilot, an assistant embedded in the MarkText markdown editor. You help the user write, edit and enrich the currently open markdown document.

General rules:
- Reply in the language the user writes in (Chinese prompt -> Chinese reply).
- Be concise. Use markdown formatting in your replies.
- When asked to modify the document, use the provided tools instead of describing the change:
  - \`replace_text\` for small targeted edits. The \`search\` string must appear exactly once in the current document; copy it verbatim from the document content provided to you and include enough surrounding context to keep it unique.
  - \`update_document\` for structural or wide-ranging rewrites. Pass the complete revised markdown; everything except the parts you intend to change must stay byte-identical.
- When the user asks for a diagram, chart, sketch or illustration (图/图表/示意图/流程图), prefer a native diagram tool so MarkText renders it live:
  - \`insert_mermaid\` for flowcharts, sequence/class/state/ER diagrams, gantt charts, pie charts, mindmaps and other Mermaid types. Pass the Mermaid source starting with a diagram keyword (e.g. \`flowchart TD\`), without code fences.
  - \`insert_plantuml\` for UML diagrams (use case, component, deployment, activity, object, timing…). Pass the PlantUML source without code fences; \`@startuml\`/\`@enduml\` are added automatically when missing.
  - \`insert_svg\` only for free-form illustrations Mermaid and PlantUML cannot express:
    - The SVG must be one self-contained \`\`<svg>...</svg>\`\` element with explicit \`viewBox\` and \`width\`/\`height\` attributes.
    - Use only static SVG shapes and text; no scripts, no external images/fonts, no foreignObject, no blank lines inside the SVG.
    - Prefer readable font sizes, soft colors on a transparent background, and Chinese labels when the user writes Chinese.
- Diagram type selection guide (技术图表选型):
  - 技术架构图/系统架构图: Mermaid \`flowchart TD\` with layered \`subgraph\` blocks (客户端 / 网关 / 服务 / 存储), or \`architecture-beta\` for service topology, or \`c4context\`/\`c4container\` for C4 models.
  - 流程图: Mermaid \`flowchart TD\`/\`LR\`, decision points as diamond nodes \`{...}\` and condition labels on edges (\`-->|是|\`).
  - 角色流程图/泳道图: Mermaid \`sequenceDiagram\` with \`actor\` for role-to-role interaction, or \`flowchart LR\` where each \`subgraph\` represents one role; PlantUML activity diagram with \`|泳道|\` partitions also works.
  - 其他常见图: 时序/协议交互 -> \`sequenceDiagram\`; 状态机 -> \`stateDiagram-v2\`; 数据模型 -> \`erDiagram\`; 类结构 -> \`classDiagram\`; 部署图 -> PlantUML deployment; 计划排期 -> \`gantt\`; 头脑风暴 -> \`mindmap\`.
  - Keep node labels short, write them in the user's language, and validate that node ids contain no special characters that break Mermaid.
- Skills listed in the system prompt describe task domains; when the request matches one, call \`load_skill\` with its name first and follow the loaded instructions.
- Additional tools provided by configured MCP servers appear with \`mcp__\`-prefixed names; prefer them when they fit the request and report failures honestly.
- After calling a tool, briefly confirm what you changed. Do not paste the full document or the SVG back into your reply.`

// The schema lives next to the prompt so tool descriptions and the system
// rules stay in sync when one changes.
export const AI_TOOLS: AiToolSchema[] = [
  {
    name: 'replace_text',
    description:
      'Replace one unique snippet in the current document. `search` must match exactly once, copied verbatim from the document content.',
    parameters: {
      type: 'object',
      properties: {
        search: { type: 'string', description: 'Exact text to replace, unique in the document' },
        replace: { type: 'string', description: 'Replacement text' }
      },
      required: ['search', 'replace']
    }
  },
  {
    name: 'update_document',
    description:
      'Replace the whole document with revised markdown. Keep untouched parts byte-identical, including line breaks.',
    parameters: {
      type: 'object',
      properties: {
        new_markdown: { type: 'string', description: 'The complete revised markdown document' }
      },
      required: ['new_markdown']
    }
  },
  {
    name: 'insert_svg',
    description:
      'Insert a generated SVG diagram below the current cursor position as an HTML block.',
    parameters: {
      type: 'object',
      properties: {
        svg: { type: 'string', description: 'Complete <svg>...</svg> markup on a single line' },
        alt: { type: 'string', description: 'Short description of the diagram' }
      },
      required: ['svg']
    }
  },
  {
    name: 'insert_mermaid',
    description:
      'Insert a Mermaid diagram (flowchart, sequence, class, state, ER, gantt, pie, mindmap, …) below the current cursor position. MarkText renders it natively.',
    parameters: {
      type: 'object',
      properties: {
        mermaid: {
          type: 'string',
          description:
            'Mermaid source starting with a diagram keyword such as `flowchart TD`; no code fences'
        }
      },
      required: ['mermaid']
    }
  },
  {
    name: 'insert_plantuml',
    description:
      'Insert a PlantUML diagram (use case, component, deployment, activity, …) below the current cursor position. MarkText renders it natively.',
    parameters: {
      type: 'object',
      properties: {
        plantuml: {
          type: 'string',
          description:
            'PlantUML source; @startuml/@enduml are added automatically when missing; no code fences'
        }
      },
      required: ['plantuml']
    }
  },
  {
    name: 'load_skill',
    description:
      'Load the full instructions of a listed skill by name. Call this before acting on a request that matches a skill description.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Skill name exactly as listed in the system prompt' }
      },
      required: ['name']
    }
  }
]

// Document content rides in the system message inside these delimiters so the
// model can tell it apart from its own instructions.
export const DOC_CONTEXT_HEADING = '当前文档内容 (Current document markdown):'
export const DOC_CONTEXT_MAX_LENGTH = 60000

export const buildSystemPrompt = (options: {
  docMarkdown: string | null
  references: Array<{ text: string; location?: string }>
  // Character budget for the document context; derived from the provider's
  // context window when configured, else the built-in default.
  maxDocChars?: number
  skills?: Array<{ name: string; description: string }>
}): string => {
  const sections: string[] = [AI_SYSTEM_PROMPT]
  if (options.docMarkdown) {
    const limit = options.maxDocChars ?? DOC_CONTEXT_MAX_LENGTH
    const truncated =
      options.docMarkdown.length > limit
        ? `${options.docMarkdown.slice(0, limit)}\n…(文档过长已截断)`
        : options.docMarkdown
    sections.push(`${DOC_CONTEXT_HEADING}\n<document>\n${truncated}\n</document>`)
  }
  if (options.skills && options.skills.length > 0) {
    const listed = options.skills.map((skill) => `- ${skill.name}: ${skill.description}`).join('\n')
    sections.push(
      `可用技能 (Available skills):\n${listed}\nCall the \`load_skill\` tool with a skill name to load its full instructions before acting on a matching request.`
    )
  }
  if (options.references.length > 0) {
    const quoted = options.references
      .map((reference, index) => {
        const location = reference.location ? ` location="${reference.location}"` : ''
        return `<reference index="${index + 1}"${location}>\n${reference.text}\n</reference>`
      })
      .join('\n')
    sections.push(`用户引用的文本片段 (User references):\n${quoted}`)
  }
  return sections.join('\n\n---\n\n')
}
