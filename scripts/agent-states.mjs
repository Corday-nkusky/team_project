// LW7 助手配置布局：真实浏览器核查双主题创建/编辑、标签点击、长标题与 320px 边界。
// 技能与长标题讲义经真实接口准备（独有词隔离），助手本身经页面创建，不 mock 待验证边界。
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

  const unique = `布局${Date.now() % 1000000}`
  const longTitle = `${unique}讲义` + '甲'.repeat(56)
  const agentName = `${unique}助手`
  const skillName = `${unique}技能`

  await send('Page.navigate', { url: base + '/' })
  await waitFor(selector('.demo-account'))
  await evaluate(`document.querySelectorAll('.demo-account')[0].click()`)
  await click('.login-submit')
  await waitFor(selector('.class-desk'))

  const prep = await evaluate(`(async () => {
    const headers = { Authorization: 'Bearer ' + localStorage.getItem('cc_access'), 'Content-Type': 'application/json' }
    const skill = await fetch('/api/skills', { method: 'POST', headers,
      body: JSON.stringify({ name: ${JSON.stringify(skillName)}, instruction: '先给思路再给答案', enabled: true }) }).then(r => r.json())
    const material = await fetch('/api/materials', { method: 'POST', headers,
      body: JSON.stringify({ title: ${JSON.stringify(longTitle)}, content: '助手布局验证讲义正文，独有词 ${unique}。' }) }).then(r => r.json())
    return { skillId: skill.id ?? 0, materialAccepted: !!material.task_id }
  })()`)
  ok('LW7 真实接口准备独有技能与长标题讲义', prep.skillId > 0 && prep.materialAccepted, JSON.stringify(prep))

  await evaluate(nav('助手配置'))
  await waitFor(selector('.agent-config'))
  await waitFor(`${optionSpan(longTitle)} && ${optionSpan(skillName)}`)
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })

  await evaluate(`${newButton}.click()`)
  const created = await evaluate(blankState)
  ok('LW7.1 新建页空名称、默认启用且空名称禁止保存',
    created.name === '' && created.enabled && created.saveDisabled && created.title === '创建助手', JSON.stringify(created))

  const toggles = await evaluate(`(() => {
    const out = []
    for (const needle of [${JSON.stringify(longTitle)}, ${JSON.stringify(skillName)}]) {
      const span = [...document.querySelectorAll('.agent-check span')].find(s => s.textContent.includes(needle))
      const box = span.closest('label').querySelector('input')
      const before = box.checked
      span.click()
      const after = box.checked
      span.click()
      out.push({ before, after, restored: box.checked })
    }
    return out
  })()`)
  ok('LW7.1 点击讲义与技能名称切换对应复选框',
    toggles.every(t => !t.before && t.after && !t.restored), JSON.stringify(toggles))

  await evaluate(`(() => {
    const name = document.querySelector('.agent-editor input[type=text]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(name, ${JSON.stringify(agentName)})
    name.dispatchEvent(new Event('input', { bubbles: true }))
    for (const needle of [${JSON.stringify(longTitle)}, ${JSON.stringify(skillName)}]) {
      const span = [...document.querySelectorAll('.agent-check span')].find(s => s.textContent.includes(needle))
      const box = span.closest('label').querySelector('input')
      if (!box.checked) span.click()
    }
  })()`)
  ok('LW7.1 填写名称后保存按钮可用', await evaluate(`!${saveButton}.disabled`))
  await evaluate(`${saveButton}.click()`)
  await waitFor(`document.querySelector('.agent-notice')?.textContent.includes('配置已保存')`)
  await waitFor(`[...document.querySelectorAll('.agent-item strong')].some(s => s.textContent === ${JSON.stringify(agentName)})`)
  ok('LW7.1 创建后目录出现该助手且编辑页保留其配置', await evaluate(`(() => {
    const item = [...document.querySelectorAll('.agent-item')].find(b => b.querySelector('strong').textContent === ${JSON.stringify(agentName)})
    const name = document.querySelector('.agent-editor input[type=text]')
    const checked = [...document.querySelectorAll('.agent-bindings input')].filter(i => i.checked).length
    return item?.getAttribute('aria-pressed') === 'true' && item.textContent.includes('已启用') &&
      name.value === ${JSON.stringify(agentName)} && checked === 2 &&
      document.querySelector('#agent-editor-title').textContent === '编辑助手'
  })()`))

  await evaluate(`${newButton}.click()`)
  const backToBlank = await evaluate(blankState)
  ok('LW7.1 切回新建恢复空名称与默认启用',
    backToBlank.name === '' && backToBlank.enabled && backToBlank.saveDisabled, JSON.stringify(backToBlank))
  await evaluate(`[...document.querySelectorAll('.agent-item')].find(b => b.querySelector('strong').textContent === ${JSON.stringify(agentName)}).click()`)
  ok('LW7.1 选择助手后编辑页显示其配置', await evaluate(`(() => {
    const name = document.querySelector('.agent-editor input[type=text]')
    const checked = [...document.querySelectorAll('.agent-bindings input')].filter(i => i.checked).length
    const enabled = document.querySelector('.agent-footer input[type=checkbox]').checked
    return name.value === ${JSON.stringify(agentName)} && checked === 2 && enabled
  })()`))
  const editToggle = await evaluate(`(() => {
    const span = ${optionSpan(longTitle)}
    const box = span.closest('label').querySelector('input')
    const before = box.checked
    span.click()
    const after = box.checked
    span.click()
    return { before, after, restored: box.checked }
  })()`)
  ok('LW7.1 编辑态点击名称切换对应选项',
    editToggle.before && !editToggle.after && editToggle.restored, JSON.stringify(editToggle))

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
    const span = ${optionSpan(skillName)}
    const box = span.closest('label').querySelector('input')
    const before = box.checked
    span.click()
    const after = box.checked
    span.click()
    return { before, after, restored: box.checked }
  })()`)
  ok('LW7.1 光谱主题下点击名称同样切换选项',
    spectrumToggle.before && !spectrumToggle.after && spectrumToggle.restored, JSON.stringify(spectrumToggle))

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

  await evaluate(`fetch('/api/skills/' + ${prep.skillId}, { method: 'DELETE',
    headers: { Authorization: 'Bearer ' + localStorage.getItem('cc_access') } }).then(r => r.status)`)
  await send('Emulation.clearDeviceMetricsOverride')
}