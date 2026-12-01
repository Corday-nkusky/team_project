# CampusClaw 课程小组项目报告

**仓库** [Corday-nkusky/team_project](https://github.com/Corday-nkusky/team_project)　**演示** [本地 MP4](reports/campusclaw-demo.mp4)。百度网盘或北大网盘下载地址待小组账户上传后填写。

**分工** 按仓库作者标识，Corday 负责规约、基线与验收记录，Corday-nkusky 负责模型、检索、异步索引、技能与 MCP，Aria 负责真实网关及跨平台 E2E（提交 `8ce3a42`）。12 月 1 日的扩展由 Codex 实现并自测，独立同伴评审待签。

## 1. 一句话介绍

教师用本班讲义配置助手、出题和改分，学生能从回答的引用回到讲义，交卷后根据讲解订正原答。每个班级只能读写自己的资料，学生的会话和答卷还按本人隔离。

## 2. AI 写了什么

早期使用 Qoder Agent，本轮使用 Codex。除后端与页面外，AI 编写了 OpenSpec 的正常与失败场景、接口及浏览器用例、并发和事务检验、容器与门禁配置、可复验记录。[变更规约](openspec/changes/2026-12-01-extend-material-qa) · [接口测试](apitest/cases/api) · [自动化](scripts) · [部署配置](deploy)。两份 Harness 入口列出接口、业务、数据库、公共函数、错误处理、安全、性能七类检查及判据。[AGENTS.md](AGENTS.md) · [Cursor 规则](.cursor/rules/campusclaw.mdc)

## 3. 审核记录

三次既有审核分别留有对象、手段、判据和结果。[审核一](reports/review-01.md) · [审核二](reports/review-02.md) · [审核三](reports/review-03.md)。本次真实浏览器还发现：学生的作答已在库中，但查看本题答卷返回 403。对照所有者规则修正路由，加入回归断言，再用学生账号完成订正。[本轮记录](reports/review-04.md)

## 4. 高风险三查

并发检查覆盖会话争用、租约失效和重复交卷；事务检查用真实 MySQL 强制入队失败，验证无半份答卷；权限检查分别换学生、同班其他账号及外班账号读取记录。机器分和教师分分别保存，晚到的初评不会覆盖教师复核。[并发](reports/risk-concurrency.md) · [事务](reports/risk-transaction.md) · [权限](reports/risk-authz.md) · [数据库实测](reports/course-mysql.log)

## 5. 门禁与演示

启动项目后，在仓库根目录依次运行 `node scripts/make-check.mjs` 和 `node scripts/make-check.mjs security`，对应 CI 的 `make check` 与 `make check-security`。真实模型接口测试 165/165，无网关对照 159/159，浏览器回归 62/62，材料评测 15/15。演示包含实际命令输出、教师选段出题、学生检索及连续会话、异步交卷、教师改分、学生订正和手机视口换班 404。[干净目录一键启动](reports/course-clean-start.log) · [门禁先红后绿](reports/gate-red-green.md) · [本轮验收](reports/course-acceptance-2026-12-01.md) · [视频](reports/campusclaw-demo.mp4)

## 6. 复盘

代价最大的一次返工是从固定长度切片、全表打分改为结构切片、BM25、向量召回、融合和精排。历史重索引完成 56/98 篇时曾因模型额度中断，后续为索引加入可重投任务，并将问答的兜底与显式向量检索的失败分开验证。班级列表缓存的同参数 A/B 在并发 4 时将 P95 从 4 ms 降到 2 ms。本轮将作业受理、状态查询和检索拆开计时，避免把模型批改时间计入入队吞吐。[压测与改进](reports/bench.md)

外部交付仍需公网地址、管理员启用主干必需检查、独立同伴签字、三名真实用户反馈、实体手机复验和网盘／课堂派回执。[逐项状态](reports/course-acceptance-2026-12-01.md)
