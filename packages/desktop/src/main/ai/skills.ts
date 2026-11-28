import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import type { Dirent } from 'node:fs'
import path from 'node:path'
import type { AiSkillContent, AiSkillMeta } from '@shared/types/aiChat'

const SKILL_FILE = 'SKILL.md'
const EXAMPLE_SKILL_DIR = 'mermaid-diagrams'

// A skill directory doubles as part of a file path, so the name used for
// lookups must stay inside the skills root (checked via resolved paths, since
// skill folders may legitimately contain non-ASCII names).
const assertSkillName = (skillsDir: string, name: string): string => {
  if (!name || name.includes('\0')) throw new Error(`Invalid skill name: ${name}`)
  const resolved = path.resolve(skillsDir, name)
  if (resolved !== skillsDir && !resolved.startsWith(skillsDir + path.sep)) {
    throw new Error(`Invalid skill name: ${name}`)
  }
  return resolved
}

export interface ParsedSkillFile {
  name: string
  description: string
  body: string
}

/**
 * Minimal `name`/`description` frontmatter parser for SKILL.md files. Text
 * after the closing fence is the skill body handed to the model verbatim;
 * unknown frontmatter keys are ignored.
 */
export const parseSkillFile = (raw: string): ParsedSkillFile => {
  const normalized = raw.replace(/\r\n/g, '\n')
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normalized)
  if (!match) return { name: '', description: '', body: normalized }
  const meta: Record<string, string> = {}
  for (const line of match[1].split('\n')) {
    const entry = /^([A-Za-z_][A-Za-z0-9_-]*):\s*(.*)$/.exec(line.trim())
    if (entry) {
      meta[entry[1].toLowerCase()] = entry[2].trim().replace(/^["']|["']$/g, '')
    }
  }
  return {
    name: meta.name ?? '',
    description: meta.description ?? '',
    body: normalized.slice(match[0].length)
  }
}

// Typed as its own function so `withFileTypes: true` picks the Dirent overload.
const listSkillEntries = (dir: string): Promise<Dirent[]> => readdir(dir, { withFileTypes: true })

const EXAMPLE_SKILL = `---
name: mermaid-diagrams
description: 作者使用 mermaid 语法编写技术架构图/流程图/角色流程图等图表时的规范与技巧
---

# Mermaid 图表编写规范

1. 首行必须是图类型关键字，例如 \`flowchart TD\`、\`sequenceDiagram\`、\`stateDiagram-v2\`、\`erDiagram\`。
2. 节点 id 只用字母数字，展示文字写在 \`[方括号]\` 里并使用用户语言；文字中避免出现 ()、引号等特殊字符。
3. 技术架构图用分层 subgraph（客户端/网关/服务/存储），层级自上而下。
4. 角色流程图优先用 \`sequenceDiagram\` + \`actor\` 表达角色间交互；按角色分段的流程用 \`flowchart LR\` 的 subgraph 表示泳道。
5. 连线标签放条件：\`-->|是|\`；判断节点用菱形 \`{...}\`。
6. 输出前逐行检查括号闭合与关键字拼写，语法错误会渲染成死图。
`

export class SkillStore {
  private readonly _skillsDir: string
  private _seeded = false

  constructor(userDataPath: string) {
    this._skillsDir = path.join(userDataPath, 'ai-chat', 'skills')
  }

  get skillsDir(): string {
    return this._skillsDir
  }

  private async ensureDir(): Promise<string> {
    await mkdir(this._skillsDir, { recursive: true })
    return this._skillsDir
  }

  // One bundled example teaches the SKILL.md format; only attempted once per
  // process and silently skipped when it already exists.
  private async seedExample(): Promise<void> {
    if (this._seeded) return
    this._seeded = true
    try {
      const file = path.join(this._skillsDir, EXAMPLE_SKILL_DIR, SKILL_FILE)
      await mkdir(path.dirname(file), { recursive: true })
      await writeFile(file, EXAMPLE_SKILL, { flag: 'wx', encoding: 'utf8' })
    } catch {
      // Missing file or an existing example both leave the store usable.
    }
  }

  async listSkills(disabled: readonly string[]): Promise<AiSkillMeta[]> {
    await this.ensureDir()
    await this.seedExample()
    let entries: Awaited<ReturnType<typeof listSkillEntries>>
    try {
      entries = await listSkillEntries(this._skillsDir)
    } catch {
      return []
    }
    const skills: AiSkillMeta[] = []
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      try {
        assertSkillName(this._skillsDir, entry.name)
        const raw = await readFile(path.join(this._skillsDir, entry.name, SKILL_FILE), 'utf8')
        const parsed = parseSkillFile(raw)
        const name = parsed.name || entry.name
        skills.push({
          name,
          description: parsed.description,
          enabled: !disabled.includes(name)
        })
      } catch {
        // A malformed skill folder is skipped, not fatal.
      }
    }
    skills.sort((a, b) => a.name.localeCompare(b.name))
    return skills
  }

  async readSkill(name: string, disabled: readonly string[]): Promise<AiSkillContent | null> {
    await this.ensureDir()
    const resolved = assertSkillName(this._skillsDir, name)
    let raw: string
    try {
      raw = await readFile(path.join(resolved, SKILL_FILE), 'utf8')
    } catch {
      return null
    }
    const parsed = parseSkillFile(raw)
    const skillName = parsed.name || name
    return {
      name: skillName,
      description: parsed.description,
      enabled: !disabled.includes(skillName),
      content: parsed.body
    }
  }

  async openFolder(): Promise<string> {
    await this.ensureDir()
    await this.seedExample()
    return this._skillsDir
  }
}
