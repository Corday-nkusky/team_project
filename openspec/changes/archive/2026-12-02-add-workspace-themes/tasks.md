## 1. 实现与验证

- [x] 1.1 完成两款主题、首页与角色入口。verify: 浏览器实测师生角色、首页与窄屏断言。
  - 实测 2026-12-02。生产包使用本机预览端口 5174，代理演示班级后端 18086。运行 `BASE=http://127.0.0.1:5174 node scripts/e2e-ui.mjs --themes-only`，教师可见三项管理、学生可见三项学习入口，两款主题在 320px 均无页面横向溢出。另在 150% 缩放下检查桌面首页和设置面板。
- [x] 1.2 完成设置、键盘操作、偏好持久化和失败降级。verify: 浏览器实测输入保留、刷新和存储异常断言。
  - 实测 2026-12-02。同一浏览器测试共 14 项通过、0 失败。方向键切换和 Escape 关闭后焦点恢复，原输入节点及内容保留。刷新恢复选择，未知值、读写受限均可操作，写失败提示已验证。
- [x] 1.3 验证生产构建、OpenSpec 和质量门禁。verify: npm run build、openspec validate --all --strict、node scripts/quality-gate.mjs。
  - 实测 2026-12-02。frontend 执行 `npm run build` 成功，立绘随包输出。归档前 `openspec validate --all --strict` 共 18 项通过。`GO_BIN=D:/tools/go/bin/go.exe node scripts/quality-gate.mjs` 退出 0。
