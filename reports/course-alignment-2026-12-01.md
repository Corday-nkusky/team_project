# CampusClaw 延伸项目 · 课程要求核查

> 本文保存动工前的差距核查。当前实现、实测和仍需参与的事项见[完工验收记录](course-acceptance-2026-12-01.md)。
2026-12-01，核查基线为 `main@13f2e75`。**结论为部分符合。** 本班材料入库、异步索引、检索问答、引用和无依据拒答已有实现与运行证据。当前版本还有模型选工具、凭证存储、合并门禁和实际交付方面的缺口。其中，未交录屏在第 11 课评分表中有明确后果，第 5 节“门禁与演示”计 0/20。[第 11 课评分与提交说明](https://devops.hello1023.com/课件/第11课-课件-展示与复盘/index.html)

课程允许各组延伸 CampusClaw，也允许经教师确认的自选范围。组员确认教师批准了自选范围，并明确本组做 CampusClaw 延伸。老师的批准原话未随仓库提供。下表以动工前的材料问答基线对照官网，后续实现也覆盖官网的异步作业批改。官网 CampusClaw 示范另有发布作业、提交、批改、教师改分和错题讲解。下文标明其在本仓的覆盖情况，并给出接回现有讲义的设计。[学期项目说明](https://devops.hello1023.com/项目介绍.html) · [课程入口](https://devops.hello1023.com/)

## 官网要求与当前项目

| 官网要求 | 当前证据 | 判断与差距 |
| --- | --- | --- |
| 完整互联网应用，有身份、数据、接口、状态与班级边界 | 教师上传、学生提问、历史会话、引用回看均有前后端入口。归档 Go 接口 e2e 为 81/81，浏览器为 56/56。[路由](../backend/internal/httpapi/router.go) · [接口输出](e2e-run-latest.log) · [浏览器输出](e2e-ui-latest.log) | **本组问答主路径有证据。** 跨班读取及重索引有负向断言。 |
| 大模型、智能体、RAG、技能、MCP 接入主业务 | 有真实网关流式回答与引用、技能开关对照、MCP 握手和工具调用的记录。[网关](verify-llm.log) · [开关对照](skill-toggle.md) · [工具记录](apitest-run-latest.log) | **部分符合。** 教师能编辑解题技能的引导词，基础系统提示词固定在代码中。当前支持的技能类别只有 `solve_hint`。 |
| 第 4–5 课的检索和问答 | 班内混合检索结合词面与向量，引用可回原文。历史 15 题回归的有答案、无答案、跨班三类各通过 5 道。[检索编排](../backend/internal/qa/qa.go) · [结果](eval-15.log) | **主路径有证据，评测有边界。** 独立选择关键字、向量、混合模式的入口在本版未见。可回答题目前核对随机标记与本轮材料引用，未断言保存的 `fact` 本身，不能据此宣称答案语义正确率为 100%。[评测脚本](../scripts/evaluate-qa.mjs) · [第 4 课](https://devops.hello1023.com/课件/第4课-课件-可追溯知识库检索/index.html) |
| 第 6 课的模型选工具、宿主校验及会话留痕 | 真实工具服务暴露两个工具。宿主遍历启用技能的绑定列表，统一传入 `topic`。模型对话请求仅含 system 与 user 消息。写调用记录时未传 `ConversationID`。[宿主编排](../backend/internal/httpapi/ask-tools.go) · [网关请求](../backend/internal/llm/llm.go) · [工具定义](../backend/cmd/mcp-server/main.go) | **明确缺实现。** 模型还不能自主决定不调用、选择一个工具或构造换算需要的三个参数。当前接口测试接受成功、被拒、出错任一结果，绿色断言不足以证明成功调用，也未断言会话标识。[端到端断言](../apitest/cases/api/ask/POST.py) · [第 6 课](https://devops.hello1023.com/课程任务清单-第6课.html) |
| 接口文档与可复跑验收 | 按“HTTP 方法 + 路径”逐项比较，含健康检查共注册 24 项，OpenAPI 描述 21 项。[路由](../backend/internal/httpapi/router.go) · [OpenAPI](../frontend/public/openapi.json) | **部分符合。** 缺 `GET /api/me`、`GET /api/materials/{id}`、`POST /api/materials/{id}/reindex`。材料上传也缺请求体描述。现有 42 条通过是接口断言数。[第 5 课](https://devops.hello1023.com/课程任务清单-第5课.html) |
| 第 7–8 课规约、异步、并发和事务 | 有工程规则、技能、骨架标签、OpenSpec 及三查记录。配置模型的实例记录提交 P95 为 21.8 ms、索引执行 327 ms，停消费者后不丢任务，重复投递保持一份结果。[异步实测](async-criteria.md) · [事务核查](risk-transaction.md) | **材料索引场景有证据。** 零密钥干净环境另一次记录为一项失败、一项通过、一项跳过。基线有四个活动 change，第 7 课同伴从零启动表尚未签署。[零密钥对照](async-criteria-clean-zero-key.md) · [同伴表](../docs/lesson-07/peer-review.md) · [第 7 课](https://devops.hello1023.com/课程任务清单-第7课.html) |
| 第 9 课敏感资产与授权 | MCP 接口对外只回是否配置令牌，存储层把接收的令牌直接写入 `mcp_servers.auth_token`，使用时原样取出。技能列表的实际接口允许学生读取指令，主规约 SK1 写教师访问。[凭证读写](../backend/internal/store/mcp.go) · [技能接口](../backend/internal/httpapi/skills.go) · [技能规约](../openspec/specs/skills/spec.md) | **须修复。** 为持久化令牌增加带外置密钥的加密和既有记录迁移。统一技能读取契约，实施练习前确保学生读不到私有评分配置。现有密钥门禁以 Git 索引为扫描范围，全历史、前端产物、运行日志的零命中需另有证据。[扫描器](../scripts/check-secrets.mjs) · [第 9 课](https://devops.hello1023.com/课程任务清单-第9课.html) |
| 第 10 课部署、性能和观测 | 有五服务干净启动、告警实际送达及列表缓存 A/B。并发 4 时吞吐从 1733.60 升至 2604.64 请求/秒，P95 从 4 ms 降至 2 ms，两轮错误均为零。[启动](clean-up.log) · [告警](alert-triggered.log) · [压测](bench.md) | **本地交付与优化有证据。** 面板呈现按技能汇总的累计量，缺三种不同用途技能随时间变化的调用曲线。项目报告未给可验的应用公网地址。[观测页面](../frontend/src/pages/ObservabilityPage.tsx) · [项目报告](../report.md) · [学期项目说明](https://devops.hello1023.com/项目介绍.html) |
| 两条 CI 门禁阻止失败代码合入 | 直接查询 GitHub，`13f2e75` 的 `check`、`check-security`、`image-version` 三项成功。PR #11 有另一账号批准。[远端运行](https://github.com/Corday-nkusky/team_project/actions/runs/45070014712) · [PR 批准](https://github.com/Corday-nkusky/team_project/pull/11#pullrequestreview-6014525958) | **CI 已运行，强制准入不足。** 当日 main 传统保护要求 1 人批准，必需状态检查未配置，管理员强制执行关闭，分支规则集查询为空。`make check` 没有执行 Python 接口套件。最终验收提交 `b9f8fcd` 的关联 PR 查询为空，该次审核需用其他记录佐证。[Makefile](../Makefile) · [工作流](../.github/workflows/quality-gate.yml) · [第 10 课](https://devops.hello1023.com/课程任务清单-第10课.html) |
| 外部使用、同伴复现与课堂提交 | 有 H5 页面、脚本链路和五分钟汇报稿。仓库未见三名真实使用者的 `reports/feedback.md`。最终报告明确写录屏尚未录制或上传。[H5 记录](verify-h5-latest.log) · [汇报稿](../docs/final-presentation.md) · [最终报告](../report.md) | **交付证据不足。** 需真实手机两班账号走完四步、队友从干净目录独立复现，以及三份有会话、接口、实际/期望与处理去向的反馈。课堂派同份报告和实际上台汇报无法从本仓确认。[第 10 课](https://devops.hello1023.com/课程任务清单-第10课.html) · [第 11 课](https://devops.hello1023.com/课件/第11课-课件-展示与复盘/index.html) |

第 9 课还要求为模型处理不可信材料、规则变更请求和写入权限等四步实验分别留下结果。现有 SEC-08 文件保存了试验素材与三项 Web 安全实测，四步模型实验的完整对应结果未见。应在验收材料中逐项区分。[现有记录](sec08-experiment.md) · [第 9 课任务](https://devops.hello1023.com/课程任务清单-第9课.html)

## 教师与学生实际操作时还缺什么

| 场景 | 当前功能边界 |
| --- | --- |
| 教师配置助手，学生选助手并连续追问 | 第 5 课要求教师按班创建、命名和启停助手，设置角色提示词；学生新建会话时选择助手，后续消息绑定同一助手。当前教师可改解题技能的引导词，基础角色为代码常量。`POST /api/ask` 只接收本次问题，完整回答后才保存一条问答。历史可回看，尚不能在指定会话中沿用上轮上下文。[第 5 课课件](https://devops.hello1023.com/课件/第5课-课件-提示词AI技能与流式会话/index.html) |
| 学生下载原讲义，直接检索其中的片段 | 师生可阅读提取的正文、从引用定位原文。当前缺按班授权下载上传的原文件，也缺按关键字、向量、混合三种模式直接查本班讲义的入口。[第 3 课课件](https://devops.hello1023.com/课件/第3课-课件-认证授权与知识库入库/index.html) · [第 4 课课件](https://devops.hello1023.com/课件/第4课-课件-可追溯知识库检索/index.html) |
| 助手按问题选择工具并记录它服务了哪次对话 | 自建 MCP 服务与教师绑定工具均已实现，但宿主会顺序尝试绑定列表，并把整句问题作为同一个参数。例如单位换算工具需要数值、原单位、目标单位三个字段，当前问答链路不会构造它们。调用记录也未写入会话标识。[第 6 课任务](https://devops.hello1023.com/课程任务清单-第6课.html) |
| 学生提交作业并得到批改和错因讲解 | 官网 CampusClaw 示范路线包含发布带截止时间的作业、学生提交、助手批改、教师复核改分、学生查看错题并获得引导。当前索引任务的对象是材料，后端支持的技能类型只有 `solve_hint`。随堂练习提案描述了这条延伸路径，当前主程序中尚无对应功能。[学期项目说明](https://devops.hello1023.com/项目介绍.html) |
| 师生进入班级首页，教师回查某条操作 | 当前登录默认进提问页，可见班级名称和角色导航，缺独立的本班首页。教师有 MCP 调用记录页和本班审计接口，业务页面缺按学生和时间段回查一次操作的入口；运行观测显示累计值，缺三个技能调用量随时间的分线曲线。[学期项目说明](https://devops.hello1023.com/项目介绍.html) · [第 9 课](https://devops.hello1023.com/课程任务清单-第9课.html) · [第 10 课](https://devops.hello1023.com/课程任务清单-第10课.html) |
| 手机轻量端换班验证 | H5 能登录、提交材料、轮询任务，用当前账号尝试读取指定的别班材料。该页面登录后隐藏登录表单，未提供退出或切换账号入口，不能在同页按官网次序切到另一班账号再验证访问限制。[第 10 课](https://devops.hello1023.com/课程任务清单-第10课.html) |

## 第 11 课的评分证据

| 节与分值 | 已有材料与交付风险 |
| --- | --- |
| 一句话介绍，10 分 | 报告第 1 节写明教师、学生、班级材料与使用目的。[报告](../report.md) |
| AI 产出，20 分 | 写明 Qoder 和七类检查。第 2 节把多项产出合在宽泛目录下，宜逐项指到具体规则、接口用例、评审初稿、压测脚本和 Makefile。[七类检查](../AGENTS.md) · [七维评审表](../docs/review-matrix.md) |
| 审核记录，25 分 | 有三份含手段、判据及结果的记录。部分结论早于后续修复，答辩时应附修复提交和复测位置。代码 PR 批准、同伴独立复现分别举证。[记录一](review-01.md) · [记录二](review-02.md) · [记录三](review-03.md) |
| 高风险三查，25 分 | 并发同时上传、真库事务中断回滚与同请求重试、跨班访问分别有可复核记录。[并发](risk-concurrency.md) · [事务](risk-transaction.md) · [权限](risk-authz.md) |
| 门禁与演示，20 分 | 有先红后绿及远端 CI。按官网，未交录屏本节为 0 分。应将不超过 3 分钟、含真实验证命令和核心操作的录屏上传百度或北大网盘，把下载地址写到报告开头。[红绿证据](gate-red-green.md) · [官方评分表](https://devops.hello1023.com/课件/第11课-课件-展示与复盘/index.html) |
| 复盘，必写不计分 | 报告第 6 节记录了检索重写的原因与中断。报告和汇报稿均已存在，仓库无法证明实际汇报以及课堂派上传。[报告](../report.md) · [汇报稿](../docs/final-presentation.md) |

## 本次实测口径

- 在 Windows 以 `GO_BIN=D:\tools\go\bin\go.exe` 运行 `node scripts/quality-gate.mjs`，退出 0，含配置、分层、密钥、gofmt、Go build/vet/test。前端在 `frontend` 运行 `npm.cmd run build`，退出 0，构建了 23 个模块，产物写到临时目录。
- 同一 Go 环境下运行 `node scripts/security-gate.mjs`。首次因沙箱无法连接两个依赖审计服务退出 1，允许联网后原命令退出 0。Go 扫描报告可达漏洞 0、所需模块中有 1 条未被当前代码调用，npm 报告 0 条，三个常驻安全反例均通过。
- `node --test scripts/bench-ask-stream.test.mjs seed-data/operating-systems/seed.test.mjs` 通过 14/14。新增设计前 `openspec validate --all --strict` 通过 14/14，含设计草案复跑通过 15/15。严格校验检查规约结构，主规约、运行行为及证据的一致性另以表中逐项核对为准。
- GitHub 查询路径为 `actions/runs/45070014712/jobs`、`branches/main/protection`、`rules/branches/main`、`pulls/11/reviews`。本地 Docker Linux 引擎不可达，8080 的健康端点无响应。本文的 Go e2e 81/81、Python 接口 42/42、浏览器 56/56 和 15 题结果均来自仓库归档。归档的 15 题由运行脚本自带，与 `testdata/questions.json` 的题目并非同一套。[浏览器输出](e2e-ui-latest.log) · [15 题输出](eval-15.log) · [另存的问题集](../testdata/questions.json)

## 优先顺序

1. 修复现有主链的模型选工具、参数校验与会话关联，隔离并加密持久化凭证。把接口套件接进 CI，为 main 设置必需状态检查。用模型选择零个工具、选择一个工具、返回不合法参数三条场景验证。
2. 在现有讲义上接入“出一道题 → 学生提交 → 有引文的初评 → 教师改分 → 错因订正”。这一条扩展可以同时展示班级权限、持久队列、三种技能及真实观测。详见[扩展设计](../openspec/changes/2026-12-01-add-material-practice/design.md)。
3. 公网部署、真机复现、三人试用和同伴记录可与开发并行。用最终演示版本录制验证命令与师生操作，在报告开头附可下载链接，并完成同份报告的课堂派提交。
