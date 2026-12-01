# CampusClaw 课程验收记录

本次按官网的 CampusClaw 延伸路线走查，包含教师、学生、三项技能、作业状态和工程交付。2026-12-01 读取课程入口、学期项目说明、第 5 至 10 课任务单、入口列出的 15 份课件或附录，包括第 11 课评分与报告示例。[学期项目说明](https://devops.hello1023.com/项目介绍.html) · [课程入口](https://devops.hello1023.com/)

## 材料问答四项优先级与验收方法

| 顺序 | 交付 | 如何判断通过 | 可复验记录 |
| --- | --- | --- | --- |
| 1 | 原件下载、带来源的独立检索 | 分别下载原 Markdown 与 PDF 核对 SHA-256；同正文不同 PDF 保存两份原件、一项索引任务。关键字、向量、混合均能定位正文字符区间。未登录 401、跨班 404。停止本次隔离实例的 Qdrant 时三种模式依次为 200、503、503，恢复后正例通过。 | [真实接口](course-api.log) · [检索故障与恢复](course-search-recovery.log) · [阅读器与网页](course-browser.log) · [检索规约](../openspec/changes/2026-12-01-extend-material-qa/specs/knowledge-retrieval/spec.md) |
| 2 | 教师配置本班助手、角色、绑定讲义及技能 | 学生仅能列出已启用助手的编号和名称；不能编辑或读取教师技能配置。在同一个更新中混入外班资源应整体回滚。路由测试验证默认角色、条件命中、未命中和停用。 | [接口结果](course-api.log) · [技能路由测试](../backend/internal/skill/agent_test.go) |
| 3 | 学生个人多轮流式会话 | 青栎和蓝槐两个会话发送相同的追问，分别答 3 次和 7 次并引用对应讲义；刷新保留本轮内容；重复标识只写一轮。无材料时助手继续回复并显示空引用。输入另一助手标识不能改变会话范围。 | [接口结果](course-api.log) · [两会话浏览器](course-multiturn-browser.log) · [事务与租约](course-mysql.log) · [演示](campusclaw-demo.mp4) |
| 4 | 会话中由模型选择 MCP 工具 | 同一候选集分别出现零调用、提示工具成功和换算工具成功（2 m 得 200 cm）。模型提议的非法参数不执行；每轮调用与教师日志、学生消息对得回。可控测试还验证同轮多次、连续多轮以及上限。 | [真实网关与 MCP](course-api.log) · [编排测试](../backend/internal/httpapi/tool_loop_test.go) |

## 官网其他功能与工程要求

| 要求 | 复验方法与结果 |
| --- | --- |
| 教师与学生主路径 | 各自登录到本班主页。教师选中讲义原文、填写私有评分要点并发布。学生提交得到 202，按回执查结果。教师改分后学生看到有效分，错题提示可回原文，订正与原答分别保存。[浏览器实测](course-demo.log) |
| 三项技能 | 解题引导、作业批改、错题讲解按活动和班级独立启停。真实批改给出范围内的分数与逐字引文。真实提示返回引导问题。无网关、停用、网关异常均有单独结果。[有网关](course-api.log) · [无网关](course-ci-api.log) |
| 权限、事务与并发 | 成绩更新核对教师角色、本班及版本。答卷和任务同事务；强制入队失败后无残留。恢复租约后拒绝上一消费者写回。教师分 8 不被迟到的机器分 4 覆盖。MCP 凭证经过认证加密，老数据迁移、篡改拒绝及换地址清除凭证均有断言。[MySQL](course-mysql.log) · [权限](risk-authz.md) |
| 手机、审计和观测 | Chrome 手机视口使用同一服务登录、提交、轮询，换另一班学生读取同一讲义得到 404。另用独立 H5 来源实际登录并读取本班作业，换未登记来源被浏览器拒绝。可按成员和时间筛选审计。趋势使用真实的三个技能分类，错误率由调用记录汇总。教师可并看请求 P95、索引与批改队列。[实测](course-demo.log) · [H5 跨域](course-h5-cors.log) · [面板](observability-page.png) |
| 检索质量与性能 | 15 题分别验证讲义事实和唯一标记、资料外固定拒答、跨班无引用，各 5/5。批改受理、任务查询、独立检索有单独的吞吐与 P95 序列。[逐题结果](course-eval-15.json) · [压测报告](bench.md) |
| 质量、安全和文档 | 严格校验 17/17。Go 构建、vet、全包单测、真实 MySQL、Linux 竞态检测、前端构建通过。检索与技能公共函数覆盖率分别为 83.4%、98.3%。真实模型套件 165/165，干净无网关实例 159/159，Chrome 回归 62/62。安全门禁的 Go 可达漏洞及 npm 高危均为 0。[质量门禁](course-quality.log) · [竞态检测](course-race.log) · [安全门禁](course-security.log) · [OpenAPI](../frontend/public/openapi.json) |
| 录屏与汇报 | 已生成 87.5 秒、1280×824 的 H.264 字幕 MP4。内容从真实命令输出、登录走到核心业务及手机跨班拒绝。报告按官网六节，仓库里另有 5 分钟讲稿。[视频](campusclaw-demo.mp4) · [报告](../report.md) · [讲稿](../docs/final-presentation.md) |

### 隔离故障与恢复的实测

在专用项目执行 `python scripts/verify-practice-queue.py --project campusclaw-material-qa`。停止消费者时 12 次重复交卷均返回同一回执，提交 P95 为 13.6 ms。恢复后依次观测到 pending、running、succeeded；数据库仅一份答卷，成功批改一条，模型执行耗时 6611 ms。另在干净副本仅让批改消费者的模型网关不可达，真实 MySQL 记为 3 次尝试后 failed，原答保留、机器分为空，学生随后能看到教师接手的 6 分。[队列实测](course-practice-queue.log) · [网关持续故障](course-grading-outage.log)

另在同一个专用项目运行 `python scripts/verify-search-recovery.py --project campusclaw-material-qa`。正常和恢复阶段的六次检索均命中本次讲义，暂停时关键字仍能命中，向量及混合均明确返回 503。[九次原始结果](course-search-recovery.log)

API 文档覆盖 36 个路径、44 个方法。每个方法在 apitest/cases 下均有与 URL、HTTP 方法相符的脚本。Swagger 的 JS/CSS 随运行镜像打包，登录后可在同源页面直接试调。[接口规范](../frontend/public/openapi.json)

### 从提交版换目录启动

对 `360571b93b70` 做了独立本地克隆。克隆没有 `deploy/.env`，使用新数据库卷和单独端口，执行 `node scripts/up.mjs` 后 `/health` 为 200，两项依赖就绪，并返回同一提交号。这个零密钥实例的 159 个 HTTP 断言全部通过。此轮由 Codex 自动执行，评审签字留给实际复验的组员。[干净环境原始记录](course-clean-start.log)

本机另留有一个干净的实验课演示班，访问 `http://127.0.0.1:18086`。两份讲义带可下载原件，一道作业可提交，另一份真实初评并由教师复核为 2 分的示例可订正。学生会话可从“校准三次”的回答返回原文。[演示班核验](course-demo-class.log)

## 外部验收进度

- GitHub 只读回查显示 main 要求一人批准；最近的历史质量工作流成功，分支保护的必需检查列表为空。本次提交在本地评审分支，线上 Actions 的构建编号须在分支发布后产生。这次补上两个必需检查的远程写操作被自动审批拒绝，原因是会持续改变主干合并条件、影响协作者。管理员应在已有保护中补选 `check` 和 `check-security`。[配置位置](../docs/ci-setup.md)
- 仓库有公网 HTTPS 部署配置。本次没有可用的课程服务器与指向它的域名，未取得校外可访问 URL。[部署说明](../README.md)
- 尚需另一名组员独立换目录启动、复现四步并签署；三位使用者的原始反馈和实体手机结果也待采集。[同伴评审表](../docs/lesson-07/peer-review.md) · [反馈记录](feedback.md)
- 百度网盘或北大网盘的分享链接、课堂派提交回执及组员上台汇报均需相应账号或本人在场。拿到下载地址后填在根报告开头，课程要求课堂派提交同一份报告。[第 10 课任务清单](https://devops.hello1023.com/课程任务清单-第10课.html) · [第 11 课最终交付](https://devops.hello1023.com/课件/第11课-课件-展示与复盘/index.html)
