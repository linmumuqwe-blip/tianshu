import type { LucideIcon } from 'lucide-react'
import { Database, FolderOpen, GitBranch, Globe, ListTree } from 'lucide-react'

/**
 * Presentation-only names for the built-in MCP servers.
 *
 * The server `name` stays `@cherry/*`: it is the factory dispatch key and the prefix of every tool
 * id (`mcp__{serverSlug}__{tool}`), so renaming it would break stored agent tool allowlists and the
 * in-process implementations. This table only changes what the settings page shows.
 */
export interface BuiltinMcpDisplay {
  label: string
  description: string
  icon: LucideIcon
}

export const BUILTIN_MCP_DISPLAY: Record<string, BuiltinMcpDisplay> = {
  fetch: {
    label: '网页抓取',
    description: '抓取网页并转成 Markdown、纯文本、HTML 或 JSON',
    icon: Globe
  },
  'sequential-thinking': {
    label: '分步推理',
    description: '把复杂问题拆成可回退、可分支的思考步骤',
    icon: ListTree
  },
  filesystem: {
    label: '文件读写',
    description: '在授权目录内列目录、搜索、读取与编辑文件',
    icon: FolderOpen
  },
  git: {
    label: 'Git 仓库',
    description: '查看状态、日志与差异；提交和建分支需要批准',
    icon: GitBranch
  },
  memory: {
    label: '长期记忆',
    description: '跨会话保存实体与关系，形成本地知识图谱',
    icon: Database
  }
}

/** Falls back to `undefined` so callers can keep showing the raw server name. */
export function resolveBuiltinMcpDisplay(name: string): BuiltinMcpDisplay | undefined {
  return BUILTIN_MCP_DISPLAY[name]
}
