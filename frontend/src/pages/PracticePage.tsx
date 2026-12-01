import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  getMaterial,
  listMaterials,
  jsonAPI,
  type Material,
  type Practice,
  type Submission,
  type User,
} from '../api'
import MaterialReader, {
  type MaterialReaderHandle,
} from '../components/MaterialReader'

type Collection<T> = { items: T[] }
const statusText: Record<string, string> = {
  pending: '等待批改',
  running: '正在批改',
  succeeded: '初评完成',
  failed: '待教师评阅',
  skipped: '待教师评阅',
}

function PublishPractice({ onCreated }: { onCreated: (p: Practice) => void }) {
  const [materials, setMaterials] = useState<Material[]>([])
  const [source, setSource] = useState('')
  const sourceField = useRef<HTMLTextAreaElement>(null)
  const [id, setID] = useState(0)
  const [selected, select] = useState({ excerpt: '', char_start: 0 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    listMaterials()
      .then((m) => {
        if (live) setMaterials(m.filter((x) => x.index_status === 'ready'))
      })
      .catch((e) => {
        if (live) setError(e.message)
      })
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    let live = true
    setSource('')
    select({ excerpt: '', char_start: 0 })
    if (id)
      getMaterial(id)
        .then((m) => {
          if (live) setSource(m.content)
        })
        .catch((e) => {
          if (live) setError(e.message)
        })
    return () => {
      live = false
    }
  }, [id])
  function takeSelection() {
    const t = sourceField.current
    if (t && t.selectionEnd > t.selectionStart)
      select({
        excerpt: source.slice(t.selectionStart, t.selectionEnd),
        char_start: [...source.slice(0, t.selectionStart)].length,
      })
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget,
      data = new FormData(form)
    setBusy(true)
    setError('')
    try {
      const p = await jsonAPI<Practice>('/api/practices', {
        method: 'POST',
        body: JSON.stringify({
          material_id: id,
          ...selected,
          question: data.get('question'),
          rubric: data.get('rubric'),
          deadline: new Date(String(data.get('deadline'))).toISOString(),
        }),
      })
      form.reset()
      setID(0)
      onCreated(p)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="obs-card practice-compose">
      <summary>从讲义出题</summary>
      <form onSubmit={submit}>
        <label>
          出题讲义
          <select
            value={id}
            onChange={(e) => setID(Number(e.target.value))}
            required
          >
            <option value={0}>选择已就绪讲义</option>
            {materials.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>
        </label>
        {source && (
          <>
            <label>
              在原文中选中出题段落
              <textarea
                ref={sourceField}
                readOnly
                value={source}
                rows={6}
                onSelect={takeSelection}
                onMouseUp={takeSelection}
                onKeyUp={takeSelection}
              />
            </label>
            <button type="button" onClick={takeSelection}>
              使用所选原文
            </button>
          </>
        )}
        {selected.excerpt && <blockquote>{selected.excerpt}</blockquote>}
        <label>
          题目
          <textarea name="question" required maxLength={2000} />
        </label>
        <label>
          评分要点（仅教师可见）
          <textarea name="rubric" required maxLength={2000} />
        </label>
        <label>
          截止时间
          <input name="deadline" type="datetime-local" required />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={!selected.excerpt || busy}>
          {busy ? '发布中…' : '发布作业'}
        </button>
      </form>
    </details>
  )
}

function AnswerCard({
  s,
  teacher,
  refresh,
}: {
  s: Submission
  teacher: boolean
  refresh: () => void
}) {
  const [error, setError] = useState(''),
    [hint, setHint] = useState(''),
    [busy, setBusy] = useState(false)
  async function act(path: string, method: string, body?: object) {
    setBusy(true)
    setError('')
    try {
      const result = await jsonAPI<{ hint?: string; concept?: string }>(
        `/api/practice-submissions/${s.id}/${path}`,
        { method, body: body ? JSON.stringify(body) : undefined },
      )
      if (result.hint)
        setHint([result.concept, result.hint].filter(Boolean).join(' · '))
      refresh()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <article className="search-hit">
      <h3>
        {s.student} · {s.score === null ? '待评分' : s.score + ' / 10'}
      </h3>
      <p>{s.answer}</p>
      <small>
        {statusText[s.status] ?? s.status}
        {s.machine_score !== null && ` · 机器初评 ${s.machine_score}`}
        {s.teacher_score !== null && ` · 教师复核 ${s.teacher_score}`}
      </small>
      {s.evidence && <blockquote>{s.evidence}</blockquote>}
      {s.correction && (
        <p>
          <b>已提交订正</b>　{s.correction}
        </p>
      )}
      {teacher ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void act('score', 'PUT', {
              score: Number(new FormData(e.currentTarget).get('score')),
              version: s.version,
            })
          }}
        >
          <label>
            教师复核分
            <input
              required
              type="number"
              step="1"
              min="0"
              max="10"
              name="score"
              defaultValue={s.score ?? ''}
            />
          </label>
          <button disabled={busy}>保存复核分</button>
        </form>
      ) : (
        s.score !== null &&
        s.score < 10 && (
          <>
            <button disabled={busy} onClick={() => void act('hint', 'POST')}>
              查看错因提示
            </button>
            {hint && <p role="status">{hint}</p>}
            {!s.correction && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void act('correction', 'PUT', {
                    correction: new FormData(e.currentTarget).get('correction'),
                  })
                }}
              >
                <label>
                  我的订正
                  <textarea name="correction" required maxLength={8000} />
                </label>
                <button disabled={busy}>提交订正</button>
              </form>
            )}
          </>
        )
      )}
      {error && <p role="alert">{error}</p>}
    </article>
  )
}

export default function PracticePage({ user }: { user: User }) {
  const teacher = user.role === 'teacher'
  const [items, setItems] = useState<Practice[]>([]),
    [current, setCurrent] = useState<Practice | null>(null)
  const [subs, setSubs] = useState<Submission[]>([]),
    [wrongs, setWrongs] = useState<Submission[]>([])
  const [revision, change] = useState(0),
    [error, setError] = useState(''),
    [receipt, setReceipt] = useState(''),
    [busy, setBusy] = useState(false)
  const [loading,setLoading] = useState(true)
  const [olderItems,setOlderItems] = useState<Practice[]>([]), [more,setMore] = useState(false)
  async function loadOlder() {
    const loaded = olderItems.length ? olderItems : items
    const before = loaded[loaded.length-1]?.id
    if (!before) return
    try {
      const next = await jsonAPI<Collection<Practice>>('/api/practices?before='+before)
      setOlderItems(p => [...p,...next.items.filter(x => !p.some(y => y.id===x.id))])
      setMore(next.items.length===50)
    } catch(e) { setError((e as Error).message) }
  }
  const reader = useRef<MaterialReaderHandle>(null)
  const tick = () => change((x) => x + 1)
  const choose = (p: Practice) => {
    setSubs([])
    setCurrent(p)
    setReceipt('')
    setError('')
  }
  useEffect(() => {
    let live = true
    setLoading(true)
    async function load() {
      const list = await jsonAPI<Collection<Practice>>('/api/practices')
      if (live) {
        setItems(list.items)
        setOlderItems([]);setMore(list.items.length === 50)
        setCurrent((p) => p ?? list.items[0] ?? null)
      }
      if (!teacher) {
        const w = await jsonAPI<Collection<Submission>>(
          '/api/me/practice-submissions?needs_correction=true',
        )
        if (live) setWrongs(w.items)
      }
    }
    load().catch((e) => {
      if (live) setError(e.message)
    }).finally(() => { if (live) setLoading(false) })
    return () => {
      live = false
    }
  }, [teacher, revision])
  useEffect(() => {
    if (!current) return
    let live = true,
      timer = 0
    async function poll() {
      const list = await jsonAPI<Collection<Submission>>(
        `/api/practices/${current!.id}/submissions`,
      )
      if (!live) return
      setSubs(list.items)
      if (
        list.items.some((s) => s.status === 'pending' || s.status === 'running')
      )
        timer = window.setTimeout(() => {
          poll().catch(fail)
        }, 1500)
    }
    const fail = (e: Error) => {
      if (live) setError(e.message)
    }
    poll().catch(fail)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [current, revision])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!current) return
    const answer = new FormData(e.currentTarget).get('answer')
    setError('')
    setBusy(true)
    try {
      const out = await jsonAPI<{ task_id: string }>(
        `/api/practices/${current.id}/submissions`,
        { method: 'POST', body: JSON.stringify({ answer }) },
      )
      setReceipt('已受理 · ' + out.task_id)
      tick()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="qa-workspace practice-page">
      {teacher && (
        <PublishPractice
          onCreated={(p) => {
            choose(p)
            tick()
          }}
        />
      )}
      {error && <p role="alert">{error} <button onClick={() => {setError('');tick()}}>重新读取</button></p>}
      <div className="thread-layout">
        <aside className="obs-card">
          <h2>班级作业</h2>
          {loading && <p role="status">正在读取本班作业…</p>}
          {!loading && !error && items.length === 0 && <p>教师发布作业后会出现在这里。</p>}
          {[...items,...olderItems].map((p) => (
            <button
              className="qa-choice"
              key={p.id}
              aria-pressed={current?.id === p.id}
              onClick={() => choose(p)}
            >
              {p.question}
              <small>{new Date(p.deadline).toLocaleString()} 截止</small>
            </button>
          ))}
          {more && <button onClick={() => void loadOlder()}>更早的作业</button>}
          {!teacher && wrongs.length > 0 && (
            <>
              <h3>我的错题</h3>
              {wrongs.map((s) => (
                <button
                  className="qa-choice"
                  key={s.id}
                  onClick={async () => {
                    try {
                      choose(
                        await jsonAPI<Practice>(
                          `/api/practices/${s.practice_id}`,
                        ),
                      )
                    } catch (e) {
                      setError((e as Error).message)
                    }
                  }}
                >
                  作业 #{s.practice_id} · {s.score} 分 ·{' '}
                  {s.correction ? '已订正' : '待订正'}
                </button>
              ))}
            </>
          )}
        </aside>
        {current && (
          <section className="obs-card">
            <h2>{current.question}</h2>
            <p>截止时间　{new Date(current.deadline).toLocaleString()}</p>
            <blockquote>{current.excerpt}</blockquote>
            <button
              onClick={(e) =>
                reader.current?.open(current.material_id, {
                  snippet: current.excerpt,
                  charStart: current.char_start,
                  charEnd: current.char_start + [...current.excerpt].length,
                  trigger: e.currentTarget,
                })
              }
            >
              回看出题原文
            </button>
            {teacher && <p>评分要点　{current.rubric}</p>}
            {!teacher &&
              !subs.length &&
              new Date(current.deadline) > new Date() && (
                <form key={current.id} onSubmit={submit}>
                  <label>
                    我的作答
                    <textarea name="answer" required maxLength={8000} />
                  </label>
                  <button className="primary" disabled={busy}>
                    提交作业
                  </button>
                </form>
              )}
            {receipt && <p role="status">{receipt}</p>}
            <h3>{teacher ? '已交答卷' : '我的答卷'}</h3>
            {subs.map((s) => (
              <AnswerCard key={s.id} s={s} teacher={teacher} refresh={tick} />
            ))}
            {!subs.length && <p>暂无提交。</p>}
          </section>
        )}
      </div>
      <MaterialReader ref={reader} />
    </div>
  )
}
