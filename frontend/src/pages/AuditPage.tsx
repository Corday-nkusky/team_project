import { useEffect, useState, type FormEvent } from 'react'
import { jsonAPI } from '../api'
interface EventRow {
  id: number
  actor_id: number | null
  actor_name: string
  action: string
  result: string
  object_type: string
  object_id: string
  created_at: string
  detail: string
  skill_name: string
}
export default function AuditPage() {
  const [rows, setRows] = useState<EventRow[]>([]),
    [filter, setFilter] = useState(''),
    [error, setError] = useState('')
  const [revision, setRevision] = useState(0), [loading,setLoading] = useState(true)
  useEffect(() => {
    let live = true
    setLoading(true)
    jsonAPI<{ items: EventRow[] }>('/api/audit?limit=100&' + filter)
      .then((v) => {
        if (live) {
          setRows(v.items)
          setError('')
        }
      })
      .catch((e) => {
        if (live) setError(e.message)
      })
      .finally(() => { if(live) setLoading(false) })
    return () => {
      live = false
    }
  }, [filter,revision])
  function apply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget),
      q = new URLSearchParams()
    for (const name of ['actor_id', 'from', 'to']) {
      const raw = String(form.get(name) || '')
      if (raw)
        q.set(name, name === 'actor_id' ? raw : new Date(raw).toISOString())
    }
    setFilter(q.toString())
  }
  return (
    <section className="obs-card">
      <form className="qa-row" onSubmit={apply}>
        <label>
          成员编号
          <input type="number" min="1" name="actor_id" />
        </label>
        <label>
          开始时间
          <input type="datetime-local" name="from" />
        </label>
        <label>
          结束时间
          <input type="datetime-local" name="to" />
        </label>
        <button>筛选日志</button>
      </form>
      {loading && <p role="status">正在读取审计记录…</p>}
      {error && <p role="alert">{error} <button onClick={() => setRevision(v => v + 1)}>重新读取</button></p>}
      <div className="audit-table">
        <table>
          <thead>
            <tr>
              {['时间', '操作人', '动作', '对象', '结果', '技能／详情'].map(
                (h) => (
                  <th key={h}>{h}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id}>
                <td>{new Date(e.created_at).toLocaleString()}</td>
                <td>
                  {e.actor_name} #{e.actor_id ?? '—'}
                </td>
                <td>{e.action}</td>
                <td>
                  {e.object_type} {e.object_id}
                </td>
                <td>{e.result}</td>
                <td>{[e.skill_name, e.detail].filter(Boolean).join(' · ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!loading && !error && !rows.length && <p>该条件下暂无操作记录。</p>}
    </section>
  )
}
