"""教师出题、异步批改、改分、订正及逐资源授权。"""

import concurrent.futures
import os
import time
import uuid
from datetime import datetime, timedelta, timezone
from assistant_cases import call, material
from common import check, login, request, section, TEACHER, STUDENT

section("MP1–MP4 作业闭环与 CD1 班级审计")
teacher, tu = login(*TEACHER)
student, su = login(*STUDENT)
foreign, _ = login("teacher2", "teacher123")
foreign_student, _ = login("student2", "student123")
tag = uuid.uuid4().hex[:10]
quote = "采样尺使用前应校准三次，记录平均值。"
source = "规程🧭\n" + quote
mid = material(teacher, "仪器校准 " + tag, source)
base = "/api/practices"
draft = dict(
    material_id=mid,
    char_start=source.index(quote),
    excerpt=quote,
    question="使用采样尺前应如何校准？",
    rubric="私有细则" + tag + "，三次并计算平均值",
    deadline=(datetime.now(timezone.utc) + timedelta(days=1)).isoformat(),
)
for token, extra, status in [
    (student, {}, 403),
    (foreign, {}, 404),
    (teacher, {"char_start": 0}, 400),
    (teacher, {"deadline": "2020-01-01T00:00:00Z"}, 400),
]:
    check(
        "MP1.2 出题权限、原文位置、截止时间",
        request("POST", base, token=token, body={**draft, **extra})[0] == status,
    )
p = call("POST", base, teacher, draft, 201)
path = base + "/" + str(p["id"])
public = call("GET", path, student)
check(
    "MP1.1 原文关联、隐藏教师细则",
    public["excerpt"] == quote
    and "rubric" not in public
    and call("GET", path, teacher)["rubric"] == draft["rubric"],
)


def activate(kind, instruction):
    return call(
        "POST",
        "/api/skills",
        teacher,
        dict(name=kind + tag, kind=kind, instruction=instruction, enabled=True),
    )


grade = activate("practice_grade", "按讲义给分并逐字摘录依据。")
hint = activate("mistake_hint", "给一个简短的问题，引导回看讲义。")
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    replies = list(
        pool.map(
            lambda _: call(
                "POST",
                path + "/submissions",
                student,
                {"answer": "使用一次然后读数"},
                202,
            ),
            range(2),
        )
    )
r = replies[0]
sid = r["submission_id"]
target = "/api/practice-submissions/" + str(sid)
check(
    "MP2.3 学生页面能从本题读取自己的答卷",
    [s["id"] for s in call("GET", path + "/submissions", student)["items"]] == [sid],
)
check(
    "MP2.1 并发提交共用答卷与任务",
    replies[0] == replies[1]
    and len(call("GET", path + "/submissions", teacher)["items"]) == 1,
)
check(
    "MP2.2 不同原答冲突",
    request("POST", path + "/submissions", token=student, body={"answer": "改写原答"})[
        0
    ]
    == 409,
)
check(
    "MP2.3 答卷和任务归属",
    all(
        request("GET", url, token=t)[0] == 404
        for t in (foreign, foreign_student)
        for url in (target, r["status_url"])
    ),
)
call("PUT", target + "/score", teacher, {"version": 0, "score": 8})
check(
    "MP3.3 拒绝旧版、学生、外班改分",
    all(
        request("PUT", target + "/score", token=t, body={"version": 0, "score": 3})[0]
        == expect
        for t, expect in ((teacher, 409), (student, 403), (foreign, 404))
    ),
)
deadline = time.monotonic() + 180
while time.monotonic() < deadline:
    state = call("GET", r["status_url"], student)["status"]
    if state not in ("pending", "running"):
        break
    time.sleep(0.5)
sub = call("GET", target, student)
check(
    "MP3.1 教师分优先，异步任务有终态",
    state in ("succeeded", "skipped", "failed")
    and sub["score"] == 8
    and sub["teacher_score"] == 8,
)
if os.getenv("QA_REAL_MODEL") == "1":
    check(
        "MP3.1 真实批改含有效分和逐字引文",
        state == "succeeded"
        and isinstance(sub["machine_score"], int)
        and bool(sub["evidence"])
        and sub["evidence"] in quote,
        state,
    )
out = call("POST", target + "/hint", student)
check(
    "MP4.1 错因指回原文，教师细则不可见",
    out["hint"]
    and out["excerpt"] == quote
    and tag not in out["hint"]
    and any(
        s["id"] == sid
        for s in call(
            "GET", "/api/me/practice-submissions?needs_correction=true", student
        )["items"]
    ),
)
if os.getenv("QA_REAL_MODEL") == "1":
    check("MP4.1 真实错因技能生成引导问题", out["model_used"], out["hint"])
correction = {"correction": "应重复校准并记录平均值"}
for _ in range(2):
    call("PUT", target + "/correction", student, correction)
check(
    "MP4.1 订正重试幂等并保留原答",
    call("GET", target, student)["correction"] == correction["correction"]
    and call("GET", target, student)["answer"] == "使用一次然后读数",
)
check(
    "MP4.2 他人不能订正",
    request("PUT", target + "/correction", token=foreign_student, body=correction)[0]
    == 404,
)
for sk in (grade, hint):
    call("DELETE", "/api/skills/" + str(sk["id"]), teacher)
check(
    "MP4.2 停用模型保留引导", not call("POST", target + "/hint", student)["model_used"]
)
events = call("GET", f'/api/audit?actor_id={tu["id"]}&limit=100', teacher)["items"]
check(
    "CD1.1 教师筛选只读本班成员，学生禁止",
    all(e["actor_id"] == tu["id"] and e["class_id"] == tu["class_id"] for e in events)
    and any(
        e["action"] == "grade_review" and e["object_id"] == str(sid) for e in events
    )
    and request("GET", "/api/audit", token=student)[0] == 403,
)
check(
    "CD1.1 拒绝无效时间和成员",
    all(
        request("GET", "/api/audit?" + q, token=teacher)[0] == 400
        for q in (
            "actor_id=-1",
            "from=bad",
            "from=2026-10-10T00:00:00Z&to=2026-01-01T00:00:00Z",
        )
    ),
)
observed = call("GET", "/api/observability", teacher)
check(
    "CD1.1 来自真实批改的趋势与队列",
    isinstance(observed["queue_depth"], int)
    and "series" in observed
    and (
        os.getenv("QA_REAL_MODEL") != "1"
        or "practice_grade" in [b["kind"] for b in observed["series"]]
    ),
)
