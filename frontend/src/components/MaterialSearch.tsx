import { useState, type FormEvent } from 'react'
import { searchMaterials, type Citation } from '../api'

export default function MaterialSearch({
  onOpen,
}: {
  onOpen: (hit: Citation, trigger: HTMLElement) => void
}) {
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState('hybrid')
  const [hits, setHits] = useState<Citation[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function search(event: FormEvent) {
    event.preventDefault()
    if (!query.trim() || busy) return
    setBusy(true)
    setError('')
    setHits(null)
    try {
      setHits(await searchMaterials(query.trim(), mode))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="lecture-search" aria-label="检索讲义">
      <form className="qa-row" onSubmit={search}>
        <label>
          检索讲义
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={4000}
            placeholder="输入讲义中的概念或问题"
          />
        </label>
        <label>
          检索方式
          <select value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="hybrid">混合</option>
            <option value="keyword">关键字</option>
            <option value="vector">向量</option>
          </select>
        </label>
        <button className="primary" disabled={busy || !query.trim()}>
          {busy ? '检索中…' : '搜索'}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {hits?.length === 0 && (
        <p role="status">没有找到相关片段，可更换关键词或检索方式。</p>
      )}
      {hits?.map((hit) => (
        <article key={hit.chunk_id} className="search-hit">
          <button
            className="ghost"
            onClick={(e) => onOpen(hit, e.currentTarget)}
          >
            {hit.material_title} · 片段 {(hit.seq ?? 0) + 1}
          </button>
          <p>{hit.snippet}</p>
          {hit.vector_score !== undefined && <small>向量相似度 {hit.vector_score.toFixed(3)}</small>}
        </article>
      ))}
    </section>
  )
}
