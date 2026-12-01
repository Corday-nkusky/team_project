import { useEffect, useState } from 'react'
import {
  listAgents,
  listMaterials,
  jsonAPI,
  type Practice,
  type User,
} from '../api'
export type Tab =
  | 'home'
  | 'practices'
  | 'audit'
  | 'threads'
  | 'agents'
  | 'ask'
  | 'materials'
  | 'skills'
  | 'observability'

export default function HomePage({
  user,
  open,
}: {
  user: User
  open: (tab: Tab) => void
}) {
  const [summary, setSummary] = useState<string[]>([]),
    [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let live = true
    setError('')
    Promise.all([
      listMaterials(),
      listAgents(),
      jsonAPI<{ items: Practice[] }>('/api/practices'),
    ])
      .then(([ms, as, ps]) => {
        if (live)
          setSummary([
            ms[0]?.title || '暂无讲义',
            as[0]?.name || '暂无助手',
            ps.items[0]?.question || '暂无作业',
          ])
      })
      .catch((e) => {
        if (live) setError(e.message)
      })
    return () => {
      live = false
    }
  }, [reload])
  const cards: [Tab, string, string][] = [
    ['materials', '教学材料', summary[0]],
    ['threads', '助手会话', summary[1]],
    ['practices', '班级作业', summary[2]],
  ]
  if (user.role === 'teacher')
    cards.push(
      ['agents', '助手配置', '设置角色与讲义'],
      ['skills', '技能与工具', '设置技能并连接 MCP'],
      ['audit', '操作审计', '按成员与时间查询'],
    )
  return (
    <section className="home-cards">
      {error && <p role="alert">{error} <button onClick={() => setReload(v => v + 1)}>重新读取</button></p>}
      {cards.map(([tab, title, latest]) => (
        <button key={tab} onClick={() => open(tab)} className="obs-card">
          <h2>{title}</h2>
          <p>{latest || '读取中…'}</p>
        </button>
      ))}
    </section>
  )
}
