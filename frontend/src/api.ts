// 与后端交互的唯一入口：双令牌保存 / 401 静默续期 / SSE 流式问答。
//
// 凭证载体系「请求头 Bearer token」（design D5）：access token 与 refresh token
// 都存在 localStorage，由本模块负责携带与续期，页面组件不直接接触令牌。

export interface User {
  id: number
  username: string
  role: 'teacher' | 'student'
  class_id: number
  class_name: string
  display_name: string
}

export interface Material {
  id: number
  title: string
  index_status: 'pending' | 'ready' | 'failed'
  index_error?: string
  owner_id: number
  created_at: string
}

/** 单篇材料详情：正文只在阅读时按 id 获取，不进入列表响应。 */
export interface MaterialDetail extends Material {
  files?: MaterialFile[]
  content: string
}

export interface Citation {
  vector_score?: number
  index: number
  material_id: number
  material_title: string
  chunk_id: number
  seq?: number
  char_start?: number
  char_end?: number
  snippet: string
}

/** 本次问答加载到的技能（进 SSE meta）。 */
export interface AskSkill {
  name: string
  enabled: boolean
  mode?: string
  tool_refs?: string[]
}

/** 本次工具调用状态（进 SSE meta，先于正文）。 */
export interface ToolCallEvent {
  tool_ref: string
  result: 'ok' | 'denied' | 'error'
  reason?: string
}

/** 教师配置的解题引导技能。 */
export interface Skill {
  id: number
  name: string
  kind: string
  enabled: boolean
  applies_when?: string
  instruction: string
  tool_refs: string[]
  version: number
  updated_at: string
}

/** MCP 工具服务登记（令牌只回布尔标记）。 */
export interface MCPServer {
  id: number
  name: string
  base_url: string
  token_configured: boolean
  connected: boolean
  last_error?: string
}

export interface MCPTool {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

/** 一条只增不改的工具调用记录。 */
export interface MCPCall {
  id: number
  tool_ref: string
  result: 'ok' | 'denied' | 'error'
  actor_name: string
  conversation_id?: string
  turn_id?: number
  round: number
  detail?: string
  created_at: string
}

/** 一条已归档的完整问答：回答与当时的引用清单都原样保存，不重新检索。 */
export interface Conversation {
  id: number
  question: string
  answer: string
  citations: Citation[]
  created_at: string
}

/** 提交接口返回的「号码牌」：202，只有任务标识与状态地址，不含索引结果。 */
export interface AcceptedTask {
  task_id: string
  material_id: number
  status: TaskState['status']
  status_url: string
}

/** 只读任务状态；result 不在这里返回，索引结果看材料列表的 index_status。 */
export interface TaskState {
  task_id: string
  material_id: number
  kind: 'upload' | 'reindex'
  status: 'pending' | 'running' | 'succeeded' | 'failed' | 'dead'
  attempts: number
  error?: string
  request_id?: string
  started_at?: string
  finished_at?: string
  created_at: string
}

interface TokenResponse {
  access_token: string
  refresh_token: string
  expires_in: number
  user: User
}

const ACCESS = 'cc_access'
const REFRESH = 'cc_refresh'
const USER = 'cc_user'

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS)
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH)
}

export function getCurrentUser(): User | null {
  try {
    const raw = localStorage.getItem(USER)
    if (!raw) return null
    return JSON.parse(raw) as User
  } catch {
    return null
  }
}

function saveSession(t: TokenResponse) {
  localStorage.setItem(ACCESS, t.access_token)
  localStorage.setItem(REFRESH, t.refresh_token)
  localStorage.setItem(USER, JSON.stringify(t.user))
}

export function clearSession() {
  localStorage.removeItem(ACCESS)
  localStorage.removeItem(REFRESH)
  localStorage.removeItem(USER)
}

// onUnauthorized 由 App 注入：续期彻底失败时回到登录页。
let onUnauthorized: (() => void) | null = null
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn
}

/** 登录：成功后保存双令牌。 */
export async function login(username: string, password: string): Promise<User> {
  const resp = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  if (!resp.ok) {
    const body = await resp.json().catch(() => null)
    throw new Error(body?.error?.message ?? '登录失败')
  }
  const data = (await resp.json()) as TokenResponse
  saveSession(data)
  return data.user
}

/** 登出：作废服务端的 refresh token，并清空本地会话。 */
export async function logout(): Promise<void> {
  const refresh = getRefreshToken()
  try {
    await fetch('/api/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refresh }),
    })
  } finally {
    clearSession()
  }
}

// 模块级互斥：并发请求同时遇到 401 时，只触发一次刷新（design D8）。
let refreshInFlight: Promise<boolean> | null = null

async function refreshToken(): Promise<boolean> {
  const refresh = getRefreshToken()
  if (!refresh) return false
  try {
    const resp = await fetch('/api/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refresh }),
    })
    if (!resp.ok) return false
    saveSession((await resp.json()) as TokenResponse)
    return true
  } catch {
    return false
  }
}

function ensureRefreshed(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = refreshToken().finally(() => {
      refreshInFlight = null
    })
  }
  return refreshInFlight
}

/** 带认证的请求：遇 401 自动续期并重放一次。 */
export async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const send = (token: string | null) => {
    const headers = new Headers(init.headers)
    // 只为字符串体补 JSON 头；FormData 必须让浏览器自己生成 multipart boundary（B01）。
    if (typeof init.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }
    if (token) headers.set('Authorization', `Bearer ${token}`)
    return fetch(path, { ...init, headers })
  }

  let resp = await send(getAccessToken())
  if (resp.status === 401) {
    const ok = await ensureRefreshed()
    if (!ok) {
      clearSession()
      onUnauthorized?.()
      return resp
    }
    resp = await send(getAccessToken())
  }
  return resp
}

export async function listMaterials(): Promise<Material[]> {
  const resp = await request('/api/materials')
  if (!resp.ok) throw new Error('获取材料列表失败')
  const data = (await resp.json()) as { materials: Material[] | null }
  return data.materials ?? []
}

/** 读取本班单篇材料；跨班或不存在时后端统一返回 404。 */
export async function getMaterial(id: number): Promise<MaterialDetail> {
  const resp = await request(`/api/materials/${id}`)
  if (!resp.ok) {
    const body = await resp.json().catch(() => null)
    throw new Error(body?.error?.message ?? '读取材料失败')
  }
  return (await resp.json()) as MaterialDetail
}

/** 读取本人本班的历史问答（后端默认 20 条、上限 50 条，按 id 倒序）。 */
export async function listConversations(limit = 20): Promise<Conversation[]> {
  const resp = await request(`/api/conversations?limit=${limit}`)
  if (!resp.ok) {
    const body = await resp.json().catch(() => null)
    throw new Error(body?.error?.message ?? '读取历史问答失败')
  }
  const data = (await resp.json()) as { items?: Conversation[] }
  return data.items ?? []
}

async function acceptedFrom(resp: Response, fallback: string): Promise<AcceptedTask> {
  if (resp.status !== 202) {
    const body = await resp.json().catch(() => null)
    throw new Error(body?.error?.message ?? `${fallback}（期望 202，实际 ${resp.status}）`)
  }
  const task = (await resp.json()) as AcceptedTask
  if (!task?.task_id || !task?.status_url) {
    throw new Error(`${fallback}：响应缺少任务标识`)
  }
  return task
}

export async function uploadText(title: string, content: string): Promise<AcceptedTask> {
  const resp = await request('/api/materials', {
    method: 'POST',
    body: JSON.stringify({ title, content }),
  })
  return acceptedFrom(resp, '上传失败')
}

export async function uploadFile(title: string, file: File): Promise<AcceptedTask> {
  const form = new FormData()
  form.append('title', title)
  form.append('file', file)
  // 上传走 multipart，不能带 Content-Type（由浏览器设置 boundary）。
  const resp = await request('/api/materials', { method: 'POST', body: form })
  return acceptedFrom(resp, '上传失败')
}

export async function reindex(id: number): Promise<AcceptedTask> {
  const resp = await request(`/api/materials/${id}/reindex`, { method: 'POST' })
  return acceptedFrom(resp, '重索引失败')
}

/** 只读查询任务状态；接口不触发执行，可以放心重复调用。 */
export async function getTask(taskID: string): Promise<TaskState> {
  const resp = await request(`/api/tasks/${taskID}`)
  if (!resp.ok) {
    const body = await resp.json().catch(() => null)
    throw new Error(body?.error?.message ?? '查询任务状态失败')
  }
  return (await resp.json()) as TaskState
}

const TERMINAL: TaskState['status'][] = ['succeeded', 'failed', 'dead']

/** 轮询到任务终态；超时抛错而不是假装成功。 */
export async function waitForTask(
  taskID: string,
  { timeoutMs = 180_000, intervalMs = 500 }: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<TaskState> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const state = await getTask(taskID)
    if (TERMINAL.includes(state.status)) return state
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
  throw new Error('索引任务仍在进行中，请稍后刷新材料列表查看状态')
}

export interface AskHandlers {
  onMeta?: (citations: Citation[], noEvidence: boolean, skill?: AskSkill, toolCalls?: ToolCallEvent[]) => void
  /** 模型在首字前不可用，后端改用材料原文作答（design D3）。 */
  onDegraded?: (reason: string) => void
  onDelta?: (text: string) => void
  /** 完整回答归档后的记录 id；落库失败或未命中材料时为 null。 */
  onDone?: (conversationId: number | null) => void
  onError?: (message: string) => void
}

/**
 * 流式问答：用 fetch 读取 ReadableStream 并手工分帧解析 SSE。
 *
 * 注意：不复用 EventSource——它只支持 GET，而本接口是带鉴权头的 POST。
 * 返回的 AbortController 供调用方在组件卸载 / 用户中断时取消。
 */
export function streamAsk(question: string, handlers: AskHandlers, thread?: { id: number; key: string }): AbortController {
  const controller = new AbortController()

  ;(async () => {
    let resp: Response
    try {
      resp = await request(thread ? `/api/threads/${thread.id}/messages` : '/api/ask', {
        method: 'POST',
        body: JSON.stringify(thread ? { question, client_message_id: thread.key } : { question }),
        signal: controller.signal,
      })
    } catch (e) {
      if ((e as Error).name !== 'AbortError') handlers.onError?.('请求失败')
      return
    }
    if (!resp.ok) {
      const body = await resp.json().catch(() => null)
      handlers.onError?.(body?.error?.message ?? '问答失败')
      return
    }
    if (!resp.body) {
      handlers.onError?.('当前浏览器不支持流式响应')
      return
    }

    const reader = resp.body.getReader()
    const decoder = new TextDecoder('utf-8')
    let buffer = ''
    let eventName = ''
    let dataLines: string[] = []
    // settled 表示本次流已经以 done 或 error 收尾；
    // 连接在两者之前结束，一律按中断处理，不能把半截回答当完整（design D3）。
    let settled = false

    const fail = (message: string) => {
      if (settled) return
      settled = true
      handlers.onError?.(message)
    }

    const dispatch = () => {
      if (!eventName || dataLines.length === 0) {
        eventName = ''
        dataLines = []
        return
      }
      const data = dataLines.join('\n')
      try {
        if (eventName === 'meta') {
          const m = JSON.parse(data) as {
            citations: Citation[]; no_evidence: boolean
            skill?: AskSkill; tool_calls?: ToolCallEvent[]
          }
          handlers.onMeta?.(m.citations ?? [], m.no_evidence, m.skill, m.tool_calls ?? [])
        } else if (eventName === 'degraded') {
          const d = JSON.parse(data) as { reason?: string }
          handlers.onDegraded?.(d.reason ?? 'upstream_error')
        } else if (eventName === 'delta') {
          const d = JSON.parse(data) as { text: string }
          if (d.text) handlers.onDelta?.(d.text)
        } else if (eventName === 'error') {
          const d = JSON.parse(data) as { code?: string; message?: string }
          fail(d.message || '生成中断，请重试')
        } else if (eventName === 'done') {
          if (!settled) {
            settled = true
            const d = JSON.parse(data) as { conversation_id?: number | null }
            handlers.onDone?.(typeof d.conversation_id === 'number' ? d.conversation_id : null)
          }
        }
      } catch {
        /* 忽略无法解析的帧 */
      }
      eventName = ''
      dataLines = []
    }

    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let idx: number
        while ((idx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, idx).replace(/\r$/, '')
          buffer = buffer.slice(idx + 1)
          if (line === '') {
            dispatch()
          } else if (line.startsWith('event:')) {
            eventName = line.slice(6).trim()
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).replace(/^ /, ''))
          }
        }
      }
      dispatch()
      // 流结束却没有 done/error：上游被截断或代理提前关闭。
      fail('连接中断，请重试')
    } catch (e) {
      if ((e as Error).name !== 'AbortError') fail('连接中断，请重试')
    }
  })()

  return controller
}

// --- 解题引导技能（教师配置，spec SK1）---

export async function listSkills(): Promise<Skill[]> {
  const resp = await request('/api/skills')
  if (!resp.ok) throw new Error('获取技能列表失败')
  const data = (await resp.json()) as { items?: Skill[] }
  return data.items ?? []
}

export async function saveSkill(input: {
  id?: number
  name: string
  kind?: string
  enabled: boolean
  applies_when?: string
  instruction: string
  tool_refs: string[]
}): Promise<Skill> {
  const resp = await request('/api/skills', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  if (!resp.ok) {
    const body = await resp.json().catch(() => null)
    throw new Error(body?.error?.message ?? '保存技能失败')
  }
  return (await resp.json()) as Skill
}

export async function deleteSkill(id: number): Promise<void> {
  const resp = await request(`/api/skills/${id}`, { method: 'DELETE' })
  if (!resp.ok) {
    const body = await resp.json().catch(() => null)
    throw new Error(body?.error?.message ?? '删除技能失败')
  }
}

// --- MCP 工具服务（教师管理，spec MC2/MC4）---

export async function listMCPServers(): Promise<MCPServer[]> {
  const resp = await request('/api/mcp/servers')
  if (!resp.ok) throw new Error('获取工具服务列表失败')
  const data = (await resp.json()) as { items?: MCPServer[] }
  return data.items ?? []
}

export async function saveMCPServer(input: {
  name: string
  base_url: string
  auth_token?: string
}): Promise<MCPServer> {
  const resp = await request('/api/mcp/servers', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  if (!resp.ok) {
    const body = await resp.json().catch(() => null)
    throw new Error(body?.error?.message ?? '登记工具服务失败')
  }
  return (await resp.json()) as MCPServer
}

export async function connectMCPServer(id: number): Promise<{ connected: boolean; tools: MCPTool[] }> {
  const resp = await request(`/api/mcp/servers/${id}/connect`, { method: 'POST' })
  if (!resp.ok) {
    const body = await resp.json().catch(() => null)
    throw new Error(body?.error?.message ?? '连接失败')
  }
  return (await resp.json()) as { connected: boolean; tools: MCPTool[] }
}

export async function disconnectMCPServer(id: number): Promise<void> {
  const resp = await request(`/api/mcp/servers/${id}/disconnect`, { method: 'POST' })
  if (!resp.ok) {
    const body = await resp.json().catch(() => null)
    throw new Error(body?.error?.message ?? '断开失败')
  }
}

export async function deleteMCPServer(id: number): Promise<void> {
  const resp = await request(`/api/mcp/servers/${id}`, { method: 'DELETE' })
  if (!resp.ok) {
    const body = await resp.json().catch(() => null)
    throw new Error(body?.error?.message ?? '删除工具服务失败')
  }
}

export async function listMCPTools(id: number): Promise<MCPTool[]> {
  const resp = await request(`/api/mcp/servers/${id}/tools`)
  if (!resp.ok) throw new Error('获取工具清单失败')
  const data = (await resp.json()) as { items?: MCPTool[] }
  return data.items ?? []
}

export async function listMCPCalls(limit = 20): Promise<MCPCall[]> {
  const resp = await request(`/api/mcp/calls?limit=${limit}`)
  if (!resp.ok) throw new Error('获取调用记录失败')
  const data = (await resp.json()) as { items?: MCPCall[] }
  return data.items ?? []
}

export interface Practice { id: number; material_id: number; char_start: number; excerpt: string; question: string; rubric?: string; deadline: string }
export interface Submission { id: number; practice_id: number; student: string; answer: string; score: number | null; teacher_score: number | null; machine_score: number | null; evidence: string; concept: string; correction: string; status: string; version: number; task_id: string }
export interface MaterialFile { id: number; name: string; media_type: string; sha256: string }
export interface Agent { id: number; name: string; enabled?: boolean; role_prompt?: string; material_ids?: number[]; skill_ids?: number[] }
export interface Thread { id: number; agent_id: number; agent_name: string; title: string; enabled: boolean }
export interface ThreadTurn {
  id: number; question: string; answer: string
  meta: { citations: Citation[]; no_evidence: boolean; degraded?: boolean; skill?: AskSkill; tool_calls?: ToolCallEvent[] }
}
export async function jsonAPI<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await request(path, init)
  const data = await resp.json()
  if (!resp.ok) throw new Error(data?.error?.message ?? '请求失败，请重试')
  return data as T
}
export async function searchMaterials(query: string, mode: string) {
  return (await jsonAPI<{ hits: Citation[] }>('/api/materials/search', { method: 'POST', body: JSON.stringify({ query, mode }) })).hits
}
export async function downloadOriginal(material: number, file: MaterialFile) {
  const resp = await request(`/api/materials/${material}/files/${file.id}/download`)
  if (!resp.ok) throw new Error('下载失败，请重试')
  const url = URL.createObjectURL(await resp.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export async function listAgents() { return (await jsonAPI<{ items: Agent[] }>('/api/agents')).items }
export async function saveAgent(id: number, input: Omit<Agent, 'id'>) {
  return jsonAPI<Agent>(id ? `/api/agents/${id}` : '/api/agents', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(input) })
}
export async function listThreads(before = 0) { return (await jsonAPI<{ items: Thread[] }>(before ? `/api/threads?before=${before}` : '/api/threads')).items }
export async function createThread(agent_id: number) { return jsonAPI<Thread>('/api/threads', { method: 'POST', body: JSON.stringify({ agent_id }) }) }
export async function threadMessages(id: number, before = 0) {
  return jsonAPI<{ thread: Thread; items: ThreadTurn[] }>(`/api/threads/${id}/messages${before ? '?before=' + before : ''}`)
}

// --- 教师运行观测（真实审计与请求窗口，无示例数据）---
export interface Observability {
  series?: Array<{ hour:string; kind:string; calls:number }>
  skills: Array<{ skill_name: string; calls: number; errors: number; usage_count: number; error_rate: number }>
  requests: Array<{ route: string; calls: number; errors: number; p95_ms: number }>
  queue_depth: number
  generated_at: string
}

export async function getObservability(): Promise<Observability> {
  const resp = await request('/api/observability')
  if (!resp.ok) {
    const body = await resp.json().catch(() => null)
    throw new Error(body?.error?.message ?? '读取运行观测失败')
  }
  const data = (await resp.json()) as Observability
  return { ...data, skills: data.skills ?? [], requests: data.requests ?? [] }
}
