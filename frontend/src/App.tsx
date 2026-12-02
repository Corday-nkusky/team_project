import { useEffect, useState } from 'react'
import { clearSession, getCurrentUser, logout, setUnauthorizedHandler, type User } from './api'
import Icon, { type IconName } from './components/Icon'
import ThemeSettings from './components/ThemeSettings'
import LoginPage from './pages/LoginPage'
import MaterialsPage from './pages/MaterialsPage'
import ThreadsPage from './pages/ThreadsPage'
import AgentsPage from './pages/AgentsPage'
import AskPage from './pages/AskPage'
import SkillsPage from './pages/SkillsPage'
import ObservabilityPage from './pages/ObservabilityPage'

import HomePage, { type Tab } from './pages/HomePage'
import PracticePage from './pages/PracticePage'
import AuditPage from './pages/AuditPage'

const NAV: Array<{ id: Tab; label: string; icon: IconName }> = [
  { id: 'home', label: '班级主页', icon: 'class' },
  { id: 'materials', label: '教学材料', icon: 'materials' },
  { id: 'ask', label: '提问问答', icon: 'ask' },
  { id: 'threads', label: '助手会话', icon: 'ask' },
  { id: 'practices', label: '班级作业', icon: 'materials' },
  { id: 'agents', label: '助手配置', icon: 'shield' },
  { id: 'skills', label: '技能与工具', icon: 'shield' },
  { id: 'audit', label: '操作审计', icon: 'clock' },
  { id: 'observability', label: '运行观测', icon: 'clock' },
]

export default function App() {
  const [user, setUser] = useState<User | null>(() => getCurrentUser())
  const [tab, setTab] = useState<Tab>(() => NAV.find(t => '#' + t.id === window.location.hash)?.id ?? 'home')
  const [loggingOut, setLoggingOut] = useState(false)

  // 续期彻底失败时回到登录页。
  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null))
  }, [])

  const open = (id: Tab) => { setTab(id); window.history.replaceState(null, '', window.location.pathname + window.location.search + '#' + id) }
  if (!user) {
    return <LoginPage onSignedIn={setUser} />
  }

  const handleLogout = async () => {
    if (loggingOut) return
    setLoggingOut(true)
    try {
      await logout()
    } catch {
      // 网络失败也允许本地退出；远端 refresh 已失效或将在到期后失效。
    } finally {
      clearSession()
      setUser(null)
      open('home')
      setLoggingOut(false)
    }
  }

  // 技能、工具与运行观测是教师功能，学生不显示入口。
  const nav = NAV.filter((item) => (item.id !== 'audit' && item.id !== 'agents' && item.id !== 'skills' && item.id !== 'observability') || user.role === 'teacher')
  const activeTab: Tab = (tab === 'audit' || tab === 'agents' || tab === 'skills' || tab === 'observability') && user.role !== 'teacher' ? 'ask' : tab
  const heading = {
    home: ['', user.class_name + ' · 班级主页', user.role === 'teacher' ? '管理讲义、助手与班级作业。' : '查找讲义、向助手提问，或继续完成作业。'],
    practices: ['', '班级作业', user.role === 'teacher' ? '从讲义出题，查看提交并复核成绩。' : '回看原文，完成作答与订正。'],
    audit: ['', '操作审计', '查看本班成员的操作、时间和结果。'],
    threads: ['', '助手会话', '选择本班助手，围绕同一问题连续追问。'],
    agents: ['', '助手配置', '设置角色、讲义范围和可用技能。'],
    ask: ['GROUNDED Q&A', '从班级资料里，找到答案', '每一个回答都有材料依据，每一处引用都能回看。'],
    materials: ['CLASS LIBRARY', '班级材料，有序沉淀', '上传、索引与检索，都严格限定在当前班级。'],
    skills: ['AI CAPABILITIES', '技能与 MCP 工具', '配置解题引导与工具服务，所有操作按班级隔离。'],
    observability: ['OPERATIONS', '运行观测，有据可查', '技能调用、错误率、接口时延与队列深度都来自真实运行记录。'],
  }[activeTab]
  const initial = [...user.display_name][0] ?? '用'

  return (
    <div className="workspace">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark"><Icon name="logo" size={27} /></span>
          <span className="brand-copy">
            <strong>CampusClaw</strong>
            <span>班级知识工作台</span>
          </span>
        </div>

        <nav className="main-nav" aria-label="主导航">
          {nav.map((item) => (
            <button
              key={item.id}
              className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => open(item.id)}
              aria-current={activeTab === item.id ? 'page' : undefined}
            >
              <Icon name={item.icon} size={20} />
              <span>{item.label}</span>
              <span className="nav-indicator" />
            </button>
          ))}
        </nav>

        <div className="sidebar-user">
          <ThemeSettings />
          <div className="user-summary">
            <span className="avatar">{initial}</span>
            <span className="user-meta">
              <strong>{user.display_name}</strong>
              <span>{user.class_name}</span>
            </span>
          </div>
          <button className="logout-button" onClick={handleLogout} disabled={loggingOut}>
            <Icon name="logout" size={18} />
            <span>{loggingOut ? '正在退出…' : '退出登录'}</span>
          </button>
        </div>
      </aside>

      <main className="workspace-main" data-section={activeTab}>
        <header className="workspace-header">
          <div className="page-heading">
            <span className="eyebrow">{heading[0]}</span>
            <h1>{activeTab === 'home' ? <>
              <span className="standard-home-title">{heading[1]}</span>
              <span className="print-only journal-title">白玉楼学事帖</span>
              <span className="print-only chapter-seal">班级主页</span>
            </> : heading[1]}</h1>
            <p>{heading[2]}</p>
          </div>
          <div className="header-context">
            <span className="class-pill"><Icon name="class" size={17} />{user.class_name}</span>
            <span className="badge">{user.role === 'teacher' ? '教师' : '学生'}</span>
          </div>
        </header>

        <div className="page-content">
          {activeTab === 'home' && <HomePage user={user} open={open} />}
          {activeTab === 'practices' && <PracticePage user={user} />}
          {activeTab === 'audit' && <AuditPage />}
          {activeTab === 'ask' && <AskPage />}
          {activeTab === 'agents' && <AgentsPage />}
          {activeTab === 'threads' && <ThreadsPage key={user.id} user={user} />}
          {activeTab === 'materials' && <MaterialsPage user={user} />}
          {activeTab === 'skills' && <SkillsPage />}
          {activeTab === 'observability' && <ObservabilityPage />}
        </div>
      </main>
    </div>
  )
}
