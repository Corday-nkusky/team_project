// Exercise real production pages in the existing CDP runner, without writing course data.
export async function themeStates({ evaluate, send, base, ok }) {
  const selector = css => `document.querySelector(${JSON.stringify(css)})`
  async function waitFor(expression) {
    const end = Date.now() + 12000
    while (Date.now() < end) {
      if (await evaluate(`Boolean(${expression})`)) return
      await new Promise(resolve => setTimeout(resolve, 75))
    }
    throw new Error('等待界面超时 ' + expression)
  }
  async function visit(path = '/') {
    await send('Page.navigate', { url: base + path })
    await waitFor(selector('.settings-trigger'))
  }
  async function click(css) {
    await waitFor(selector(css) + '?.getClientRects().length')
    await evaluate(selector(css) + '.click()')
  }
  async function key(key, number) {
    for (const type of ['keyDown', 'keyUp'])
      await send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: number })
  }
  const isTheme = value => `document.documentElement.dataset.theme === '${value}'`
  const fits = 'document.documentElement.scrollWidth <= innerWidth'
  async function login(index) {
    await evaluate(`document.querySelectorAll('.demo-account')[${index}].click()`)
    await click('.login-submit')
    await waitFor(selector('.class-desk'))
  }

  await visit()
  ok('登录页首次使用印刷部', await evaluate(isTheme('print')))
  ok('登录封面显示刊名与可用的账号输入框', await evaluate(
    "document.querySelector('.jacket-title h1')?.innerText === '白玉楼学事帖' && !!document.querySelector('#u')?.getClientRects().length"))
  await click('.settings-trigger')
  await click('input[value=spectrum]')
  await click('.settings-close')
  await visit()
  ok('登录页刷新后恢复光谱主题', await evaluate(isTheme('spectrum')))
  await login(0)
  await waitFor(`!${selector('.cover-title')}.textContent.includes('读取中')`)
  ok('教师使用光谱主题并可进入三项教学管理', await evaluate(
    isTheme('spectrum') + " && document.querySelectorAll('.desk-tool').length === 3 && !document.querySelector('.desk-error')"))
  await evaluate("[...document.querySelectorAll('.main-nav button')].find(b => b.textContent.trim() === '提问问答').click()")
  await waitFor(selector('#q'))
  await evaluate(`(() => {
    const input = document.querySelector('#q')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, '主题测试草稿')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    window.themeTestDraft = input
    const settings = document.querySelector('.settings-trigger')
    settings.focus()
    settings.click()
  })()`)
  await key('ArrowLeft', 37)
  ok('方向键切换后对话框保持打开，页面即时更新', await evaluate(
    isTheme('print') + " && !!document.querySelector('.theme-dialog[open] input[value=print]:checked')"))
  ok('切换印刷部后问答输入区呈现横线稿纸', await evaluate(
    "getComputedStyle(document.querySelector('#q')).backgroundImage.includes('repeating-linear-gradient')"))
  await key('Escape', 27)
  await waitFor("!document.querySelector('.theme-dialog[open]')")
  ok('关闭设置后草稿、原输入框、当前页面和焦点均保留', await evaluate(
    "document.activeElement.matches('.settings-trigger') && location.hash === '#ask' && document.querySelector('#q') === window.themeTestDraft && window.themeTestDraft.value === '主题测试草稿'"))
  await visit('/#ask')
  ok('工作台刷新恢复选择及当前页面', await evaluate(isTheme('print') + ' && !!document.querySelector("#q")'))
  await click('.logout-button')
  await waitFor(selector('.login-submit'))
  await login(1)
  ok('班级主页展示刊名与活动目次', await evaluate(
    "document.querySelector('.journal-title')?.innerText === '白玉楼学事帖' && document.querySelector('.contents-title')?.innerText === '目次'"))
  ok('学生保留材料、会话、作业入口并隐藏教师工具', await evaluate(
    "document.querySelectorAll('.desk-spread button').length === 3 && !document.querySelector('.desk-management') && !document.querySelector('.main-nav').textContent.includes('操作审计')"))
  await click('.settings-trigger')
  const artwork = await evaluate(`(async () => {
    const imageURL = selector => getComputedStyle(document.querySelector(selector)).backgroundImage.match(/url\\("([^"]+)"\\)/)?.[1]
    const url = imageURL('.cover-art')
    const response = await fetch(url)
    const digest = await crypto.subtle.digest('SHA-256', await response.arrayBuffer())
    return { url, same: url === imageURL('.swatch-print'), credit: document.querySelector('.art-credit').innerText,
      hash: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') }
  })()`)
  ok('封面和缩略图均为概念稿原图，署名与角色正确',
    artwork.same && artwork.hash === '214f09ffc771786dcf62a497c961ec0d41d000c354721b190f3aa139b5a7eab2' &&
    ['西行寺幽幽子', 'alphes', '东方绯想天'].every(name => artwork.credit.includes(name)))
  await click('.settings-close')
  await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 720, deviceScaleFactor: 1, mobile: false })
  for (const theme of ['spectrum', 'print']) {
    await click('.settings-trigger')
    await click(`input[value=${theme}]`)
    ok('320px 设置和选项可见 ' + theme, await evaluate(`${fits} && document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth && document.querySelector('input:checked').value === '${theme}'`))
    await click('.settings-close')
    ok('320px 首页无横向溢出 ' + theme, await evaluate(fits + " && [...document.querySelectorAll('.desk-spread button')].every(b => b.getBoundingClientRect().right <= innerWidth)"))
  }
  await evaluate("localStorage.setItem('cc_workspace_theme','obsolete')")
  await visit()
  ok('未知的已保存主题回落到印刷部', await evaluate(isTheme('print')))
  const blocked = await send('Page.addScriptToEvaluateOnNewDocument', {
    source: "for (const method of ['getItem','setItem']) { const original = Storage.prototype[method]; Storage.prototype[method] = function(key,...args) { if(key === 'cc_workspace_theme') throw new DOMException('Disabled','SecurityError'); return original.call(this,key,...args) } }",
  })
  await visit()
  ok('读取偏好受限仍可使用当前页面', await evaluate(isTheme('print') + " && !!document.querySelector('.class-desk')"))
  await click('.settings-trigger')
  await click('input[value=spectrum]')
  ok('写入偏好受限仍可切换且有明确提示', await evaluate(isTheme('spectrum') + " && document.querySelector('dialog [role=status]').innerText.includes('仅在当前页面有效')"))
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: blocked.identifier })
  await send('Network.setCacheDisabled', { cacheDisabled: true })
  await send('Network.setBlockedURLs', { urls: [artwork.url] })
  await visit('/?artwork=blocked#home')
  await waitFor(isTheme('print'))
  await waitFor(`!${selector('.cover-title')}.textContent.includes('读取中')`)
  const imageBlocked = await evaluate(`fetch(${JSON.stringify(artwork.url)}).then(() => false, () => true)`)
  const hasTitle = await evaluate("Boolean(document.querySelector('.cover-title').innerText.trim())")
  await click('.desk-cover')
  await waitFor(selector('.materials-panel'))
  ok('教学材料内页呈现装订线', await evaluate(
    "getComputedStyle(document.querySelector('.materials-panel')).borderLeftStyle === 'double'"))
  ok('立绘下载失败时仍可从讲义封面进入教学材料', imageBlocked && hasTitle)
}
