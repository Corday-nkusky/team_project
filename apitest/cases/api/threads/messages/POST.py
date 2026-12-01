"""按会话与本班范围复验两组指代追问。"""

import os
import re
import uuid
from common import check, login, request, TEACHER, STUDENT
from assistant_cases import agent, call, material, send, thread

teacher, _ = login(*TEACHER)
student, _ = login(*STUDENT)
other, _ = login(
    os.getenv("OTHER_TEACHER_USER", "teacher2"),
    os.getenv("OTHER_TEACHER_PASS", "teacher123"),
)
tag = uuid.uuid4().hex[:10]
facts = [("青栎", 2, 3), ("蓝槐", 4, 7)]
ids = [
    material(
        teacher,
        tag + name + "采样尺规程",
        f"{name}规程。采样尺长 {length} m，使用前必须校准 {count} 次。",
    )
    for name, length, count in facts
]
foreign = material(other, tag + "外班", "独有编号 " + tag + " 仅在另一个班可查。")
a = agent(teacher, "测量速查" + tag, ids)
b = agent(teacher, "第二助手" + tag, [])
path = "/api/agents/" + str(a["id"])
bad = request(
    "PATCH",
    path,
    token=teacher,
    body={"role_prompt": "跨班更新", "material_ids": [ids[0], foreign]},
)
check(
    "TA1.3 跨班绑定整笔回滚",
    bad[0] == 404
    and next(
        x for x in call("GET", "/api/agents", teacher)["items"] if x["id"] == a["id"]
    )["material_ids"]
    == sorted(ids),
)
check(
    "TA1.3 学生禁写",
    request("PATCH", path, token=student, body={"name": "无权修改"})[0] == 403,
)
options = call("GET", "/api/agents", student)["items"]
check(
    "TA1.1 学生只见助手名称和标识",
    all(set(x) == {"id", "name"} for x in options)
    and {a["id"], b["id"]} <= {x["id"] for x in options},
)

for (name, length, count), mid in zip(facts, ids):
    tid = thread(student, a["id"])
    meta, first, _, _ = send(
        student, tid, f"{name}规程里的采样尺有多长？请使用阿拉伯数字。"
    )
    key = uuid.uuid4().hex
    question = "它在使用前要校准几次？请使用阿拉伯数字。"
    m, answer, done, events = send(student, tid, question, key, agent_id=b["id"])
    check(
        f"H4.1 {name}首问和同句追问的数值、出处、助手",
        meta["citations"]
        and meta["citations"][0]["material_id"] == mid
        and re.search(str(length) + r"\s*(m|米)", first.replace("*", ""), re.I)
        and re.search(str(count) + r"\s*次", answer.replace("*", ""))
        and m["citations"][0]["material_id"] == mid
        and m["agent_id"] == a["id"],
    )
    again = send(student, tid, question, key)
    url = f"/api/threads/{tid}/messages"
    saved = call("GET", url, student)["items"]
    check(
        "H4.4 重试只落一轮",
        again[2] == done
        and again[1] == answer
        and len(saved) == 2
        and saved[1]["meta"]["citations"] == m["citations"],
    )
    check(
        "H4.2 同班其他账号和跨班均不可读写",
        all(
            request(
                method,
                url,
                token=who,
                body=(
                    {"client_message_id": key, "question": "test"}
                    if method == "POST"
                    else None
                ),
            )[:2]
            == request(
                method,
                "/api/threads/9223372036854775806/messages",
                token=who,
                body=(
                    {"client_message_id": key, "question": "test"}
                    if method == "POST"
                    else None
                ),
            )[:2]
            and request("GET", url, token=who)[0] == 404
            for who in (teacher, other)
            for method in ("GET", "POST")
        ),
    )

call("PATCH", path, teacher, {"material_ids": []})
m, answer, _, names = send(student, tid, "请给一个测量时检查仪器的通用建议。")
check(
    "H4.3 空材料绑定仍有回复并明确无讲义依据",
    m["no_evidence"]
    and m["citations"] == []
    and answer.strip()
    and not re.search(r"\[\d+\]", answer),
)
if os.getenv("QA_REAL_MODEL") == "1":
    check(
        "H4.3 真实模型在资料落空时继续回答",
        "degraded" not in names and answer.strip() != "资料中未找到相关内容",
    )
call("PATCH", path, teacher, {"enabled": False})
check(
    "TA1.1/H4.2 停用后可回看、禁止继续",
    all(x["id"] != a["id"] for x in call("GET", "/api/agents", student)["items"])
    and request("GET", url, token=student)[0] == 200
    and request(
        "POST",
        url,
        token=student,
        body={"question": "继续", "client_message_id": uuid.uuid4().hex},
    )[0]
    == 409
    and request("POST", "/api/threads", token=student, body={"agent_id": a["id"]})[0]
    == 404,
)
call("PATCH", "/api/agents/" + str(b["id"]), teacher, {"enabled": False})
