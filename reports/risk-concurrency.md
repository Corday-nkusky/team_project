# 高风险三查 · 并发

## 用什么手段查

通过真实 HTTP 接口同时发出两个上传请求，收齐响应后用独立 MySQL 查询和 Qdrant 精确计数核对结果。脚本为 `scripts/async-criteria.mjs`（`--criterion concurrent`）。专用入口保持 worker 在线，使用随机标题与一份单切片正文，结束时清理测试材料与向量点。

服务端侧证据取自后端访问日志：每条请求一行 JSON，含 `request_id`、`status`、`duration_ms`（spec R10）。脚本从响应头取回两个 `request_id` 回查日志，把两行原文写进报告。

## 查了什么

同一位教师向本班并发上传完全相同的材料。两个请求同时发出，收齐响应后核对 HTTP 状态与返回标识，再等该任务成功完成，最后按班级与本次唯一标题统计材料、上传任务、切片与向量点。

三份证据分开记录，不互相替代：

1. 客户端两请求的在途窗口是否重叠（只能说明客户端没有串行等待）
2. 服务端两条访问日志的耗时区间是否重叠（说明服务端确实同时处理）
3. 落库计数是否各一份（最终判据）

## 通过判据

两个请求均返回 HTTP 202、相同的有效材料 ID 和任务 ID。按本班及唯一标题查询材料、关联上传任务各一行；任务关联此次材料并成功完成；该材料仅有一条切片、一个唯一序号和一个向量点。任何一步不满足则专用入口退出非零。

## 想保证什么 / 靠什么保证 / 什么时候失效 / 挡得住的写法

1. **想保证**：同一份讲义只索引一次，重复提交不产生重复材料、切片或向量点。
2. **靠什么保证**：`ContentHash(title, content)` 派生确定性幂等键（`store.ContentHash` / `store.UploadIdempotencyKey`），加上三层数据库唯一约束——`materials.uk_material_hash(class_id, content_hash)`、`index_tasks.uk_idem(idempotency_key)`、`chunks.uk_chunk_seq(material_id, seq)`。写入路径 `store.CreateMaterialWithTask` 在一个事务里对 materials 与 index_tasks 各执行一次 `INSERT ... ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)`：冲突时不报错、不新增，直接把既有行的 id 取回。唯一性由约束裁决，不由应用层判断。
3. **什么时候失效**：若改成「先 `SELECT` 有没有、没有才 `INSERT`」，两个请求可能同时查完都得到「没有」，于是都插入——这就是课程举例的经典并发 bug。此时上面的用例会稳定失败：材料行数变成 2，响应里的 `material_id` 也会不同。
4. **挡得住的写法**：把唯一性交给数据库约束，冲突后按既定语义返回既有记录，而不是在应用层先查一遍。并发下 InnoDB 会让第二个 `INSERT` 在唯一索引上等第一个事务提交，随后命中 `ON DUPLICATE KEY`，因此两个请求必然收敛到同一行。

## 实测与复跑

2026-11-20 在仓库 Compose 实际端口映射（8080）上复跑：两次请求均 202，材料 `389`、任务 `b009eabfd3d8400ec527e93406b66f73` 完全一致。

- 客户端两请求窗口重叠 12.91 ms
- 服务端访问日志两行：`07:20:38.026760138Z` / `duration_ms=8` 与 `07:20:38.027966449Z` / `duration_ms=9`。据此反推起始时刻相差约 0.2 ms，两条请求的在途区间重叠约 7.8 ms——服务端同时处理，而不是先后执行。
- 实际材料、上传任务、切片、向量点分别为 1、1、1、1，退出 0

原始输出、日志原文与计数查询见[并发上传验收记录](concurrent-uploads.md)。该文件由脚本生成，只保留最近一次运行；本 PR 初稿在 8081 端口的一次记录（重叠 5.04 ms、材料 18）已被此次复跑取代。

前置：启动本仓库 Compose 服务、worker 和可用的嵌入网关。将 BASE 指向该套容器的 HTTP 地址，用该班教师账号运行：

```sh
BASE=http://127.0.0.1:8080 USER=teacher1 node scripts/async-criteria.mjs --criterion concurrent
```

`--criterion` 只接受 `all / 1 / 2 / 3 / concurrent`，拼错时脚本以退出码 2 终止，不会空跑并写出一份没有结论的报告。此前 2026-11-17 的[顺序重复提交、重索引和 worker 重投记录](criterion-3.log)保留作独立证据；完整判据三入口 `--criterion 3` 先运行上述并发检查，再验证重索引和重投。

## 已知边界

- 本场景是**真机脚本验收**，不在 CI 里跑：它需要起整套 Compose 与嵌入网关，`make check` 只覆盖纯单元测试。`internal/store` 目前没有真库并发用例（`backend/internal/store/upload_rollback_test.go` 是真库用例，但加的是 `mysqlintegration` tag，且验证的是回滚而非并发去重）。这一点不掩饰：并发的自动化回归依赖人工按上面的命令复跑。
- `duration_ms` 是整数毫秒，反推的起始时刻有 ±1 ms 量级的舍入误差；结论「两条请求在途重叠」在这个精度下仍成立（重叠 7.8 ms 远大于误差）。

## 2026-11-19 操作系统讲义导入

顺序导入六份正文；客户端标题查询仅用于友好去重，最终并发唯一性继续由服务端 uk_material_hash 与任务幂等键约束保证，不把先查后写当作并发保证。不更改 worker 或唯一键。

## 2026-11-21 模型网关验收与索引隔离

多路向量查询分别写入各自的结果槽，等待完成后按输入顺序融合。Web 和 Worker 使用同一套集合命名规则。并发写入仍受既有索引任务租约约束，首次创建集合失败由原有 Worker 重试处理。

同日范围调整恢复固定集合。查询结果融合与既有 Worker 租约继续按原流程工作。

## 2026-12-01 随堂作业与助手

验证重领后旧消费者无法回写；中断后的会话重试只归档一轮。真实初评晚于教师复核时，教师分的优先级保留。 复跑方式见 [MySQL 用例](../backend/internal/store/course_mysql_test.go) 和 [API 实测](course-api.log)。
