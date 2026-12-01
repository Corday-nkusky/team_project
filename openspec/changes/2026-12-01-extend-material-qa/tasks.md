# 开发与验收清单

勾选项附本轮执行命令和可观察结果。完整证据在 [课程验收记录](../../../reports/course-acceptance-2026-12-01.md)。Go 命令从 `backend/` 运行，其余命令从仓库根目录运行。

## 1. 讲义下载与检索

- [x] 1.1 扩展上传事务和材料详情，提供带鉴权的附件下载，包括仅存正文的旧记录。verify: 在一次性 MySQL 8.4 提供 `MYSQL_TEST_ADDR`、`MYSQL_TEST_PASSWORD`，运行 `go test -count=1 -v -tags=mysqlintegration ./internal/store` 及 `python apitest/run_all.py`。MR3.1–MR3.3 全部出现，同附件重复上传、不同原件复用索引、回滚后零残留、下载摘要及 401/404 均符合预期，同时回归 32 MiB 上传上限。
  - 实测 2026-12-01　`python apitest/run_all.py` 的 MR3.1–MR3.3 验明两份同正文 PDF 和 Markdown 的文件名、字节、摘要、去重、401/404 与旧正文；`go test -tags=mysqlintegration -count=1 ./internal/store` 强制附件插入失败后材料、附件和任务残留均为 0。`go test ./internal/httpapi` 的 32 MiB 上限用例通过。
- [x] 1.2 接通三种检索模式和切片位置回填。为旧数据执行可重复的回填并核对包含重复句的中文材料。verify: 运行 `go test -count=1 -v ./internal/retrieval ./internal/qa ./internal/httpapi` 及 `python apitest/run_all.py`。KS1.1–KS1.3 出现，关键字的问句嵌入计数为零，默认与显式混合一致，B 班独有事实在 A 班两次均为空。
  - 实测 2026-12-01　`go test -count=1 ./internal/retrieval ./internal/qa ./internal/httpapi` 通过中文重复片段定位、零字面交集的向量命中、关键字嵌入计数不变。真实 MySQL 连跑两次迁移仅排一条回填任务。接口对同一检索比较默认与显式混合，B 班独有词和夹带班号的两次 A 班检索均为空。
- [x] 1.3 在材料页加入搜索、模式选择、原文高亮和下载。verify: 运行 `node scripts/e2e-ui.mjs`，新断言覆盖 MR3.1、MR3.2 和 KS1.1。单独在隔离环境运行 `python scripts/verify-search-recovery.py --project campusclaw-material-qa` 停启 Qdrant 复跑 KS1.2，再恢复服务复跑，保存成功、503 和恢复后的三组结果。
  - 实测 2026-12-01　`node scripts/e2e-ui.mjs` 从文件选择器上传 Markdown，再点阅读器下载并逐字节对齐，同轮纯文本材料只显示正文。`python scripts/verify-course-ui.py --record` 从检索点开原文高亮。在独立 Compose 项目暂停 Qdrant 后，关键字、向量、混合分别返回 200、503、503；恢复后真实三模式检索均定位到原文。

## 2. 本班助手配置

- [x] 2.1 增加助手和绑定表、教师配置接口、学生可选列表及对应表单。verify: 运行 `python apitest/run_all.py`、`node scripts/e2e-ui.mjs`。TA1.1、TA1.3 覆盖重登后读回配置、启停、学生禁写、跨班和失败事务保留原值。
  - 实测 2026-12-01　`python apitest/run_all.py` 验证学生列表只有 id/name、学生修改 403、外班绑定更新完整回滚、停用后无法新建或续发。`node scripts/e2e-ui.mjs` 验证配置页面加载、失败重试和正常数据；教师和学生分别通过真实浏览器登录。
- [x] 2.2 在助手级问答准备逻辑中落实材料过滤、技能适用条件与默认角色。verify: 运行 `go test -count=1 -v ./internal/skill ./internal/qa ./internal/httpapi`。TA1.2 对照两助手实际模型输入及两路候选集，覆盖停用、同分、零匹配、空角色与空材料绑定。第 3 项联调时从学生界面再验一次。
  - 实测 2026-12-01　`go test -count=1 ./internal/skill ./internal/qa ./internal/httpapi` 验证自定义与默认系统角色、实际选中指令、停用、零匹配、同分取较小编号以及限定候选。`python apitest/run_all.py` 的两份讲义各有独立命中，撤回全部绑定后没有引用；学生页面在演示中显示所选助手。

## 3. 连续追问

- [x] 3.1 增加会话和轮次表、个人会话列表、历史读取、创建及发送接口。verify: 运行 `python apitest/run_all.py`。H4.1、H4.2、H4.5 覆盖首次绑定、夹带另一助手标识、停用、同班他人及外班 404，升级前的旧记录和旧接口仍可用。
  - 实测 2026-12-01　`python apitest/run_all.py` 的 H4.1/H4.2 可从学生会话读取助手与来源，夹带另一助手标识无效；同班其他人、外班均与不存在对象同形 404。停用后历史仍可读。旧问答、个人记录分别通过 Go e2e 与 Chrome 引用回看。
- [x] 3.2 接入有界历史、当轮检索和 SSE，按客户端消息标识去重。verify: 运行 `go test -count=1 -v ./internal/httpapi ./internal/qa`、`go test -count=1 -v -tags=mysqlintegration ./internal/store` 及 `python apitest/run_all.py`。H4.3、H4.4 能复现撤回依据、新会话隔离、并发冲突、中断与重试只落一轮。
  - 实测 2026-12-01　`go test -count=1 -tags=mysqlintegration ./internal/store` 对同会话保留、拒绝竞争、中断及旧写入做了真实事务断言，重试后历史仅一条。`python apitest/run_all.py` 确认客户端标识重放返回同答复、空绑定无引用、两个会话独立。
- [x] 3.3 接通学生页面的新建、续问、刷新恢复及当轮引用。verify: 运行 `node scripts/e2e-ui.mjs` 并用同一 A1 账号复跑 H4.1。用两个会话分别首问青栎和蓝槐，再发完全相同的追问，对应回答须为 3 次和 7 次且能打开各自讲义，刷新后能完成第三轮。
  - 实测 2026-12-01　`python scripts/verify-course-ui.py --threads-only` 真实 Chrome 完成青栎和蓝槐各三轮：首问 2 m／4 m，相同的追问回答 3 次／7 次，出处分别能点开，刷新后第三轮仍可发。见 reports/course-multiturn-browser.log。

## 4. 会话内的 MCP 工具选择

- [x] 4.1 为网关适配器和宿主增加工具声明、带调用标识的模型提议、结构化参数验证、工具消息回传及轮次上限。verify: 运行 `go test -count=1 -v ./internal/llm ./internal/mcpclient ./internal/httpapi`。MC6.1–MC6.3 的可控网关对照覆盖零次、两种正确参数、同轮多工具、连续多轮、服务断开与无效参数零执行，超限正常结束。
  - 实测 2026-12-01　`go test -count=1 ./internal/llm ./internal/mcpclient ./internal/httpapi` 校验结构化参数、过滤、两轮工具消息和总量上限。可控服务收到三次合法请求，第四个提议参数非法、没有执行；模型收到带调用标识的工具结果。真实模型另验零调用与两种成功调用。
- [x] 4.2 将 SSE、学生消息和教师调用记录关联，接入教师回查页面。verify: 运行 `python apitest/run_all.py` 及 `node scripts/e2e-ui.mjs`。MC6.4 验证同一会话和轮次、三种状态及班级隔离。正向用例只接受 `ok`。无网关的显式绑定另行回归。
  - 实测 2026-12-01　`python apitest/run_all.py` 在真实服务将 SSE、历史消息和教师记录的会话／消息标识对齐，学生回查 403。传输层可控回归逐项比较同一轮次的 SSE 与留痕，得到 ok、ok、error、denied。无网关在独立实例跑显式绑定。
- [x] 4.3 在支持工具调用的真实网关和 Compose 自建 MCP 上复跑 MC6.1。verify: 从 A1 会话发查阅、换算、引导三题，用脱敏的工具声明和选择摘要、工具服务执行计数、SSE、教师记录交叉核对，分别证实零调用、正确算出 200 cm、引导工具成功。任何跳过或仅用桩运行均保留为待验。
  - 实测 2026-12-01　`QA_REAL_MODEL=1 python apitest/run_all.py` 使用与 Compose MCP server 相连的实际模型，对三种问题分别记录零调用、unit_convert 唯一成功并给出 200 cm、formula_hint 成功。正例要求 ok 无降级。证据见 reports/course-api.log 的 MC6.1 与 MC6.4。

## 5. 联调与评审

- [x] 5.1 同步各新增接口的鉴权、请求、流式事件、返回与错误码到 OpenAPI，补可追溯矩阵及并发、事务、权限三查。verify: 打开 `/swagger.html` 分别试调每组接口，逐个对照场景编号、HTTP 内容、数据库、报告和规则文件。记录隔离数据、命令、结果与证据位置，所有新增场景至少有一条断言。用 `node scripts/e2e-ui.mjs` 覆盖各改动页面的加载、空、错误、正常四态及重试入口。
  - 实测 2026-12-01　`node scripts/e2e-ui.mjs` 在随镜像提供的 Swagger 中实际调用材料、助手、会话、作业与 MCP 五组接口并得到 200；助手、会话、作业、审计与材料页面各有按状态验证。36 路径、44 个方法均有对应接口脚本；见 docs/traceability.md、reports/risk-*.md 与 reports/course-browser.log。
- [x] 5.2 运行集成门禁并核对实测证据。verify: `npm --prefix frontend run build`、`node scripts/quality-gate.mjs --with-e2e`、`node scripts/security-gate.mjs`、`python apitest/run_all.py`、`node scripts/e2e-ui.mjs`、`node scripts/evaluate-qa.mjs`、`openspec validate --all --strict` 全部退出 0。对照本清单确认指定断言已实际执行。
  - 实测 2026-12-01　前端生产构建、质量与安全门禁、Go e2e、竞态检测均退出 0。真实模型 HTTP 165/165、无网关 HTTP 159/159、Chrome 62/62、15 题事实评测 15/15、OpenSpec 17/17。原件浏览器下载、本轮两个会话、模型自主调用与恢复实验均有独立记录。
- [ ] 5.2a 另一位团队成员独立复验。verify: `docs/lesson-07/peer-review.md` 的本轮表填入实测提交、人员、日期、结果与结论。
- [ ] 5.3 四项验收经签字后归档，更新主规约。verify: `openspec archive 2026-12-01-extend-material-qa` 后，归档目录和五项主能力增量均可找到，`openspec validate --all --strict` 退出 0。
