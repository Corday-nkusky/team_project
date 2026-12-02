## 实现与验证

- [x] 1. 恢复图片、调整取景并更新署名。verify: 概念稿源图与构建资源的 SHA-256 相同；浏览器显示封面和缩略图，模拟插画缺失后仍能进入教学材料页。
  - 实测 2026-12-02。用 Get-FileHash 核对原始 PNG 和 Vite 输出，SHA-256 均为 `214f09ffc771786dcf62a497c961ec0d41d000c354721b190f3aa139b5a7eab2`。Chrome 读取首页和设置的实际背景资源并核对字节摘要。禁用缓存并拦截图片后仍可打开教学材料。
- [x] 2. 核查生产构建、规约和质量门禁。verify: npm run build、openspec validate --all --strict、node scripts/quality-gate.mjs 退出 0。
  - 实测 2026-12-02。frontend 下运行 `npm run build` 成功。归档前严格校验 18 项通过，`GO_BIN=D:/tools/go/bin/go.exe node scripts/quality-gate.mjs` 成功。
- [x] 3. 将刊物排版应用于登录封面、班级目录及内页。verify: 登录与首页刊名、问答编辑、材料列表的浏览器断言通过，核对真实页面宽屏与窄屏效果。
  - 实测 2026-12-02。`BASE=http://127.0.0.1:5174 node scripts/e2e-ui.mjs --themes-only` 在真实师生账号上连续两轮各 20 项通过。人工核对登录、主页、问答和阅读面板，导出 2560 × 1440 原尺寸截图，并检查 320px 首页与 360px 登录页。
