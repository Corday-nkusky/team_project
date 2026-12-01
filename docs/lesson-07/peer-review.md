# 第七课同伴评审记录

> **状态：未签署。** 本表用于第二位团队成员逐项复核；在评审人填写并签字前，本变更不满足「完成定义」。
> 作者（Corday）不得自评或代填。

## 2026-12-01 课程提交候选的独立复验

本轮评审对象为本仓库 `codex/course-acceptance-dec01` 分支上的材料助手、随堂练习和课程交付三个变更。工程实现提交为 `360571b93b70`。自动复现见[干净启动记录](../../reports/course-clean-start.log)。请第二位组员在有 Docker 的另一台机器或干净目录中独立复验，并记录所用提交。下方第七课的历史表单单独保留。

| 复验 | 操作与通过条件 | 评审人实测 |
| --- | --- | --- |
| 取得版本 | 从交接的仓库执行 `git clone --branch codex/course-acceptance-dec01 <仓库位置> campusclaw-review`，若交接物是 Git bundle，可将其本机文件路径作为仓库位置。在新目录执行 `git rev-parse HEAD` | 待填写提交号 |
| 从零启动 | `node scripts/up.mjs` 后 `/health` 返回 200；依 README 在本机配置课程网关后，健康信息显示模型已启用 | 待填写用时与版本 |
| 两条门禁 | `node scripts/make-check.mjs`、`node scripts/make-check.mjs security` 均退出 0。另运行 `node scripts/e2e-ui.mjs` | 待填写结果 |
| 双身份实操 | 教师选讲义出题。学生提交并看到状态和反馈。教师复核 8 分，学生看见 8 分并能订正。换另一班账号打开该讲义得到 404 | 待填题目、回执与结论 |
| 手机与材料问答 | 在实体手机登录轻量端，核对跨班 404。分别从两个会话发送相同追问，点引用回到各自讲义 | 待填设备、复验结果 |

评审人／日期 __________　实测提交 __________　结论 __________
问题、处理意见与复查结果 ________________________________________

## 第七课历史评审对象

- 变更：`openspec/changes/2026-10-28-lesson-07-baseline/`
- 版本：tag `v0.0.1-skeleton`（`git rev-parse v0.0.1-skeleton` 取得提交号）
- 评审日期：（待填）
- 评审人（姓名 / GitHub 账号）：（待填）
- 评审用时：（待填）

## 复现步骤（评审人自行执行）

```bash
git fetch --tags && git checkout v0.0.1-skeleton

# 1. 离线质量门禁
node scripts/quality-gate.mjs
#    Go 不在 PATH 时：GO_BIN=/d/tools/go/bin/go.exe node scripts/quality-gate.mjs

# 2. 规约严格校验（需网络）
npx --yes @fission-ai/openspec@latest validate --all --strict

# 3. 一键启动与探活（需 Docker Desktop 已运行）
node scripts/up.mjs
curl -s http://127.0.0.1:8080/health

# 4. 端到端（服务已启动）
cd backend
MYSQL_HOST=127.0.0.1 MYSQL_PORT=13306 MYSQL_USER=campusclaw \
  MYSQL_PASSWORD='<来自 deploy/.env>' go run ./cmd/e2e
```

## 评审清单

- [ ] 仓库：公开可访问，协作者含三名成员，`main` 已配置保护（PR + 1 人评审）
- [ ] 规约：change 四件套齐全，名称带日期
- [ ] 规约：抽查 3 条 Scenario，GIVEN / WHEN / THEN 均可判定
- [ ] 规约：至少 4 条失败路径，且与 e2e 编号对得上
- [ ] 规约：能力↔场景对照表覆盖现有全部能力
- [ ] 规范：`AGENTS.md` 能直接指导一次真实改动
- [ ] 规范：八类规则均含检查方式、违规处理、有效性验证
- [ ] 规范：三个技能可在新会话中按步骤执行
- [ ] 骨架：`check-layering.mjs` 通过，且故意反向 import 会被拦
- [ ] 骨架：缺 `JWT_SECRET` 时进程非零退出，日志为 JSON 且不回显值
- [ ] 骨架：`/health` 免认证，含 `version` / `time` / `deps`，无密钥
- [ ] 骨架：访问日志为单行 JSON，`X-Request-ID` 可透传、非法值被替换
- [ ] 骨架：`node scripts/up.mjs` 一条命令起全套并 200
- [ ] 交付：`quality-gate.mjs` 与 e2e 退出码均为 0
- [ ] 交付：`docs/lesson-07/verification.md` 中的未验证项如实标注

## 评审意见

（待填：按文件与行为描述，注明严重级别 P0/P1/P2）

| 编号 | 位置 | 问题 | 级别 | 处理结论 |
| --- | --- | --- | --- | --- |
| | | | | |

## 结论

- [ ] 通过
- [ ] 有条件通过（遗留项需在合并前解决）
- [ ] 不通过（说明原因）

## 签字

- 评审人：＿＿＿＿＿＿＿＿　日期：＿＿＿＿＿＿＿＿
- 作者确认已处理全部意见：＿＿＿＿＿＿＿＿　日期：＿＿＿＿＿＿＿＿
