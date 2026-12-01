# 讲义随堂练习与订正

## 设计核查

- [x] 1. 核对课程原文、当前基线和提案场景。verify: OpenSpec 对本提案及全仓严格校验退出 0，所有 Scenario 含 GIVEN、WHEN、THEN，报告与设计的本地文件链接均可打开。
  - 实测 2026-12-01：`npx.cmd --yes --registry=https://registry.npmjs.org @fission-ai/openspec@latest validate --all --strict` 输出 15 passed、0 failed，含本 change，退出 0。用 Python 逐文件校验 6 份 Markdown，5 条 Requirement、12 个场景的三个步骤顺序正确，7 条任务都有 verify，59 处本地链接全部可解析。

## 实施与验收

- [x] 2. 落地讲义出题、师生视图与增量迁移。verify: 接口 e2e 的 MP1.1、MP1.2 断言 201、403、404、400 与私有字段不可见，重复执行迁移成功。
  - 实测 2026-12-01　`python apitest/run_all.py` 在两个班验证 MP1.1/MP1.2 的发布、无权限、无效选段及相同 404；学生视图不含评分要点。`go test -tags=mysqlintegration -count=1 ./internal/store` 两次执行增量迁移通过。
- [x] 3. 接入提交、任务查询与消费者。verify: 真实 MySQL 下 MP2.1–MP2.3 验证并发只产生一份答卷及任务、截止后重试、回滚、停机恢复及本人权限。
  - 实测 2026-12-01　`python scripts/verify-practice-queue.py --project campusclaw-material-qa` 停消费者时 12 个并发请求共用一份回执，提交 P95 13.6 ms，恢复后单份答卷只成功批改一次。`go test -tags=mysqlintegration -count=1 ./internal/store` 验证超期重试、他人读不到及入队失败整笔回滚。见 reports/course-practice-queue.log。
- [x] 4. 接入初评、教师复核和技能路由。verify: MP3.1–MP3.3、SK3.1–SK3.2 在受控模型下逐项验证教师分优先、过期领取与复核版本、无效引用、关闭与失败均不产生伪造分数。
  - 实测 2026-12-01　`go test -count=1 ./internal/qa` 覆盖无效分数、引用和错误结果；真实 MySQL 测试废弃过期领取，验证教师 8 分不被后完成的机器 4 分覆盖。真实网关的 MP3.1 引文可逐字截取，无网关对照分支保留明确状态。持续不可达的隔离消费者在真实库中累计 3 次后 failed，教师复核接手，原答保留。详见 reports/course-mysql.log、course-api.log、course-ci-api.log 和 course-grading-outage.log。
- [x] 5. 接入错因讲解、订正与观测页。verify: MP4.1–MP4.2 及 SK3.1 的浏览器与接口断言通过。固定题中以教师专用标记检查提示和学生响应，标准答案全文与该标记均不得出现。学生可回原文、他人不能代写，三种技能各有时间序列。
  - 实测 2026-12-01　`python apitest/run_all.py` 的 MP4.1/MP4.2 验证私有批改标记不返回、他人不能订正、原答保留、重复订正幂等；CD1.1 从真实事件构成趋势。`python scripts/verify-course-ui.py --record` 点开原文并通过浏览器完成订正及观测页走查。
- [x] 6. 补齐 OpenAPI、负向用例和可追溯矩阵，集成两条 CI 门禁。verify: make check、make check-security、接口及浏览器 e2e 全部退出 0，规约场景逐一映射到断言，原始结果可回查。
  - 实测 2026-12-01　`node scripts/make-check.mjs` 和 `node scripts/make-check.mjs security` 均退出 0，门禁名与 CI 一致。`node scripts/quality-gate.mjs --with-api --with-e2e` 覆盖实际接口、性能预算及 Go e2e。`node scripts/e2e-ui.mjs` 实际试调五组 Swagger 并通过。见 reports/course-quality.log、course-security.log、course-browser.log 与 docs/traceability.md。
- [ ] 7. 完成同伴交叉验收和归档。verify: 另一位成员从干净目录重跑提交、复核、越权流程并签署评审记录，随后 openspec archive 成功且主规约严格校验通过。
