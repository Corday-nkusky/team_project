import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { parseTheme, themeKey, type Theme } from '../theme'
import Icon from './Icon'

const options: { id: Theme; name: string; detail: string }[] = [
  { id: 'print', name: '放课后印刷部', detail: '暖纸色 · 朱印 · 东方同人插画' },
  { id: 'spectrum', name: '光谱实验室', detail: '冷白色 · 靛蓝 · 光谱细线' },
]

export default function ThemeSettings() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [theme, setTheme] = useState(() => parseTheme(document.documentElement.dataset.theme ?? null))
  const [saved, setSaved] = useState(true)
  const [visible, setVisible] = useState(false)

  useLayoutEffect(() => {
    if (!visible) return
    dialog.current?.showModal()
    dialog.current?.querySelector<HTMLInputElement>('input:checked')?.focus()
  }, [visible])

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.storageArea !== localStorage || (event.key !== null && event.key !== themeKey)) return
      const next = parseTheme(event.newValue)
      document.documentElement.dataset.theme = next
      setTheme(next)
      setSaved(true)
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  function choose(next: Theme) {
    document.documentElement.dataset.theme = next
    setTheme(next)
    try {
      localStorage.setItem(themeKey, next)
      setSaved(true)
    } catch {
      setSaved(false)
    }
  }

  function closeSettings() {
    dialog.current?.close()
    setVisible(false)
  }

  return <>
    <button type="button" className="settings-trigger" onClick={() => setVisible(true)} aria-haspopup="dialog">
      <Icon name="settings" size={18} />设置
    </button>
    {visible && <dialog className="theme-dialog" ref={dialog} aria-labelledby="appearance-title"
      onCancel={event => { event.preventDefault(); closeSettings() }}>
      <div className="settings-heading">
        <h2 id="appearance-title">外观设置</h2>
        <button className="settings-close" aria-label="关闭设置" onClick={closeSettings}><Icon name="close" /></button>
      </div>
      <fieldset><legend>界面主题</legend>
        <div className="theme-options">{options.map(option =>
          <label className="theme-option" key={option.id}>
            <span className={'theme-swatch swatch-' + option.id} aria-hidden="true" />
            <span className="option-name"><input name="workspace-theme" type="radio" value={option.id}
              checked={theme === option.id} onChange={() => choose(option.id)} />{option.name}</span>
            <small>{option.detail}</small>
          </label>
        )}</div>
      </fieldset>
      <p role="status">{saved ? '主题选择保存在当前浏览器。' : '浏览器未能保存偏好，本次选择仅在当前页面有效。'}</p>
      <small className="art-credit">西行寺幽幽子 · alphes 绘 · 《东方绯想天》
        {' · '}<a href="https://thwiki.cc/文件:西行寺幽幽子（绯想天立绘）.png" target="_blank" rel="noreferrer">立绘出处</a>
      </small>
    </dialog>}
  </>
}
