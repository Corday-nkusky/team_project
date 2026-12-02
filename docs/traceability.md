# 可追溯矩阵（规约场景 → 用例）

> 课程第 10 课要求：每个规约场景至少一条用例，空着的场景优先补。
> 统计（2026-11-17）：9 份主规约共 **138** 个 Scenario；Go 测试函数 **115** 个、e2e 断言 **85** 个，另有 Node/浏览器脚本。
> 用法：改规约先改本表；改用例先查本表。未覆盖的标“—”并在文末列缺口。

## auth-upload（20 场景）

| 场景 | 用例 |
| --- | --- |
| R1.1–R1.7 登录 / 令牌 / 轮换 / 登出 | `backend/internal/httpapi/auth.go` 相关单测；`backend/cmd/e2e/main.go` :179-211（401/403/令牌轮换/登出失效） |
| R2.1–R2.3 上传与角色 | `materials_test.go`；e2e :219（学生上传 403） |
| R3.1–R3.8 材料与索引状态 | `internal/httpapi/materials_test.go`、`internal/qa/qa_test.go`；e2e 上传→索引 ready 链路 |
| R4.1–R4.2 输入边界 | e2e `checkHTTPContract`（500 :500）：413/415/尾随 JSON/未知路径 404 |

## knowledge-retrieval（24 场景）

| 场景 | 用例 |
| --- | --- |
| R5.1–R5.9 检索与依据门槛 | `internal/qa/qa_test.go`、`internal/retrieval/*_test.go`；e2e R5.2 未命中、R2.2 跨班检索 |
| R5.10–R5.11 技能叠加 | `internal/skill/skill_test.go`（`TestEnabledSkillComposesPrompt`、`TestReaderFailureDegradesToBase`）；apitest `cases/api/ask/POST.py` |
| R6.1–R6.6 流式与中断 | `backend/internal/httpapi/ask_test.go`（SSE 帧 / 中断 / 降级 / done id） |
| R7.1–R7.7 引用回看 | `ask_test.go` `citationFilter`；`scripts/verify-history-ui.mjs`（U3/U6 全文与高亮）；e2e 引用逐条校验 |

## runtime-baseline（27 场景）

| 场景 | 用例 |
| --- | --- |
| R8.1–R8.6 配置外置 | `internal/config/config_test.go`（缺失 / 示例值 / 短密钥 / 非法端口） |
| R9.1–R9.5 健康与依赖 | `router_test.go`（`TestHealthOK`、`TestHealthReportsLLMModels`、降级 503） |
| R10.1–R10.6 日志与 request id | `middleware.go` + e2e R10 请求标识透传用例 |
| R11.1–R11.5 错误体与 HTTP 契约 | `response_test.go`、`router_test.go`；e2e `checkHTTPContract` |
| 问答压测：正常回答、无依据拒答和 HTTP 200 后失败 | [流式回归与 CLI 退出码测试](../scripts/bench-ask-stream.test.mjs) |
| R12.1–R12.3 可复现启动 | `scripts/up.mjs` + `reports/async-criteria.md` 真机启动记录 |

## async-indexing（27 场景）

| 场景 | 用例 |
| --- | --- |
| A1.2、A1.4 任务写入回滚与原请求重试 | [TestUploadRollbackAndRetry](../backend/internal/store/upload_rollback_test.go)；[MySQL 复跑说明](../reports/risk-transaction.md) |
| A4.4 同班并发上传 | `scripts/async-criteria.mjs --criterion concurrent`；[真实请求与最终计数](../reports/concurrent-uploads.md) |
| A1–A3 幂等与事务性发件箱 | `internal/store/tasks_test.go`；`reports/risk-concurrency.md`、`reports/risk-transaction.md`（真机输出） |
| A4–A6 worker 抢占 / 租约 / 重试 | `internal/indexer/*_test.go`；`reports/async-criteria.md` 判据二（停 worker / 恢复） |
| A7–A9 状态机与终态 | e2e 轮询任务终态；`scripts/verify-h5.mjs` 第 3 步（pending→running→succeeded） |

## ask-history（10 场景）

| 场景 | 用例 |
| --- | --- |
| H1.1–H1.4 历史只读查询 | `internal/httpapi/conversations_test.go`（隔离 / 排序 / 上限 / 空 / 非法 limit / 查询失败不伪装空） |
| H2.1–H2.3 历史面板 | `scripts/verify-history-ui.mjs`（U1/U2/U3） |
| H3.1–H3.3 done 回执 | `ask_test.go`（`TestAskDoneCarriesConversationID` 等） |

## material-reading（10 场景）

| 场景 | 用例 |
| --- | --- |
| MR1.1–MR1.4 材料详情 | `materials_test.go`；e2e :309（无令牌详情 401） |
| MR2.1–MR2.6 阅读面板 | `scripts/verify-history-ui.mjs`（U3 全文 2400 字 / 高亮 342 字、U4 Esc、U5 材料页共用） |

## learning-workspace（8 场景）

| 场景 | 用例 |
| --- | --- |
| LW1.1–LW4.2 学习工作台 | 本轮未改；见 `openspec/specs/learning-workspace/spec.md` 与历史 change `2026-10-31-refine-learning-workspace/tasks.md` 的实测记录 |

## skills（5 场景，本次新增）

| 场景 | 用例 |
| --- | --- |
| SK1.1 教师新建列出 | `apitest/cases/api/skills/{GET,POST}.py`；`internal/httpapi/skills_test.go` |
| SK1.2 学生与跨班 | `TestUpsertSkillStudentForbidden`(403)、`TestDeleteSkillCrossClass404`(404) |
| SK2.1 开关行为差异 | `internal/skill/skill_test.go`（`TestDecorateFallbackDiffersBySwitch`）；apitest 端到端 |
| SK2.2 无技能逐字不变 | `TestNoSkillReturnsBasePromptVerbatim` |
| SK2.3 配置故障降级 | `TestReaderFailureDegradesToBase` |

## mcp-tools（11 场景，本次新增）

| 场景 | 用例 |
| --- | --- |
| MC1.1–MC1.2 三方法与令牌 | 真机 curl 5.1 节（health / 无令牌 -32001 / initialize / tools/list / 两个 call / method_not_found）；`internal/mcpclient/host_test.go` |
| MC2.1–MC2.2 登记连接 | `apitest/cases/api/mcp/servers/POST.py`（登记/连接/重复不翻倍/断开）；单测令牌不回传、跨班 404 |
| MC3.1–MC3.3 引用校验与编排 | `TestCheckToolRef`、`TestValidateRefs`、`TestValidateArguments`、`TestExecuteOK`、`TestExecuteFiltersInstruction`、`TestWithinLimits`；apitest 端到端 |
| MC4.1–MC4.2 调用记录 | `TestListMCPCallsInvalidLimit`、`TestMCPCallsHaveFiveFields`、`TestStudentCannotListMCPCalls` |
| MC5.1–MC5.2 Swagger/apitest | `/swagger.html` + `/openapi.json`（16 路径）；`python -m py_compile` 全通过 |

## 早期验收记录（11 月基线）

- LW1–LW4：本轮未重跑学习工作台用例（无改动），沿用历史 change 的实测记录。
- 浏览器端 XSS 判定（看页面源码）与 CSRF SameSite 确认：未做真机截图，见 `reports/security-fix-log.md` SEC-08 黄判。
- apitest 端到端（连接→保存技能→提问→记录）已真机跑通 42/42，H5 四步链路全绿；原始输出见 `reports/apitest-run.log`、`reports/verify-h5.log`。手机浏览器点按未做，用 Node `fetch` 复现同一请求序列。
- 依赖审计（SEC-06）：已跑，高危未清零（Go 12 条可达 + npm 2 包含 1 high），逐条登记见 `reports/security-baseline.md`；升级 Go / Vite 后的回归未做。

## 2026-11-19 操作系统讲义
- OS1：seed-data/operating-systems/seed.mjs loadLectures；seed.test.mjs 的数据校验与缺文件/摘要负向断言。
- OS2：复用 biology/seed.mjs 的上传、去重与任务轮询；seed.test.mjs 覆盖导入、重复、身份、正文冲突、任务失败。
- 同伴评审待另一位成员完成，自审证据见 reports/os-lectures-review.md。

## 模型网关验收与索引隔离

- LG3：`TestAskDegradesBeforeFirstDelta` 核对 SSE 降级状态，`node --test scripts/verify-llm.test.mjs` 核对向量命中、不可用及仅词面引用的验收结果。
- LG2：`TestRetrieveUsesExistingVectorCollection` 核对原集合的向量引用与向量失败后的词面降级；`TestEnsureCollectionRejectsDimensionMismatch` 核对原集合维度冲突。
- LG5：`TestGatewayErrorsExcludeUpstreamBody` 核对 401/403/429/500 的错误脱敏和错误类别；`node --test scripts/check-secrets.test.mjs` 核对合成凭据被拒绝且不回显。

## 2026-12-01 CampusClaw 延伸验收

下表列出本轮三个变更的每个场景。接口脚本在 `python apitest/run_all.py` 中执行，带 mysqlintegration 的用例使用一次性 MySQL。结果和外部验收状态见[课程验收记录](../reports/course-acceptance-2026-12-01.md)。

| 场景 | 可观察结果 | 自动化断言 |
| --- | --- | --- |
| MR3.1 | 下载得到上传时的文件名、字节与摘要 | [原件接口][files]、[Chrome T9c][browser] |
| MR3.2 | 历史材料只有正文，未认证 401、错误配对及跨班 404 | [原件接口][files] |
| MR3.3 | 相同原件去重、同正文不同 PDF 各自保留，失败写入整笔回滚 | [原件接口][files]、[MySQL 事务][mysql] |
| KS1.1 | 三种检索都能从字符区间还原引用，关键字零嵌入，默认与混合顺序一致 | [搜索接口][files]、[检索测试](../backend/internal/qa/qa_test.go)、[字符定位](../backend/internal/retrieval/offset_test.go) |
| KS1.2 | 非法模式 400，暂停向量库时仅关键字可用，恢复后三项成功 | [搜索接口][files]、[恢复实验](../scripts/verify-search-recovery.py) |
| KS1.3 | 外班独有词与伪造班号均无命中 | [搜索接口][files] |
| TA1.1 | 学生只见启用助手的名称和编号，禁用后不能新建 | [会话接口][threads]、[配置页状态][browser] |
| TA1.2 | 角色、绑定材料及启用条件决定本轮提示和引用，同分取较小编号 | [技能选择](../backend/internal/skill/agent_test.go)、[限定范围问答][threads] |
| TA1.3 | 学生不能写，混入外班材料时仍保留原配置 | [配置拒绝路径][threads] |
| H4.1 | 两段会话同句追问分别答 3 次和 7 次，刷新可续问 | [接口][threads]、[双会话浏览器][live] |
| H4.2 | 同班他人和外班读写都是 404，停用助手仅可回看 | [会话接口][threads] |
| H4.3 | 撤回绑定后回复无讲义引用，固定拒答与一般协助各自符合入口语义 | [会话接口][threads]、[15 题评测](../scripts/evaluate-qa.mjs) |
| H4.4 | 同标识重试只存一轮，中断后的旧执行者不能写回 | [会话接口][threads]、[MySQL 会话租约][mysql] |
| H4.5 | 原单次接口及旧的个人记录可读并保留来源 | [历史与 done 事件](../backend/internal/httpapi/conversations_test.go)、[引用回看][browser] |
| MC6.1 | 真实模型在同一候选集可零调用、换算 2 m 为 200 cm 或调用分步引导 | [实际模型与工具][tools] |
| MC6.2 | 同轮多个调用、下一轮读回工具结果，达到轮次或调用预算后停止 | [可控工具循环][loop]、[宿主预算](../backend/internal/mcpclient/host_test.go) |
| MC6.3 | 非法参数及断开服务被拒，真正发出但失败的调用记 error | [可控工具循环][loop]、[断开实测][tools] |
| MC6.4 | SSE、学生轮次和教师记录一致，学生禁止回查 | [真实留痕][tools]、[三态记录][loop]、[角色与资源范围](../backend/internal/httpapi/mcp_test.go) |
| MP1.1 | 教师选段出题，学生读题含原文、不含私有评分要点 | [作业接口][practice] |
| MP1.2 | 学生出题 403，外班原文 404，无效选段和截止时间 400 | [出题负例][practice] |
| MP2.1 | 12 次并发重交返回同一答卷和任务 | [停消费者及恢复](../scripts/verify-practice-queue.py)、[提交接口][practice] |
| MP2.2 | 截止后首次交卷和改写原答被拒，已受理答卷可重取，入队失败无残留 | [提交接口][practice]、[MySQL 故障注入][mysql] |
| MP2.3 | 学生能看自己的答卷与任务，其他身份不能读取 | [逐资源授权][practice]、[MySQL 所有者检查][mysql] |
| MP3.1 | 教师复核为 8 后，即便机器稍后给 4，有效分仍为 8 | [两种写入顺序][mysql]、[真实批改引文][practice] |
| MP3.2 | 失效领取不能落分，无效分或伪造的讲义引用不能入库 | [领取与写回][mysql]、[初评校验](../backend/internal/qa/practice_test.go) |
| MP3.3 | 旧版本、学生和外班改分分别被拒 | [复核权限与版本][practice] |
| MP4.1 | 错因可回原文，原答、分数和订正可同时查看，私有标记不可见 | [订正与提示][practice]、[师生实际操作][live] |
| MP4.2 | 他人不能代为订正，停用技能显示通用提示 | [作业负例][practice] |
| SK3.1 | 问答、批改、提示分别记入对应技能，面板显示时间序列 | [问答路由][tools]、[作业与观测][practice]、[真实面板][live] |
| SK3.2 | 无网关保留答卷且无机器分，失败与完成有明确状态 | [独立零密钥套件](../reports/course-ci-api.log)、[持续不可达三次重试](../reports/course-grading-outage.log)、[无效结果测试](../backend/internal/qa/practice_test.go) |
| CD1.1 | 本班主页有真实数据和趋势，按成员与时间可回查，学生无权读审计 | [审计与观测][practice]、[师生主页][live] |
| LW5.1–LW5.4 | 师生即时切换主题，保留草稿与当前页面，刷新恢复，存储受限时降级，窄屏入口可用 | [真实浏览器主题断言](../scripts/theme-states.mjs) |
| LW6.1–LW6.3 | 幽幽子封面、目次和内页使用指定的刊物样式，装饰图缺失时讲义入口仍可用 | [立绘校验与内页测试](../scripts/theme-states.mjs) |
| LW7.1–LW7.2 | 助手目录与编辑表单层次清晰，复选框与名称紧邻，双主题及 320px 窄屏可键盘操作 | [真实浏览器助手布局断言](../scripts/agent-states.mjs)、[实测输出](../reports/e2e-ui-agent-layout.log) |
| CD2.1 | 手机提交得到 202，轮询完成，换班访问原讲义 404 | [H5 四步][live]、[提交与领取](../scripts/verify-practice-queue.py) |
| CD2.2 | 老凭证可重复迁移，换地址清除，篡改或错班解密失败 | [迁移实测][mysql]、[凭证校验](../backend/internal/store/credentials_test.go) |
| CD2.3 | 获准页面预检 204、未登录仍为 401，其他来源、方法或头 403 | [跨域接口](../apitest/cases/api/me/GET.py)、[两来源真实浏览器][live] |
| CD3.1 | 两条门禁有退出码，视频可完整播放，提交版可从新目录启动 | [录屏与门禁][live]、[全新目录](../reports/course-clean-start.log) |

[files]: ../apitest/cases/api/materials/search/POST.py
[browser]: ../scripts/e2e-ui.mjs
[mysql]: ../backend/internal/store/course_mysql_test.go
[threads]: ../apitest/cases/api/threads/messages/POST.py
[live]: ../scripts/verify-course-ui.py
[tools]: ../apitest/cases/api/ask/POST.py
[loop]: ../backend/internal/httpapi/tool_loop_test.go
[practice]: ../apitest/cases/api/practices/POST.py
