# 实施清单

- [x] 完成班级主页、审计筛选及三项真实时间序列。verify: CD1.1 接口加真实浏览器复核。
  - 实测 2026-12-01　`python apitest/run_all.py` CD1.1 通过权限、成员、时间范围、基于真实批改事件的时间序列及队列断言。浏览器实录显示本班师生首页、三项技能、审计和 P95（reports/course-demo.log）。
- [x] 完成换班、作业和任务轮询，迁移并验证令牌加密。verify: CD2.1、CD2.2 在隔离实例逐项通过。
  - 实测 2026-12-01　`python scripts/verify-course-ui.py --record` 用手机视口交卷 202、轮询到终态并换班重查 404。`go test -count=1 -tags=mysqlintegration ./internal/store` 通过老令牌迁移、重复执行、换地址清除；`go test ./internal/store` 校验篡改或错班解密失败。
- [x] 核对线上课程、执行门禁和回归，生成不超过三分钟的演示并同步报告。verify: 实际测试退出码、视频时长与可读画面、报告路径能复核。
  - 实测 2026-12-01　读取课程官网项目页、第 5–10 课任务清单和第 11 课评分/交付课件，结论详见 reports/course-acceptance-2026-12-01.md。两条门禁退出 0；`python scripts/verify-course-ui.py --record` 生成 87.5 秒 H.264 视频，FFmpeg 全片解码成功，已抽检四帧并配六节报告。随后从 `360571b93b70` 克隆到没有本地配置的新目录，`node scripts/up.mjs` 退出 0，健康版本对应提交，全部 159 个无网关接口断言通过。见 reports/course-clean-start.log。
- [x] 验证独立 H5 页面的跨域预检并保留业务鉴权。verify: CD2.3 的获准来源 204、匿名业务 401、未获准来源／方法／请求头 403 在 HTTP 和 Go 断言中均能复查。
  - 实测 2026-12-01　`go test ./internal/config ./internal/httpapi` 通过精确来源与权限用例。`python scripts/verify-course-ui.py --h5-cross-origin` 在两个不同的真实浏览器来源验证允许的 H5 登录并读本班作业、其他来源被拒；并有接口套件的 204／401／403 对照，见 reports/course-h5-cors.log。
- [ ] 实际同伴评审后归档。verify: 评审人和结论齐全，严格校验通过。
