#!/usr/bin/env node
// 前端端到端验证：用真实 Chrome（CDP 驱动）走一遍「登录 → 上传（文本/文件）→ 流式问答 → 引用」，
// 并覆盖加载/空/错误态、停止与中断标记、窄屏排版。
//
//   node scripts/e2e-ui.mjs                       # 默认打 http://127.0.0.1:8080
//   BASE=http://127.0.0.1:8080 node scripts/e2e-ui.mjs
//
// 退出码即判定：全部通过 0，任一失败 1。

import { workspaceStates } from './workspace-states.mjs'
import { themeStates } from './theme-states.mjs'
import { agentStates } from './agent-states.mjs'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE = process.env.BASE || 'http://127.0.0.1:8080'
const PORT = Number(process.env.CDP_PORT || 9333)
const CHROME = process.env.CHROME || (() => {
  if (process.platform === 'win32') return 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  if (process.platform === 'darwin') return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  return 'google-chrome'
})()

let passed = 0
let failed = 0
const results = []

function ok(name, cond, detail = '') {
  if (cond) {
    passed++
    console.log(`  \x1b[32m✓\x1b[0m ${name}`)
  } else {
    failed++
    console.log(`  \x1b[31m✗\x1b[0m ${name}  ${detail}`)
  }
  results.push({ name, ok: !!cond, detail })
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// 注入页面的辅助工具（React 受控组件必须走原生 setter + input 事件）。
const HELPERS = `
window.__t = {
  byText: (sel, text) => {
    const all = [...document.querySelectorAll(sel)];
    return all.find(e => e.textContent.trim() === text)
        || all.find(e => e.textContent.trim().includes(text));
  },
  setVal: (el, v) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  },
  waitFor: (fn, timeout = 25000) => new Promise((res, rej) => {
    const t0 = Date.now();
    const tick = () => {
      let v = null;
      try { v = fn() } catch (e) { v = null }
      if (v) return res(true);
      if (Date.now() - t0 > timeout) return rej(new Error('waitFor 超时'));
      setTimeout(tick, 100);
    };
    tick();
  }),
  text: () => document.body.innerText,
  askQuestion: (q) => {
    window.__t.setVal(document.querySelector('#q'), q);
    window.__t.byText('button', '提问').click();
  },
  openReader: (text) => {
    const all = [...document.querySelectorAll('.mat-title-button')];
    const btn = all.find(b => b.textContent.trim() === text)
             || all.find(b => b.textContent.includes(text));
    if (!btn) return false;
    btn.click();
    return true;
  },
  installFetchMock: () => {
    if (window.__origFetch) return true;
    window.__origFetch = window.fetch.bind(window);
    window.__matMode = 'normal';
    window.__askMode = 'normal';
    window.__detailMode = 'normal';
    window.__matResolve = null;
    window.__detailResolve = null;
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input.url;
      const method = ((init && init.method) || 'GET').toUpperCase();
      const isDetail = typeof url === 'string' && url.includes('/api/materials/') && !url.includes('/reindex');
      const detailId = isDetail ? Number(url.split('/').pop()) : null;
      if (isDetail && method === 'GET' && window.__detailMode !== 'normal') {
        if (window.__detailMode === 'delay') {
          return new Promise((resolve, reject) => {
            window.__detailResolve = () => window.__origFetch(input, init).then(resolve, reject);
          });
        }
        if (window.__detailMode === 'fail') {
          return Promise.resolve(new Response(
            JSON.stringify({ error: { code: 'internal', message: '模拟读取失败' } }),
            { status: 500, headers: { 'Content-Type': 'application/json' } },
          ));
        }
        if (window.__detailMode === 'empty') {
          return Promise.resolve(new Response(
            JSON.stringify({
              id: detailId, title: '空正文材料', content: '', index_status: 'ready',
              owner_id: 1, created_at: new Date().toISOString(),
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ));
        }
      }
      if (typeof url === 'string' && url.includes('/api/materials') && method === 'GET') {
        if (window.__matMode === 'delay') {
          return new Promise((resolve, reject) => {
            window.__matResolve = () => window.__origFetch(input, init).then(resolve, reject);
          });
        }
        if (window.__matMode === 'fail') {
          return Promise.resolve(new Response(
            JSON.stringify({ error: { code: 'internal', message: '模拟故障' } }),
            { status: 500, headers: { 'Content-Type': 'application/json' } },
          ));
        }
        if (window.__matMode === 'empty') {
          return Promise.resolve(new Response(
            JSON.stringify({ materials: [] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ));
        }
      }
      if (typeof url === 'string' && url.includes('/api/ask') && method === 'POST' && window.__askMode !== 'normal') {
        const mode = window.__askMode;
        return Promise.resolve(new Response(new ReadableStream({
          start(controller) {
            const enc = new TextEncoder();
            const push = (s) => controller.enqueue(enc.encode(s));
            if (mode === 'cite') {
              push('event: meta\\ndata: {"citations":[{"index":1,"material_id":1,"material_title":"键盘验证材料","chunk_id":1,"snippet":"键盘验证引用片段。"}],"no_evidence":false}\\n\\n');
              push('event: delta\\ndata: {"text":"键盘验证回答 [1]"}\\n\\n');
              push('event: done\\ndata: {"conversation_id":null}\\n\\n');
              controller.close();
              return;
            }
            push('event: meta\\ndata: {"citations":[],"no_evidence":false}\\n\\n');
            push('event: delta\\ndata: {"text":"慢流开始。"}\\n\\n');
            if (mode === 'slow') {
              const signal = init && init.signal;
              if (signal) {
                signal.addEventListener('abort', () => {
                  try { controller.error(new DOMException('Aborted', 'AbortError')) } catch (e) {}
                });
              }
            } else if (mode === 'cut') {
              controller.close();
            } else if (mode === 'error') {
              push('event: error\\ndata: {"code":"stream_incomplete","message":"生成中断，请重试"}\\n\\n');
              controller.close();
            } else if (mode === 'degraded') {
              push('event: degraded\\ndata: {"reason":"upstream_error"}\\n\\n');
              push('event: delta\\ndata: {"text":"降级回答。"}\\n\\n');
              push('event: done\\ndata: {"conversation_id":null}\\n\\n');
              controller.close();
            }
          }
        }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
      }
      return window.__origFetch(input, init);
    };
    return true;
  },
  setMatMode: (m) => { window.__matMode = m },
  setAskMode: (m) => { window.__askMode = m },
  setDetailMode: (m) => { window.__detailMode = m },
  resolveMat: () => {
    if (!window.__matResolve) return false;
    const f = window.__matResolve;
    window.__matResolve = null;
    f();
    return true;
  },
  resolveDetail: () => {
    if (!window.__detailResolve) return false;
    const f = window.__detailResolve;
    window.__detailResolve = null;
    f();
    return true;
  },
  restoreFetch: () => {
    if (window.__origFetch) window.fetch = window.__origFetch;
    window.__origFetch = null;
    window.__matMode = 'normal';
    window.__askMode = 'normal';
    window.__detailMode = 'normal';
    window.__detailResolve = null;
  },
};
true;
`

async function main() {
  const userDataDir = mkdtempSync(join(tmpdir(), 'cc-e2e-'))
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  )
  const launchError = new Promise((_, reject) => {
    chrome.once('error', (err) => reject(new Error(`无法启动 Chrome（${CHROME}）：${err.message}`)))
  })

  try {
    const wsUrl = await Promise.race([waitForTarget(), launchError])
    const { send, evaluate, on, close } = await connect(wsUrl)

    try {
      await send('Runtime.enable')
      await send('Page.enable')
      await send('DOM.enable')
      await send('Network.enable')
      await send('Page.bringToFront')
      if (process.argv.includes('--themes-only')) {
        await themeStates({ evaluate, send, base: BASE, ok })
        console.log(`主题切换：${passed} 通过，${failed} 失败`)
        process.exitCode = failed ? 1 : 0
        return
      }
      if (process.argv.includes('--agents-only')) {
        await agentStates({ evaluate, send, base: BASE, ok })
        console.log(`助手布局：${passed} 通过，${failed} 失败`)
        process.exitCode = failed ? 1 : 0
        return
      }

      // 记录文件上传请求的 Content-Type，确认浏览器保留了 multipart boundary（B01）。
      let multipartCT = ''
      on('Network.requestWillBeSent', (params) => {
        if (params.request.method === 'POST' && params.request.url.endsWith('/api/materials')) {
          const headers = params.request.headers || {}
          const ct = headers['Content-Type'] || headers['content-type']
          if (ct) multipartCT = ct
        }
      })

      console.log(`== CampusClaw 前端端到端 ==  base=${BASE}\n`)

      await send('Page.navigate', { url: BASE })
      await sleep(600)
      await evaluate(HELPERS)

      const unique = `界面验证${Date.now() % 1000000}`
      const materialTitle = `界面验证材料`
      const marker = `尾注${unique}`
      // 语料要能真正回答问题，模型才有依据可引用（也能顺带验证引用标记 R7.1）；
      // 正文超过 300 字并在末尾放独有尾注，用来验证引用回看不是截断摘要（R7.5）。
      const materialBody =
        `${materialTitle}（唯一标识 ${unique}）：CampusClaw 使用说明——教师需要在「教学材料」页上传讲义，上传后系统会自动建立索引；` +
        `学生在「提问问答」页提交问题，系统只在本班材料内检索，并给出带引用的回答。` +
        '本段用于验证引用回看不会被截断。'.repeat(14) +
        `（${marker}）`

      // T1 登录页
      await evaluate(`window.__t.waitFor(() => document.querySelector('#u'))`)
      ok('T1 打开首页显示登录表单', await evaluate(`!!document.querySelector('#u') && !!document.querySelector('#p')`))

      // T2 登录（教师）
      await evaluate(`(() => {
        window.__t.setVal(document.querySelector('#u'), 'teacher1');
        window.__t.setVal(document.querySelector('#p'), 'teacher123');
        window.__t.byText('button', '登录').click();
      })()`)
      const loggedIn = await evaluate(
        `window.__t.waitFor(() => document.body.innerText.includes('退出登录')).then(() => true).catch(() => false)`,
      )
      ok('T2 正确凭据登录后进入主界面', loggedIn)
      ok('T2b 顶栏显示角色与班级', await evaluate(`document.body.innerText.includes('教师') && document.body.innerText.includes('班')`))

      // 键盘用例放在上传与长 SSE 之前：本机 headless Chrome 经过这些异步流程后
      // 会停止投递 CDP 键事件（keydown 计数为 0），但新进程中的真实组件工作正常。
      // 不断言合成 JS 事件，也不改变任何行为判据。
      await evaluate(`window.__t.byText('button', '教学材料').click()`)
      await evaluate(`window.__t.waitFor(() => document.querySelector('.mat-title-button'))`)
      await evaluate(`(() => {
        window.__keyboardTrigger = document.querySelector('.mat-title-button');
        window.__keyboardTrigger.click();
      })()`)
      await evaluate(`window.__t.waitFor(() => document.querySelector('[role="dialog"] .material-content'))`)
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
      ok('T3e Esc 关闭阅读面板且焦点回到标题按钮', await evaluate(
        `window.__t.waitFor(() => !document.querySelector('[role="dialog"]') && document.activeElement === window.__keyboardTrigger)
           .then(() => true).catch(() => false)`,
      ))
      await evaluate(`window.__keyboardTrigger.focus()`)
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
      ok('T3f 键盘 Enter 可打开阅读面板', await evaluate(
        `window.__t.waitFor(() => !!document.querySelector('[role="dialog"] .material-content')).then(() => true).catch(() => false)`,
      ))
      ok('T3g 打开后焦点落在关闭按钮', await evaluate(
        `window.__t.waitFor(() => document.activeElement?.classList.contains('reader-close')).then(() => true).catch(() => false)`,
      ))
      await evaluate(`document.querySelector('.reader-close').click()`)
      await evaluate(`window.__t.waitFor(() => !document.querySelector('[role="dialog"]'))`)

      // T5c/T5d 原生按钮必须支持真实键盘，不能只响应鼠标 click。
      // 即时 mock 只替代模型流；真实回答路径仍由 T4/T5/T5b 覆盖。
      await evaluate(`window.__t.byText('button', '提问问答').click()`)
      await evaluate(`window.__t.waitFor(() => document.querySelector('#q'))`)
      await evaluate(`window.__t.installFetchMock()`)
      await evaluate(`window.__t.setAskMode('cite')`)
      await evaluate(`window.__t.askQuestion('键盘可操作性验证')`)
      await evaluate(`window.__t.waitFor(() => !!document.querySelector('.cite'))`)
      const citeFocusable = await evaluate(`new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const el = document.querySelector('.cite');
          if (!el) return resolve(false);
          el.focus();
          resolve(document.activeElement === el);
        }));
      })`)
      ok('T5c 引用按钮可获得键盘焦点', citeFocusable)
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
      const keyboardOpened = await evaluate(
        `window.__t.waitFor(() => {
           const el = document.querySelector('.cite');
           return el && el.getAttribute('aria-pressed') === 'true' && !!document.querySelector('.cite-item.focused');
         }).then(() => true).catch(() => false)`,
      )
      ok('T5c Enter 可展开当前引用', keyboardOpened)
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', text: ' ', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 })
      const keyboardClosed = keyboardOpened && await evaluate(
        `window.__t.waitFor(() => {
           const el = document.querySelector('.cite');
           if (!el || el.getAttribute('aria-pressed') !== 'false') return false;
           if (document.querySelector('.cite-item.focused')) return false;
           if (document.activeElement !== el) return false;
           const style = getComputedStyle(el);
           return el.matches(':focus-visible') && (style.outlineStyle !== 'none' || style.boxShadow !== 'none');
         }).then(() => true).catch(() => false)`,
      )
      ok('T5d Space 可收起引用且焦点清晰可见', keyboardClosed, keyboardClosed ? '' : await evaluate(`JSON.stringify({
        pressed: document.querySelector('.cite')?.getAttribute('aria-pressed'),
        focused: !!document.querySelector('.cite-item.focused'),
        active: document.activeElement?.outerHTML,
        focusVisible: document.querySelector('.cite')?.matches(':focus-visible'),
        outline: document.querySelector('.cite') ? getComputedStyle(document.querySelector('.cite')).outlineStyle : '',
        boxShadow: document.querySelector('.cite') ? getComputedStyle(document.querySelector('.cite')).boxShadow : '',
      })`))
      await evaluate(`window.__t.setAskMode('normal')`)
      await evaluate(`window.__t.restoreFetch()`)

      // T3 上传材料
      await evaluate(`window.__t.byText('button', '教学材料').click()`)
      await evaluate(`window.__t.waitFor(() => document.querySelector('#t'))`)
      await evaluate(`(() => {
        window.__t.setVal(document.querySelector('#t'), ${JSON.stringify(unique)});
        window.__t.setVal(document.querySelector('#c'), ${JSON.stringify(materialBody)});
      })()`)
      await evaluate(`window.__t.byText('button', '上传文本').click()`)
      // 建索引已改为异步：前端会轮询任务到终态再刷新列表，等待预算相应放宽。
      const uploaded = await evaluate(
        `window.__t.waitFor(() => window.__t.text().includes(${JSON.stringify(unique)}) && window.__t.text().includes('可检索'), 90000)
           .then(() => true).catch(() => false)`,
      )
      ok('T3 教师上传材料后列表出现且状态「可检索」', uploaded)
      await evaluate(`window.__t.waitFor(() => {
        const input = document.querySelector('#t')
        const submit = window.__t.byText('button','上传文本')
        return input && !input.disabled && !input.value && submit
      }, 15000).then(() => {const t=document.querySelector('#t');t.focus();t.select()})`)
      await send('Input.insertText', {text:'长'.repeat(300)})
      ok('T3b 标题输入限制为 255 字并显示计数', await evaluate(`window.__t.waitFor(() => {
        const t=document.querySelector('#t')
        return t.maxLength===255 && [...t.value].length===255 && /当前 255 字/.test(document.body.innerText)
      }, 3000).then(()=>true).catch(()=>false)`))
      await evaluate(`window.__t.setVal(document.querySelector('#t'), '')`)

      // T3c–T3g 材料阅读：从列表打开全文，Esc 关闭并归还焦点。
      const readerOpened = await evaluate(`(() => {
        const buttons = [...document.querySelectorAll('.mat-title-button')];
        const btn = buttons.find(b => b.textContent.trim() === ${JSON.stringify(unique)})
                 || buttons.find(b => b.textContent.includes(${JSON.stringify(unique)}));
        if (!btn) return false;
        btn.click();
        return window.__t.waitFor(() => {
          const panel = document.querySelector('[role="dialog"]');
          const content = document.querySelector('.material-content');
          return panel && content && content.innerText.includes(${JSON.stringify(marker)});
        }).then(() => true).catch(() => false);
      })()`)
      ok('T3c 教师可从材料列表打开并读到完整正文', readerOpened)
      const readerMeta = await evaluate(`(() => {
        const content = document.querySelector('.material-content');
        if (!content) return null;
        return {
          length: content.innerText.length,
          whiteSpace: getComputedStyle(content).whiteSpace,
          hasHeader: !!document.querySelector('[role="dialog"] .reader-meta .status'),
          textOnly: document.querySelector('.file-downloads')?.textContent.trim() === '仅有正文',
        };
      })()`)
      ok(
        'T3d 阅读面板展示超过 300 字的完整原文且按纯文本保留换行',
        readerMeta && readerMeta.length > 300 && readerMeta.whiteSpace === 'pre-wrap' && readerMeta.hasHeader && readerMeta.textOnly,
        JSON.stringify(readerMeta),
      )
      // T4 流式问答 + 引用
      await evaluate(`window.__t.byText('button', '提问问答').click()`)
      await evaluate(`window.__t.waitFor(() => document.querySelector('#q'))`)
      // 只问本轮独有尾注：历史文件也含「上传材料 / 界面验证」，长问题会让短旧片段挤占 topK。
      await evaluate(`window.__t.askQuestion(${JSON.stringify('尾注' + unique)})`)
      const streamed = await evaluate(
        `window.__t.waitFor(() => document.querySelector('.answer') && document.querySelector('.answer').innerText.trim().length > 0, 120000)
           .then(() => true).catch(() => false)`,
      )
      ok('T4 提问后回答以流式渲染出现', streamed)
      // 引用标记可能分片到达（"[" 与 "1" 是两个增量），需等待其出现。
      ok(
        'T4b 回答中含可点击的 [n] 引用标记',
        await evaluate(`window.__t.waitFor(() => !!document.querySelector('.cite')).then(() => true).catch(() => false)`),
      )
      ok(
        'T4c 引用清单列出本次上传的材料',
        await evaluate(
          `window.__t.waitFor(() => [...document.querySelectorAll('.cite-item')].some(e => e.innerText.includes(${JSON.stringify(unique)})))
             .then(() => true).catch(() => false)`,
        ),
      )

      // 等本轮流结束，确保引用清单与回答都已完整渲染。
      await evaluate(
        `window.__t.waitFor(() => document.querySelector('.answer-card')?.getAttribute('aria-busy') === 'false')
           .then(() => true).catch(() => false)`,
      )

      // T5b 收起状态下来源清单展开全部切片；引用片段必须是完整切片，
      // 不能是 300 字摘要（尾注位于 300 字之后）。
      ok(
        'T5b 引用片段为完整切片，包含 300 字之后的尾注',
        await evaluate(`window.__t.waitFor(() => {
           const el = [...document.querySelectorAll('.cite-item')]
             .find(e => e.innerText.includes(${JSON.stringify(unique)}));
           return el && el.innerText.includes(${JSON.stringify(marker)});
         }, 5000).then(() => true).catch(() => false)`),
      )

      // T5 鼠标点击 [n] 聚焦对应来源：回答里的标记与清单条目一一对应。
      const citeIndex = await evaluate(`(() => {
        const el = document.querySelector('.cite');
        return el ? el.textContent.replace(/[^0-9]/g, '') : '';
      })()`)
      await evaluate(`document.querySelector('.cite').click()`)
      ok(
        'T5 点击 [n] 可聚焦对应材料原文片段',
        await evaluate(`window.__t.waitFor(() => {
           const el = document.querySelector('.cite');
           const item = document.querySelector('.cite-item.focused');
           const num = item && item.querySelector('.cite-number');
           return el && el.getAttribute('aria-pressed') === 'true' && !!num && num.textContent.trim() === ${JSON.stringify(citeIndex)};
         }, 5000).then(() => true).catch(() => false)`),
      )

      // T6 未命中不编造
      // 先等上一轮流结束：流式期间提交按钮文案为「生成中…」，此时 byText('button','提问')
      // 会退化为包含匹配、误点顶部页签「提问问答」，导致本轮请求根本没发出。
      await evaluate(
        `window.__t.waitFor(() => {
           const b = window.__t.byText('button', '提问');
           return b && b.textContent.trim() === '提问';
         }).then(() => true).catch(() => false)`,
      )
      await evaluate(`window.__t.askQuestion('请解释一个本班材料完全没有涉及的主题：' + Date.now())`)
      const noEvidence = await evaluate(
        `window.__t.waitFor(() => window.__t.text().includes('资料中未找到相关内容')).then(() => true).catch(() => false)`,
      )
      ok('T6 材料中没有依据时给出固定拒答文案', noEvidence)
      await evaluate(
        `window.__t.waitFor(() => !window.__t.text().includes('流式生成中')).then(() => true).catch(() => false)`,
      )

      // T9 真实文件选择上传（multipart boundary 不得被覆盖）
      await evaluate(`window.__t.byText('button', '教学材料').click()`)
      await evaluate(`window.__t.waitFor(() => document.querySelector('#f'))`)
      const uploadName = `e2e-file-${unique}.md`
      const uploadPath = join(userDataDir, uploadName)
      writeFileSync(uploadPath, `# 文件上传验证\n\n这是通过真实文件选择框上传的材料，独有词 ${unique}F。\n`)
      multipartCT = ''
      await evaluate(`window.__t.setVal(document.querySelector('#t'), '')`)
      const doc = await send('DOM.getDocument', { depth: -1 })
      const fileNode = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#f' })
      await send('DOM.setFileInputFiles', { files: [uploadPath], nodeId: fileNode.nodeId })
      const fileUploaded = await evaluate(
        `window.__t.waitFor(() => window.__t.text().includes(${JSON.stringify(uploadName)}) && window.__t.text().includes('可检索'), 90000)
           .then(() => true).catch(() => false)`,
      )
      ok('T9 通过真实文件选择框上传 .md 成功', fileUploaded)
      ok('T9b 上传请求 Content-Type 保留 multipart boundary', /^multipart\/form-data;\s*boundary=/.test(multipartCT), multipartCT)

      // CDP 将浏览器下载发送至本轮专用目录，字节与同轮上传的本机文件逐一对照。
      const downloadDir = join(userDataDir, 'verified-downloads')
      mkdirSync(downloadDir)
      await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir })
      await evaluate(`window.__t.openReader(${JSON.stringify(uploadName)})`)
      await evaluate(`window.__t.waitFor(() => document.querySelector('.file-downloads button'))`)
      await evaluate(`document.querySelector('.file-downloads button').click()`)
      const downloaded = join(downloadDir, uploadName)
      for (let attempt = 0; attempt < 100 && !existsSync(downloaded); attempt++) await sleep(100)
      ok('T9c MR3.1 阅读器按钮下载的原件文件名及字节一致',
        existsSync(downloaded) && readFileSync(downloaded).equals(readFileSync(uploadPath)))
      await evaluate(`document.querySelector('.reader-close').click()`)

      // T10 材料列表加载 / 错误 / 空 / 重试
      await evaluate(`window.__t.installFetchMock()`)
      await evaluate(`window.__t.setMatMode('delay')`)
      await evaluate(`window.__t.byText('button', '提问问答').click()`)
      await evaluate(`window.__t.byText('button', '教学材料').click()`)
      const loadingShown = await evaluate(
        `window.__t.waitFor(() => window.__t.text().includes('加载中')).then(() => true).catch(() => false)`,
      )
      ok('T10a 加载中显示占位', loadingShown)
      ok('T10b 加载中不显示「还没有材料」空态', await evaluate(`!window.__t.text().includes('还没有材料')`))
      await evaluate(`window.__t.resolveMat()`)
      ok('T10c 加载完成后显示列表', await evaluate(
        `window.__t.waitFor(() => window.__t.text().includes(${JSON.stringify(uploadName)})).then(() => true).catch(() => false)`,
      ))

      await evaluate(`window.__t.setMatMode('fail')`)
      await evaluate(`window.__t.byText('button', '提问问答').click()`)
      await evaluate(`window.__t.byText('button', '教学材料').click()`)
      ok('T10d 请求失败时显示错误与「重试」', await evaluate(
        `window.__t.waitFor(() => window.__t.text().includes('材料列表加载失败') && !!window.__t.byText('button', '重试'))
           .then(() => true).catch(() => false)`,
      ))
      await evaluate(`window.__t.setMatMode('normal')`)
      await evaluate(`window.__t.byText('button', '重试').click()`)
      ok('T10e 点击重试后列表恢复', await evaluate(
        `window.__t.waitFor(() => window.__t.text().includes(${JSON.stringify(uploadName)}) && !window.__t.text().includes('材料列表加载失败'))
           .then(() => true).catch(() => false)`,
      ))

      await evaluate(`window.__t.setMatMode('empty')`)
      await evaluate(`window.__t.byText('button', '提问问答').click()`)
      await evaluate(`window.__t.byText('button', '教学材料').click()`)
      ok('T10f 空列表给出教师上传引导', await evaluate(
        `window.__t.waitFor(() => window.__t.text().includes('还没有材料，请在下方上传第一份讲义。'))
           .then(() => true).catch(() => false)`,
      ))
      await evaluate(`window.__t.setMatMode('normal')`)
      await evaluate(`window.__t.byText('button', '提问问答').click()`)
      await evaluate(`window.__t.byText('button', '教学材料').click()`)
      await evaluate(`window.__t.restoreFetch()`)

      // T11 停止 / 中断 / 降级状态
      await evaluate(`window.__t.byText('button', '提问问答').click()`)
      await evaluate(`window.__t.waitFor(() => document.querySelector('#q'))`)
      await evaluate(`window.__t.installFetchMock()`)
      await evaluate(`window.__t.setAskMode('slow')`)
      await evaluate(`window.__t.askQuestion('停止验证：慢流')`)
      await evaluate(`window.__t.waitFor(() => document.querySelector('.answer') && document.querySelector('.answer').innerText.includes('慢流开始')).then(() => true).catch(() => false)`)
      await evaluate(`window.__t.byText('button', '停止').click()`)
      ok('T11a 点击停止后显示「已停止生成」且不再显示生成中', await evaluate(
        `window.__t.waitFor(() => window.__t.text().includes('已停止生成')).then(() => true).catch(() => false)
         && !window.__t.text().includes('流式生成中')`,
      ))

      await evaluate(`window.__t.setAskMode('cut')`)
      await evaluate(`window.__t.askQuestion('中断验证：无声截断')`)
      ok('T11b 流未经 done 结束时标记「生成中断」', await evaluate(
        `window.__t.waitFor(() => window.__t.text().includes('生成中断，以上为不完整内容') && window.__t.text().includes('连接中断'))
           .then(() => true).catch(() => false)`,
      ))

      await evaluate(`window.__t.setAskMode('error')`)
      await evaluate(`window.__t.askQuestion('中断验证：服务端 error 事件')`)
      ok('T11c 服务端 error 事件显示可读文案', await evaluate(
        `window.__t.waitFor(() => window.__t.text().includes('生成中断，请重试')).then(() => true).catch(() => false)`,
      ))

      await evaluate(`window.__t.setAskMode('degraded')`)
      await evaluate(`window.__t.askQuestion('降级验证')`)
      ok('T11d degraded 事件显示「模型暂不可用」', await evaluate(
        `window.__t.waitFor(() => window.__t.text().includes('模型暂不可用，已改用材料原文作答'))
           .then(() => true).catch(() => false)`,
      ))
      await evaluate(`window.__t.restoreFetch()`)

      // T12 窄屏排版与 255 字标题
      await evaluate(`window.__t.byText('button', '教学材料').click()`)
      await evaluate(`window.__t.waitFor(() => document.querySelector('#t'))`)
      const longTitle = '长标题' + '甲'.repeat(252)
      await evaluate(`(() => {
        window.__t.setVal(document.querySelector('#t'), ${JSON.stringify(longTitle)});
        window.__t.setVal(document.querySelector('#c'), '标题排版验证正文，独有词 ${unique}LAYOUT。');
      })()`)
      await evaluate(`window.__t.byText('button', '上传文本').click()`)
      const longUploaded = await evaluate(
        `window.__t.waitFor(() => [...document.querySelectorAll('.mat-title')].some(e => e.getAttribute('title') === ${JSON.stringify(longTitle)}), 90000)
           .then(() => true).catch(() => false)`,
      )
      ok('T12a 255 字标题可上传并出现在列表', longUploaded)

      await send('Emulation.setDeviceMetricsOverride', { width: 524, height: 900, deviceScaleFactor: 1, mobile: false })
      await sleep(300)
      const layout = await evaluate(`(() => {
        const th = [...document.querySelectorAll('th')].find(e => e.textContent.trim() === '索引状态');
        const row = [...document.querySelectorAll('tr')].find(tr => {
          const td = tr.querySelector('.mat-title');
          return td && td.getAttribute('title') === ${JSON.stringify(longTitle)};
        });
        const badge = row && row.querySelector('.status');
        if (!th || !row || !badge) return null;
        return {
          thWhite: getComputedStyle(th).whiteSpace,
          thH: th.getBoundingClientRect().height,
          badgeW: badge.getBoundingClientRect().width,
          badgeH: badge.getBoundingClientRect().height,
          rowH: row.getBoundingClientRect().height,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      })()`)
      console.log(`  · 524px 实测: ${JSON.stringify(layout)}`)
      ok('T12b 524px 下「索引状态」表头保持单行', layout && layout.thWhite === 'nowrap' && layout.thH <= 40, JSON.stringify(layout))
      ok('T12c 状态徽标保持单行（宽 > 高）', layout && layout.badgeH <= 40 && layout.badgeW > layout.badgeH, JSON.stringify(layout))
      ok('T12d 255 字标题行高 ≤ 120px', layout && layout.rowH <= 120, JSON.stringify(layout))
      ok('T12e 窄屏无横向溢出', layout && layout.overflow <= 1, JSON.stringify(layout))
      await send('Emulation.clearDeviceMetricsOverride')
      await sleep(200)

      // T13 系统减少动态效果偏好必须同时命中媒体查询与实际样式。
      await send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      })
      const reducedMotion = await evaluate(`(() => {
        const el = document.querySelector('button');
        if (!el) return null;
        const style = getComputedStyle(el);
        return {
          matches: matchMedia('(prefers-reduced-motion: reduce)').matches,
          transitionMs: parseFloat(style.transitionDuration) * 1000,
          animationMs: parseFloat(style.animationDuration) * 1000,
        };
      })()`)
      ok(
        'T13 减少动态效果偏好禁用过渡与循环动画',
        reducedMotion && reducedMotion.matches && reducedMotion.transitionMs <= 0.01 && reducedMotion.animationMs <= 0.01,
        JSON.stringify(reducedMotion),
      )
      await send('Emulation.setEmulatedMedia', { features: [] })

      // T7 access 失效后静默续期
      await evaluate(`window.__t.byText('button', '提问问答').click()`)
      ok('T7 本地存在 access / refresh 双令牌', await evaluate(`!!localStorage.getItem('cc_access') && !!localStorage.getItem('cc_refresh')`))
      await evaluate(`localStorage.setItem('cc_access', 'tampered.token.value')`)
      await evaluate(`window.__t.byText('button', '教学材料').click()`)
      const recovered = await evaluate(
        `window.__t.waitFor(() => window.__t.text().includes(${JSON.stringify(uploadName)})).then(() => true).catch(() => false)`,
      )
      ok('T7b access 被篡改后仍能加载数据（自动续期并重放）', recovered)
      ok('T7c 续期后本地令牌已更新', await evaluate(`localStorage.getItem('cc_access') !== 'tampered.token.value'`))

      // T16 教师运行观测：真实数据、加载、错误、空态；截图只保存真实数据页。
      await evaluate(`window.__t.byText('button', '运行观测').click()`)
      const obsReal = await evaluate(`window.__t.waitFor(() =>
        document.querySelector('.obs-page') && document.querySelectorAll('.obs-card').length === 4 && !!document.querySelector('svg[aria-label*="每小时"]') &&
        document.body.innerText.includes('基础问答') && document.body.innerText.includes('接口 P95 与队列深度')
      ).then(() => true).catch(() => false)`)
      ok('T16a 教师观测页展示真实问答、错误率、P95 与队列', obsReal)
      const obsShot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
      writeFileSync('reports/observability-page.png', Buffer.from(obsShot.data, 'base64'))

      await evaluate(`(() => {
        window.__obsOrigFetch = window.fetch.bind(window);
        window.__obsMode = 'normal';
        window.__obsResolve = null;
        window.fetch = (input, init) => {
          const url = typeof input === 'string' ? input : input.url;
          if (typeof url === 'string' && url.endsWith('/api/observability')) {
            if (window.__obsMode === 'delay') return new Promise((resolve, reject) => {
              window.__obsResolve = () => window.__obsOrigFetch(input, init).then(resolve, reject);
            });
            if (window.__obsMode === 'fail') return Promise.resolve(new Response(
              JSON.stringify({ error: { code: 'internal', message: '模拟观测读取失败' } }),
              { status: 500, headers: { 'Content-Type': 'application/json' } },
            ));
            if (window.__obsMode === 'empty') return Promise.resolve(new Response(
              JSON.stringify({ skills: [], requests: [], queue_depth: 0, generated_at: new Date().toISOString() }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ));
          }
          return window.__obsOrigFetch(input, init);
        };
      })()`)
      await evaluate(`window.__t.byText('button', '提问问答').click()`)
      await evaluate(`window.__t.waitFor(() => !!document.querySelector('#q'))`)
      await evaluate(`window.__obsMode = 'delay'; window.__t.byText('button', '运行观测').click()`)
      ok('T16b 初次加载显示加载状态而非空态', await evaluate(
        `window.__t.waitFor(() => document.querySelector('.obs-state[role="status"]')?.innerText.includes('正在汇总') && !document.body.innerText.includes('还没有运行数据'))
          .then(() => true).catch(() => false)`,
      ))
      await evaluate(`window.__obsResolve()`)
      await evaluate(`window.__t.waitFor(() => !!document.querySelector('.obs-page'))`)
      await evaluate(`window.__t.byText('button', '提问问答').click()`)
      await evaluate(`window.__t.waitFor(() => !!document.querySelector('#q'))`)
      await evaluate(`window.__obsMode = 'fail'; window.__t.byText('button', '运行观测').click()`)
      ok('T16c 读取失败显示错误与重新加载', await evaluate(
        `window.__t.waitFor(() => document.querySelector('.obs-state[role="alert"]')?.innerText.includes('模拟观测读取失败') && !!window.__t.byText('button', '重新加载'))
          .then(() => true).catch(() => false)`,
      ))
      await evaluate(`window.__obsMode = 'normal'; window.__t.byText('button', '重新加载').click()`)
      await evaluate(`window.__t.waitFor(() => !!document.querySelector('.obs-page'))`)
      await evaluate(`window.__t.byText('button', '提问问答').click()`)
      await evaluate(`window.__t.waitFor(() => !!document.querySelector('#q'))`)
      await evaluate(`window.__obsMode = 'empty'; window.__t.byText('button', '运行观测').click()`)
      ok('T16d 空数据给出下一步且不生成示例曲线', await evaluate(
        `window.__t.waitFor(() => document.body.innerText.includes('还没有运行数据') && document.body.innerText.includes('先完成一次本班提问或材料上传'))
          .then(() => document.querySelectorAll('.obs-row').length === 0).catch(() => false)`,
      ))
      await evaluate(`window.fetch = window.__obsOrigFetch; window.__obsOrigFetch = null`)

      // T8 登出
      await evaluate(`window.__t.byText('button', '退出登录').click()`)
      const loggedOut = await evaluate(
        `window.__t.waitFor(() => document.querySelector('#u')).then(() => true).catch(() => false)`,
      )
      ok('T8 登出后回到登录页并清空本地会话', loggedOut && (await evaluate(`!localStorage.getItem('cc_refresh')`)))

      // T14 学生只能查看本班材料，不渲染教师上传控件。
      await evaluate(`(() => {
        window.__t.setVal(document.querySelector('#u'), 'student1');
        window.__t.setVal(document.querySelector('#p'), 'student123');
        window.__t.byText('button', '登录').click();
      })()`)
      await evaluate(`window.__t.waitFor(() => document.body.innerText.includes('退出登录'))`)
      ok('T14a 学生不显示观测入口且教师接口返回 403', await evaluate(`(async () => {
        if (window.__t.byText('button', '运行观测')) return false;
        const response = await fetch('/api/observability', {
          headers: { Authorization: 'Bearer ' + localStorage.getItem('cc_access') },
        });
        const body = await response.json();
        return response.status === 403 && body.error?.code === 'forbidden';
      })()`))
      await evaluate(`window.__t.byText('button', '教学材料').click()`)
      await evaluate(`window.__t.waitFor(() => document.body.innerText.includes('班级材料，有序沉淀'))`)
      ok('T14 学生材料视图不显示上传控件', await evaluate(`(() => {
        const uploadButton = window.__t.byText('button', '上传文本');
        return !document.querySelector('#t') && !document.querySelector('#c') &&
          !document.querySelector('#f') && !uploadButton;
      })()`))

      // T14b–T14d 学生只读阅读本班材料，关闭后焦点回归。
      await evaluate(`window.__t.waitFor(() => [...document.querySelectorAll('.mat-title-button')]
        .some(b => b.textContent.includes(${JSON.stringify(unique)})))`)
      const studentRead = await evaluate(`(() => {
        const buttons = [...document.querySelectorAll('.mat-title-button')];
        const btn = buttons.find(b => b.textContent.trim() === ${JSON.stringify(unique)})
                 || buttons.find(b => b.textContent.includes(${JSON.stringify(unique)}));
        if (!btn) return false;
        btn.click();
        return window.__t.waitFor(() => {
          const content = document.querySelector('.material-content');
          return content && content.innerText.includes(${JSON.stringify(marker)});
        }).then(() => true).catch(() => false);
      })()`)
      ok('T14b 学生可打开本班材料并读到完整正文', studentRead)
      ok('T14c 学生阅读面板不含上传与重索引写操作', await evaluate(`(() => {
        const panel = document.querySelector('[role="dialog"]');
        return !!panel && !panel.querySelector('textarea') && !panel.querySelector('input') &&
          !window.__t.byText('button', '上传文本') && !window.__t.byText('button', '重试索引');
      })()`))
      if (studentRead) await evaluate(`document.querySelector('.reader-close').click()`)
      ok('T14d 关闭后焦点回到学生点击的标题按钮', await evaluate(
        `window.__t.waitFor(() => !document.querySelector('[role="dialog"]') && document.activeElement?.classList.contains('mat-title-button'))
           .then(() => true).catch(() => false)`,
      ))

      // T15 阅读面板加载 / 错误重试 / 空正文 / 窄屏（mock 详情请求）
      await evaluate(`window.__t.installFetchMock()`)
      await evaluate(`window.__t.setDetailMode('delay')`)
      ok('T15a 请求中显示「正在读取材料原文…」且不提前显示空态', await evaluate(`(() => {
        if (!window.__t.openReader(${JSON.stringify(uploadName)})) return false;
        return window.__t.waitFor(() => {
          const dialog = document.querySelector('[role="dialog"]');
          const loading = document.querySelector('.reader-loading');
          return dialog && loading && loading.innerText.includes('正在读取材料原文') &&
            !document.body.innerText.includes('材料正文为空') &&
            !document.querySelector('.reader-error') && document.body.style.overflow === 'hidden';
        }).then(() => true).catch(() => false);
      })()`))
      await evaluate(`window.__t.resolveDetail()`)
      ok('T15b 详情返回后显示正文', await evaluate(
        `window.__t.waitFor(() => (document.querySelector('.material-content')?.innerText || '').includes(${JSON.stringify(unique + 'F')})).then(() => true).catch(() => false)`,
      ))
      await evaluate(`document.querySelector('.reader-close').click()`)
      await evaluate(`window.__t.waitFor(() => !document.querySelector('[role="dialog"]')).catch(() => false)`)

      await evaluate(`window.__t.setDetailMode('fail')`)
      ok('T15c 读取失败显示可读错误与「重试读取」', await evaluate(`(() => {
        if (!window.__t.openReader(${JSON.stringify(uploadName)})) return false;
        return window.__t.waitFor(() => {
          const err = document.querySelector('.reader-error');
          return err && err.innerText.includes('暂时无法读取这篇材料') && err.innerText.includes('模拟读取失败') &&
            !!window.__t.byText('button', '重试读取');
        }).then(() => true).catch(() => false);
      })()`))
      await evaluate(`window.__t.setDetailMode('normal')`)
      await evaluate(`window.__t.byText('button', '重试读取').click()`)
      ok('T15d 点击「重试读取」后恢复正文', await evaluate(
        `window.__t.waitFor(() => (document.querySelector('.material-content')?.innerText || '').includes(${JSON.stringify(unique + 'F')})).then(() => true).catch(() => false)`,
      ))
      await evaluate(`document.querySelector('.reader-close').click()`)
      await evaluate(`window.__t.waitFor(() => !document.querySelector('[role="dialog"]')).catch(() => false)`)

      await evaluate(`window.__t.setDetailMode('empty')`)
      ok('T15e 空正文显示「材料正文为空」且不渲染正文块', await evaluate(`(() => {
        if (!window.__t.openReader(${JSON.stringify(uploadName)})) return false;
        return window.__t.waitFor(() => document.querySelector('.reader-empty')?.innerText.includes('材料正文为空'))
          .then(() => !document.querySelector('.material-content')).catch(() => false);
      })()`))
      await evaluate(`document.querySelector('.reader-close').click()`)
      await evaluate(`window.__t.waitFor(() => !document.querySelector('[role="dialog"]')).catch(() => false)`)
      await evaluate(`window.__t.setDetailMode('normal')`)

      await evaluate(`window.__t.openReader(${JSON.stringify(unique)})`)
      await evaluate(`window.__t.waitFor(() => !!document.querySelector('[role="dialog"] .material-content')).catch(() => false)`)
      await send('Emulation.setDeviceMetricsOverride', { width: 524, height: 900, deviceScaleFactor: 1, mobile: false })
      await sleep(300)
      const readerLayout = await evaluate(`(() => {
        const panel = document.querySelector('.reader-panel');
        const body = document.querySelector('.reader-body');
        const content = document.querySelector('.material-content');
        if (!panel || !body || !content) return null;
        const r = panel.getBoundingClientRect();
        return {
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          left: Math.round(r.left),
          right: Math.round(r.right),
          width: Math.round(r.width),
          overflowY: getComputedStyle(body).overflowY,
          contentOverflow: content.scrollWidth - content.clientWidth,
        };
      })()`)
      console.log(`  · 阅读面板 524px 实测: ${JSON.stringify(readerLayout)}`)
      ok(
        'T15f 524px 阅读长正文无页面级横向溢出且内容区可滚动',
        readerLayout && readerLayout.overflow <= 1 && readerLayout.left >= -1 && readerLayout.right <= 525 &&
          readerLayout.overflowY === 'auto' && readerLayout.contentOverflow <= 1,
        JSON.stringify(readerLayout),
      )
      await send('Emulation.clearDeviceMetricsOverride')
      await sleep(200)
      await evaluate(`document.querySelector('.reader-close').click()`)
      await evaluate(`window.__t.waitFor(() => !document.querySelector('[role="dialog"]')).catch(() => false)`)
      await evaluate(`window.__t.restoreFetch()`)

      await workspaceStates({ evaluate, send, base: BASE, ok })
      await send('Page.navigate', { url: BASE + '/swagger.html' })
      const docsOK = await evaluate(`(async () => {
        const wait = async (fn) => {
          const end = Date.now() + 15000;
          while (Date.now() < end) { const value=fn(); if(value) return value; await new Promise(r=>setTimeout(r,100)); }
          return null;
        };
        for(const [path,key] of [['/api/agents','items'],['/api/threads','items'],['/api/practices','items'],['/api/mcp/calls','items'],['/api/materials','materials']]){
          const op = await wait(() => [...document.querySelectorAll('.opblock-get')].find(el => el.querySelector('.opblock-summary-path')?.dataset.path === path));
          if (!op) return false;
          op.querySelector('button.opblock-summary-control').click();
          const edit = await wait(() => op.querySelector('.try-out__btn')); if (!edit) return false;
          edit.click(); const execute=await wait(() => op.querySelector('button.execute')); if (!execute) return false;
          execute.click();
          const success=await wait(() => /200/.test(op.querySelector('.live-responses-table tbody .response-col_status')?.textContent || '') && op.querySelector('.live-responses-table')?.textContent.includes(key));
          if(!success)return false;
        }
        return true;
      })()`)
      ok('T17 本机 Swagger 实际试调材料、助手、会话、作业和 MCP 留痕均返回 200', docsOK)

      console.log(`\n== 合计: ${passed} 通过, ${failed} 失败 ==`)
    } finally {
      close()
    }
  } finally {
    chrome.kill()
    await sleep(300)
    rmSync(userDataDir, { recursive: true, force: true })
  }

  process.exit(failed > 0 ? 1 : 0)
}

async function waitForTarget() {
  for (let i = 0; i < 100; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json())
      const target = list.find((t) => t.type === 'page')
      if (target?.webSocketDebuggerUrl) return target.webSocketDebuggerUrl
    } catch {
      /* 还没起来 */
    }
    await sleep(200)
  }
  throw new Error('无法连接到 Chrome 调试端口')
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl)
    let id = 0
    const pending = new Map()
    const listeners = new Map()

    ws.addEventListener('open', () => {
      const send = (method, params = {}) =>
        new Promise((res, rej) => {
          const mid = ++id
          pending.set(mid, (m) => (m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result)))
          ws.send(JSON.stringify({ id: mid, method, params }))
        })

      const evaluate = async (expression) => {
        const r = await send('Runtime.evaluate', {
          expression,
          awaitPromise: true,
          returnByValue: true,
        })
        if (r.exceptionDetails) {
          throw new Error(r.exceptionDetails.exception?.description || '页面脚本异常')
        }
        return r.result.value
      }

      const on = (method, cb) => {
        const arr = listeners.get(method) || []
        arr.push(cb)
        listeners.set(method, arr)
      }

      resolve({ send, evaluate, on, close: () => ws.close() })
    })
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data)
      if (m.id) {
        const cb = pending.get(m.id)
        if (cb) {
          pending.delete(m.id)
          cb(m)
        }
        return
      }
      const cbs = listeners.get(m.method)
      if (cbs) cbs.forEach((cb) => cb(m.params))
    })
    ws.addEventListener('error', reject)
  })
}

main().catch((e) => {
  console.error('端到端脚本异常：', e.message)
  process.exit(1)
})
