import { useEffect, useState, type FormEvent } from 'react'
import {
  listAgents,
  listMaterials,
  listSkills,
  saveAgent,
  type Agent,
  type Material,
  type Skill,
} from '../api'
import './agents.css'

const blank = (): Agent => ({
  id: 0,
  name: '',
  role_prompt: '',
  enabled: true,
  material_ids: [],
  skill_ids: [],
})

export default function AgentsPage() {
  const [agents, setAgents] = useState<Agent[]>([])
  const [materials, setMaterials] = useState<Material[]>([])
  const [skills, setSkills] = useState<Skill[]>([])
  const [draft, setDraft] = useState<Agent>(blank)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  async function load() {
    setLoading(true)
    setError('')
    try {
      const [a, m, s] = await Promise.all([
        listAgents(),
        listMaterials(),
        listSkills(),
      ])
      setAgents(a)
      setMaterials(m)
      setSkills(s)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void load()
  }, [])
  function toggle(key: 'material_ids' | 'skill_ids', id: number) {
    setDraft((prev) => {
      const ids = prev[key] ?? []
      return {
        ...prev,
        [key]: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id],
      }
    })
  }
  async function save(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { id, ...fields } = draft
      const agent = await saveAgent(id, fields)
      setDraft(agent)
      setNotice('配置已保存')
      await load()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const groups = [
    { key: 'material_ids', title: '可查的讲义', empty: '可先到教学材料页上传讲义。',
      items: materials.map(m => ({ id: m.id, name: m.title })), selected: new Set(draft.material_ids) },
    { key: 'skill_ids', title: '可用的技能', empty: '可在技能与工具页添加技能。',
      items: skills.map(s => ({ id: s.id, name: s.name + (s.enabled ? '' : '（已停用）') })), selected: new Set(draft.skill_ids) },
  ] as const

  return (
    <div className="agent-config">
      <section className="agent-directory" aria-labelledby="agent-directory-title">
        <header className="agent-heading">
          <h2 id="agent-directory-title">本班助手</h2>
          <button type="button" className="ghost" disabled={busy} onClick={() => {
            setDraft(blank())
            setNotice('')
          }}>新建助手</button>
        </header>
        {loading && <p role="status">正在读取配置…</p>}
        {!loading && !agents.length && !error && (
          <p>还没有助手。填写配置即可创建第一个助手。</p>
        )}
        <div className="agent-directory-list">{agents.map((a) => (
          <button
            key={a.id}
            type="button"
            className="agent-item"
            disabled={busy}
            aria-pressed={a.id === draft.id}
            onClick={() => {
              setDraft(a)
              setNotice('')
            }}
          >
            <strong>{a.name}</strong>
            <small className={a.enabled ? 'agent-on' : undefined}>{a.enabled ? '已启用' : '已停用'}</small>
          </button>
        ))}</div>
        {error && (
          <p role="alert">
            {error}{' '}
            <button className="ghost" onClick={() => void load()}>
              重新读取
            </button>
          </p>
        )}
      </section>
      <form className="agent-editor" onSubmit={save} aria-labelledby="agent-editor-title">
        <header className="agent-heading"><h2 id="agent-editor-title">{draft.id ? '编辑助手' : '创建助手'}</h2></header>
        <label className="agent-field">
          助手名称
          <input
            type="text"
            required
            maxLength={64}
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </label>
        <label className="agent-field">
          角色提示词
          <textarea
            rows={3}
            maxLength={4000}
            value={draft.role_prompt ?? ''}
            placeholder="留空使用默认课程助教角色"
            onChange={(e) =>
              setDraft({ ...draft, role_prompt: e.target.value })
            }
          />
        </label>
        <div className="agent-bindings">
          {groups.map(group => (
            <fieldset className="agent-group" key={group.key}>
              <legend>{group.title}</legend>
              <div className="agent-options">
                {!group.items.length && <p>{loading ? '读取中…' : error ? '暂未读取到选项。' : group.empty}</p>}
                {group.items.map(item => (
                  <label className="agent-check" key={item.id}>
                    <input type="checkbox" checked={group.selected.has(item.id)} onChange={() => toggle(group.key, item.id)} />
                    <span>{item.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
        <footer className="agent-footer">
        <label className="agent-check">
          <input
            type="checkbox"
            checked={!!draft.enabled}
            onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
          />
          <span>启用助手</span>
        </label>
        <button
          className="primary"
          disabled={loading || busy || !draft.name.trim()}
        >
          {busy ? '保存中…' : '保存助手'}
        </button>
        </footer>
        {notice && <p role="status" className="agent-notice">{notice}</p>}
      </form>
    </div>
  )
}
