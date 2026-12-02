import { useEffect, useState } from 'react'
import Icon, { type IconName } from '../components/Icon'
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

const teacherTools: { tab: Tab; icon: IconName; title: string; description: string }[] = [
  { tab: 'agents', icon: 'user', title: '助手配置', description: '设置角色与讲义' },
  { tab: 'skills', icon: 'spark', title: '技能与工具', description: '设置技能并连接 MCP' },
  { tab: 'audit', icon: 'shield', title: '操作审计', description: '按成员与时间查询' },
]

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
  const pending = error ? '暂时无法读取' : '读取中…'
  const materialTitle = summary[0] || pending
  const divider = materialTitle.indexOf(' · ')
  return (
    <section className="home-cards class-desk">
      {error && <p role="alert" className="desk-error">{error} <button className="ghost" onClick={() => setReload(v => v + 1)}>重新读取</button></p>}
      <div className="desk-spread">
        <button className="desk-cover" onClick={() => open('materials')}>
          <span className="print-only cover-fan" aria-hidden="true" />
          <span className="cover-art" aria-hidden="true" />
          <span className="print-only portrait-credit" aria-hidden="true">西行寺幽幽子　绘／alphes</span>
          <span className="cover-copy">
            <span className="desk-kicker"><Icon name="materials" size={17} /> 教学材料</span>
            <span className="cover-title" title={materialTitle}>{divider < 0 ? materialTitle : <>
              {materialTitle.slice(0, divider)}
              <span className="cover-subtitle"><span className="cover-separator"> · </span>{materialTitle.slice(divider + 3)}</span>
            </>}</span>
            <span className="cover-action">查看教学材料 <Icon name="arrow" size={18} /></span>
          </span>
        </button>
        <div className="desk-activities">
          <h2><span className="print-only contents-title" aria-hidden="true">目次</span>班级活动</h2>
          <button className="desk-entry" onClick={() => open('threads')}>
            <Icon name="quote" size={23} /><span><strong>助手会话</strong><small>{summary[1] || pending}</small></span><Icon name="arrow" size={19} />
          </button>
          <button className="desk-entry" onClick={() => open('practices')}>
            <Icon name="file" size={23} /><span><strong>班级作业</strong><small>{summary[2] || pending}</small></span><Icon name="arrow" size={19} />
          </button>
        </div>
      </div>
      {user.role === 'teacher' && <section className="desk-management">
        <h2>教学管理</h2>
        <div className="desk-tools">{teacherTools.map(tool =>
          <button key={tool.tab} className="desk-tool" onClick={() => open(tool.tab)}>
            <Icon name={tool.icon} /><span><strong>{tool.title}</strong><small>{tool.description}</small></span><Icon name="arrow" size={17} />
          </button>
        )}</div>
      </section>}
    </section>
  )
}
