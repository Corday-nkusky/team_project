import { useCallback, useEffect, useRef, useState } from 'react'
import {
  createThread,
  listAgents,
  listThreads,
  streamAsk,
  threadMessages,
  type Agent,
  type Citation,
  type Thread,
  type ThreadTurn,
  type User,
} from '../api'
import MaterialReader, {
  type MaterialReaderHandle,
} from '../components/MaterialReader'
import './assistant.css'

export default function ThreadsPage({ user }: { user: User }) {
  const storage = `campusclaw:thread:${user.class_id}:${user.id}`
  const [agents, setAgents] = useState<Agent[]>([])
  const [agent, setAgent] = useState(0)
  const [threads, setThreads] = useState<Thread[]>([])
  const [current, setCurrent] = useState<Thread | null>(null)
  const [turns, setTurns] = useState<ThreadTurn[]>([])
  const [moreThreads, setMoreThreads] = useState(false)
  const [moreTurns, setMoreTurns] = useState(false)
  const [question, setQuestion] = useState('')
  const [preview, setPreview] = useState<ThreadTurn | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const reader = useRef<MaterialReaderHandle>(null)
  const controller = useRef<AbortController | null>(null)
  const version = useRef(0)
  const retry = useRef<{ id: number; question: string; key: string } | null>(
    null,
  )
  const open = useCallback(
    async (id: number) => {
      const token = ++version.current
      controller.current?.abort()
      controller.current = null
      setLoading(true)
      setError('')
      setPreview(null)
      setBusy(false)
      setQuestion('')
      setTurns([])
      setCurrent(null)
      try {
        const data = await threadMessages(id)
        if (version.current !== token) return
        setTurns(data.items)
        setMoreTurns(data.items.length === 50)
        setCurrent(data.thread)
        localStorage.setItem(storage, String(id))
      } catch (e) {
        if (version.current === token) setError((e as Error).message)
      } finally {
        if (version.current === token) setLoading(false)
      }
    },
    [storage],
  )
  const load = useCallback(async () => {
    const token = ++version.current
    setLoading(true)
    setError('')
    try {
      const [a, t] = await Promise.all([listAgents(), listThreads()])
      if (version.current !== token) return
      const enabled = a.filter((x) => x.enabled !== false)
      setAgents(enabled)
      setAgent(enabled[0]?.id ?? 0)
      setThreads(t)
      setMoreThreads(t.length === 50)
      const remembered = Number(localStorage.getItem(storage))
      const id = remembered || t[0]?.id
      if (id) await open(id)
    } catch (e) {
      if (version.current === token) setError((e as Error).message)
    } finally {
      if (version.current === token) setLoading(false)
    }
  }, [open, storage])
  useEffect(() => {
    void load()
    return () => {
      version.current++
      controller.current?.abort()
    }
  }, [load])
  async function create() {
    if (!agent || busy) return
    setBusy(true)
    setError('')
    try {
      const t = await createThread(agent)
      setThreads((prev) => [t, ...prev])
      await open(t.id)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function older(messages: boolean) {
    const token = version.current
    setError('')
    try {
      if (messages && current && turns.length) {
        const data = await threadMessages(current.id, turns[0].id)
        if (token !== version.current) return
        setTurns((prev) => [
          ...data.items.filter((x) => !prev.some((t) => t.id === x.id)),
          ...prev,
        ])
        setMoreTurns(data.items.length === 50)
      } else if (threads.length) {
        const data = await listThreads(threads[threads.length - 1].id)
        if (token !== version.current) return
        setThreads((prev) => [
          ...prev,
          ...data.filter((x) => !prev.some((t) => x.id === t.id)),
        ])
        setMoreThreads(data.length === 50)
      }
    } catch (e) {
      if (token === version.current) setError((e as Error).message)
    }
  }
  function send() {
    const q = question.trim()
    if (!current || !q || busy || !current.enabled) return
    const thread = current
    const token = ++version.current
    const last = retry.current
    const key =
      last?.id === thread.id && last.question === q
        ? last.key
        : Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) =>
            n.toString(16).padStart(8, '0'),
          ).join('')
    retry.current = { id: thread.id, question: q, key }
    setBusy(true)
    setError('')
    setPreview({
      id: 0,
      question: q,
      answer: '',
      meta: { citations: [], no_evidence: false },
    })
    const update = (fn: (t: ThreadTurn) => ThreadTurn) => {
      if (version.current === token) setPreview((v) => (v ? fn(v) : null))
    }
    controller.current = streamAsk(
      q,
      {
        onMeta: (citations, no_evidence, skill, tool_calls) =>
          update((t) => ({
            ...t,
            meta: { citations, no_evidence, skill, tool_calls },
          })),
        onDelta: (part) => update((t) => ({ ...t, answer: t.answer + part })),
        onDegraded: () =>
          update((t) => ({ ...t, meta: { ...t.meta, degraded: true } })),
        onError: (msg) => {
          if (version.current === token) {
            setError(msg)
            setBusy(false)
            setPreview(null)
          }
        },
        onDone: () => {
          if (version.current !== token) return
          retry.current = null
          void open(thread.id)
          setThreads((prev) =>
            prev.map((t) =>
              t.id === thread.id && !t.title ? { ...t, title: q } : t,
            ),
          )
        },
      },
      { id: thread.id, key },
    )
  }
  function openCitation(c: Citation, target: HTMLElement) {
    reader.current?.open(c.material_id, {
      title: c.material_title,
      snippet: c.snippet,
      charStart: c.char_start,
      charEnd: c.char_end,
      trigger: target,
    })
  }
  return (
    <div className="qa-workspace thread-layout">
      <aside className="skills-form">
        <label>
          本班助手
          <select
            value={agent}
            onChange={(e) => setAgent(Number(e.target.value))}
          >
            {!agents.length && <option value={0}>暂无已启用助手</option>}
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <button
          className="primary"
          disabled={!agent || busy || loading}
          onClick={() => void create()}
        >
          新建会话
        </button>
        {!loading && !agents.length && <p>请本班教师启用助手后重新读取。</p>}
        <h3>我的会话</h3>
        {threads.map((t) => (
          <button
            key={t.id}
            className="qa-choice"
            aria-pressed={current?.id === t.id}
            onClick={() => void open(t.id)}
          >
            {t.title || '新会话'}
            <small>{t.agent_name}</small>
          </button>
        ))}
        {moreThreads && (
          <button className="ghost" onClick={() => void older(false)}>
            更早的会话
          </button>
        )}
        <button className="ghost" disabled={busy} onClick={() => void load()}>
          重新读取
        </button>
      </aside>
      <section className="skills-form thread-messages">
        {error && <p role="alert">{error}</p>}
        {loading && <p role="status">正在读取会话…</p>}
        {!loading && !current && !error && <p>选择一位本班助手并新建会话。</p>}
        {current && (
          <>
            <h2>{current.agent_name}</h2>
            {moreTurns && (
              <button className="ghost" onClick={() => void older(true)}>
                更早的消息
              </button>
            )}
            {!turns.length && !preview && <p>输入第一个问题。</p>}
            {[...turns, ...(preview ? [preview] : [])].map((turn) => (
              <article key={turn.id} className="qa-turn">
                <h3>{turn.question}</h3>
                {turn.meta.no_evidence && (
                  <p className="qa-grounding">本轮未找到讲义依据</p>
                )}
                {turn.meta.degraded && (
                  <p className="qa-grounding">模型暂不可用</p>
                )}
                {turn.meta.tool_calls?.map((t, i) => (
                  <small key={i}>
                    {t.tool_ref} ·{' '}
                    {
                      { ok: '成功', denied: '被拒', error: '出错' }[t.result]
                    }{' '}
                  </small>
                ))}
                <p className="turn-answer">{turn.answer || '正在生成…'}</p>
                {turn.meta.citations.map((c) => (
                  <button
                    className="ghost"
                    key={c.index}
                    onClick={(e) => openCitation(c, e.currentTarget)}
                  >
                    [{c.index}] {c.material_title}
                  </button>
                ))}
              </article>
            ))}
            {current.enabled ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  send()
                }}
              >
                <label>
                  发送消息
                  <textarea
                    value={question}
                    maxLength={4000}
                    onChange={(e) => setQuestion(e.target.value)}
                    rows={3}
                    disabled={busy}
                  />
                </label>
                <button className="primary" disabled={!question.trim() || busy}>
                  发送
                </button>
                {busy && preview && (
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => {
                      version.current++
                      controller.current?.abort()
                      setBusy(false)
                      setPreview(null)
                      setError('已停止。可用原问题重试。')
                    }}
                  >
                    停止回答
                  </button>
                )}
              </form>
            ) : (
              <p role="status">此助手已停用，可选择其他助手新建会话。</p>
            )}
          </>
        )}
      </section>
      <MaterialReader ref={reader} />
    </div>
  )
}
