// LW7 助手配置布局：真实浏览器核查双主题创建/编辑、标签点击、长标题与 320px 边界。
// 只读现有班级数据：选择真实助手与讲义/技能，长标题仅作为页面内布局夹具注入列表响应，不写库。
export async function agentStates({ evaluate, send, base, ok }) {
  const selector = css => `document.querySelector(${JSON.stringify(css)})`
  async function waitFor(expression, timeout = 20000) {
    const end = Date.now() + timeout
    while (Date.now() < end) {
      if (await evaluate(`Boolean(${expression})`)) return
      await new Promise(resolve => setTimeout(resolve, 75))
    }
    throw new Error('等待界面超时 ' + expression)
  }
  async function click(css) {
    await waitFor(selector(css) + '?.getClientRects().length')
    await evaluate(selector(css) + '.click()')
  }
  async function setTheme(value) {
    await click('.settings-trigger')
    await click(`input[value=${value}]`)
    await click('.settings-close')
    await waitFor(`document.documentElement.dataset.theme === '${value}'`)
  }
  const nav = name => `[...document.querySelectorAll('.main-nav button')].find(b => b.textContent.trim() === '${name}').click()`
  const newButton = `[...document.querySelectorAll('.agent-directory button')].find(b => b.textContent.trim() === '新建助手')`
  const saveButton = `[...document.querySelectorAll('.agent-editor button')].find(b => b.textContent.includes('保存助手'))`
  const optionSpan = needle => `[...document.querySelectorAll('.agent-check span')].find(s => s.textContent.includes(${JSON.stringify(needle)}))`
  const blankState = `(() => {
    const name = document.querySelector('.agent-editor input[type=text]')
    const enabled = document.querySelector('.agent-footer input[type=checkbox]')
    return { name: name.value, enabled: enabled.checked, saveDisabled: ${saveButton}.disabled,
      title: document.querySelector('#agent-editor-title').textContent }
  })()`
  const longTitle = '第 12 讲 · 虚拟内存与地址转换（实验课补充阅读材料与课前检查清单）'

  await send('Page.navigate', { url: base + '/' })
  await waitFor(selector('.demo-account'))
  await evaluate(`document.querySelectorAll('.demo-account')[0].click()`)
  await click('.login-submit')
  await waitFor(selector('.class-desk'))

  const agents = await evaluate(`fetch('/api/agents', { headers: { Authorization: 'Bearer ' + localStorage.getItem('cc_access') } })
    .then(r => r.json()).then(j => (j.items || []).map(a => ({ name: a.name, materials: a.material_ids.length, skills: a.skill_ids.length })))`)
  ok('LW7 使用班级现有助手与讲义（不写入测试数据）', agents.length > 0 && agents[0].materials > 0 && agents[0].skills > 0, JSON.stringify(agents))

  await evaluate(`(() => {
    const real = window.fetch.bind(window)
    window.__lw7Fetch = real
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input.url
      const method = ((init && init.method) || 'GET').toUpperCase()
      if (method === 'GET' && /\\/api\\/materials(\\?|$)/.test(url)) {
        return real(input, init).then(async response => {
          if (!response.ok) return response
          const data = await response.clone().json()
          data.materials = [...(data.materials || []), {
            id: 999999, title: ${JSON.stringify(longTitle)}, index_status: 'ready', owner_id: 1,
            created_at: new Date().toISOString(),
          }]
          return new Response(JSON.stringify(data), { status: response.status, headers: { 'Content-Type': 'application/json' } })
        })
      }
      return real(input, init)
    }
  })()`)

  await evaluate(nav('助手配置'))
  await waitFor(selector('.agent-config'))
  await waitFor(`${optionSpan(longTitle)} && [...document.querySelectorAll('.agent-bindings fieldset')].filter(f => f.querySelector('.agent-check span')).length === 2`)
  await waitFor(selector('.agent-directory-list .agent-item'))
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })

  await evaluate(`${newButton}.click()`)
  const created = await evaluate(blankState)
  ok('LW7.1 新建页空名称、默认启用且空名称禁止保存',
    created.name === '' && created.enabled && created.saveDisabled && created.title === '创建助手', JSON.stringify(created))

  const agentName = agents[0].name
  await evaluate(`[...document.querySelectorAll('.agent-item')].find(b => b.querySelector('strong').textContent === ${JSON.stringify(agentName)}).click()`)
  const selected = await evaluate(`(() => {
    const name = document.querySelector('.agent-editor input[type=text]')
    const materials = [...document.querySelectorAll('.agent-bindings fieldset')][0].querySelectorAll('input')
    const skills = [...document.querySelectorAll('.agent-bindings fieldset')][1].querySelectorAll('input')
    const enabled = document.querySelector('.agent-footer input[type=checkbox]').checked
    return { name: name.value, title: document.querySelector('#agent-editor-title').textContent,
      materials: [...materials].filter(i => i.checked).length, skills: [...skills].filter(i => i.checked).length, enabled }
  })()`)
  ok('LW7.1 选择助手后编辑页显示其配置',
    selected.name === agentName && selected.title === '编辑助手' && selected.enabled &&
    selected.materials === agents[0].materials && selected.skills === agents[0].skills, JSON.stringify(selected))

  const toggles = await evaluate(`(() => {
    const out = []
    for (const fieldset of document.querySelectorAll('.agent-bindings fieldset')) {
      const span = fieldset.querySelector('.agent-check span')
      if (!span) continue
      const box = span.closest('label').querySelector('input')
      const before = box.checked
      span.click()
      const after = box.checked
      span.click()
      out.push({ name: span.textContent.slice(0, 20), before, after, restored: box.checked })
    }
    return out
  })()`)
  ok('LW7.1 点击讲义与技能名称切换对应复选框',
    toggles.length === 2 && toggles.every(t => t.after === !t.before && t.restored === t.before), JSON.stringify(toggles))

  await evaluate(`${newButton}.click()`)
  const backToBlank = await evaluate(blankState)
  ok('LW7.1 切回新建恢复空名称与默认启用',
    backToBlank.name === '' && backToBlank.enabled && backToBlank.saveDisabled, JSON.stringify(backToBlank))

  async function desktopLayout(theme) {
    const m = await evaluate(`(() => {
      const span = ${optionSpan(longTitle)}
      span.scrollIntoView({ block: 'center' })
      const box = span.closest('label').querySelector('input')
      const br = box.getBoundingClientRect(), sr = span.getBoundingClientRect()
      const groups = [...document.querySelectorAll('.agent-group')].map(g => g.getBoundingClientRect())
      const dir = document.querySelector('.agent-directory').getBoundingClientRect()
      const ed = document.querySelector('.agent-editor').getBoundingClientRect()
      return { boxW: Math.round(br.width), boxH: Math.round(br.height),
        adjacent: sr.left >= br.right - 1, wrapped: sr.height > 30,
        spanOverflow: span.scrollWidth - span.clientWidth,
        groupsSideBySide: groups.length === 2 && groups[1].left > groups[0].right - 1,
        columns: ed.left > dir.right - 1,
        fits: document.documentElement.scrollWidth <= innerWidth }
    })()`)
    ok(`LW7.2 桌面复选框固定 17px、名称紧邻且长标题换行 ${theme}`,
      m && m.boxW === 17 && m.boxH === 17 && m.adjacent && m.wrapped && m.spanOverflow <= 1, JSON.stringify(m))
    ok(`LW7.2 桌面目录与编辑区并排、两组选项并排且无横向溢出 ${theme}`,
      m && m.groupsSideBySide && m.columns && m.fits, JSON.stringify(m))
  }
  await desktopLayout('print')
  await setTheme('spectrum')
  await desktopLayout('spectrum')
  const spectrumToggle = await evaluate(`(() => {
    const span = [...document.querySelectorAll('.agent-bindings fieldset')][1].querySelector('.agent-check span')
    const box = span.closest('label').querySelector('input')
    const before = box.checked
    span.click()
    const after = box.checked
    span.click()
    return { before, after, restored: box.checked }
  })()`)
  ok('LW7.1 光谱主题下点击名称同样切换选项',
    spectrumToggle.after === !spectrumToggle.before && spectrumToggle.restored === spectrumToggle.before, JSON.stringify(spectrumToggle))

  await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 720, deviceScaleFactor: 1, mobile: false })
  for (const theme of ['print', 'spectrum']) {
    await setTheme(theme)
    const m = await evaluate(`(() => {
      const span = ${optionSpan(longTitle)}
      span.scrollIntoView({ block: 'center' })
      const box = span.closest('label').querySelector('input')
      const br = box.getBoundingClientRect(), sr = span.getBoundingClientRect()
      const groups = [...document.querySelectorAll('.agent-group')].map(g => g.getBoundingClientRect())
      const save = ${saveButton}.getBoundingClientRect()
      return { stacked: groups.length === 2 && groups[1].top >= groups[0].bottom - 1,
        boxW: Math.round(br.width), adjacent: sr.left >= br.right - 1,
        wrapped: sr.height > 30, spanOverflow: span.scrollWidth - span.clientWidth,
        fits: document.documentElement.scrollWidth <= innerWidth,
        saveInside: save.right <= innerWidth && save.width > 0 }
    })()`)
    ok(`LW7.2 320px 分组上下排列、文字在复选框旁换行、保存可达且无横向溢出 ${theme}`,
      m && m.stacked && m.boxW === 17 && m.adjacent && m.wrapped && m.spanOverflow <= 1 && m.fits && m.saveInside,
      JSON.stringify(m))
  }
  await evaluate(`(() => {
    const span = ${optionSpan(longTitle)}
    const box = span.closest('label').querySelector('input')
    box.focus()
    window.__lw7Box = box
    window.__lw7Before = box.checked
  })()`)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', text: ' ', windowsVirtualKeyCode: 32 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 })
  ok('LW7.2 键盘 Space 切换勾选且焦点保留在复选框', await evaluate(
    'window.__lw7Box.checked !== window.__lw7Before && document.activeElement === window.__lw7Box'))

  await evaluate('window.fetch = window.__lw7Fetch')
  await send('Emulation.clearDeviceMetricsOverride')
}