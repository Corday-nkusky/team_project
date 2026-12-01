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
  return (
    <div className="skills-grid qa-workspace">
      <section className="skills-list">
        <h2>本班助手</h2>
        {loading && <p role="status">正在读取配置…</p>}
        {!loading && !agents.length && !error && (
          <p>还没有助手。填写配置即可创建第一个助手。</p>
        )}
        {agents.map((a) => (
          <button
            key={a.id}
            className="qa-choice"
            aria-pressed={a.id === draft.id}
            onClick={() => {
              setDraft(a)
              setNotice('')
            }}
          >
            {a.name}
            <small>{a.enabled ? '已启用' : '已停用'}</small>
          </button>
        ))}
        <button
          className="ghost"
          onClick={() => {
            setDraft(blank())
            setNotice('')
          }}
        >
          新建助手
        </button>
        {error && (
          <p role="alert">
            {error}{' '}
            <button className="ghost" onClick={() => void load()}>
              重新读取
            </button>
          </p>
        )}
      </section>
      <form className="skills-form" onSubmit={save}>
        <h2>{draft.id ? '编辑助手' : '创建助手'}</h2>
        <label>
          助手名称
          <input
            required
            maxLength={64}
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </label>
        <label>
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
        <fieldset>
          <legend>可查的讲义</legend>
          {!materials.length && <p>可先到教学材料页上传讲义。</p>}
          {materials.map((m) => (
            <label className="inline" key={m.id}>
              <input
                type="checkbox"
                checked={draft.material_ids?.includes(m.id) ?? false}
                onChange={() => toggle('material_ids', m.id)}
              />
              {m.title}
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>可用的技能</legend>
          {!skills.length && <p>可在技能与工具页添加技能。</p>}
          {skills.map((s) => (
            <label className="inline" key={s.id}>
              <input
                type="checkbox"
                checked={draft.skill_ids?.includes(s.id) ?? false}
                onChange={() => toggle('skill_ids', s.id)}
              />
              {s.name}
              {!s.enabled && '（已停用）'}
            </label>
          ))}
        </fieldset>
        <label className="inline">
          <input
            type="checkbox"
            checked={!!draft.enabled}
            onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
          />
          启用助手
        </label>
        <button
          className="primary"
          disabled={loading || busy || !draft.name.trim()}
        >
          {busy ? '保存中…' : '保存助手'}
        </button>
        {notice && <p role="status">{notice}</p>}
      </form>
    </div>
  )
}
