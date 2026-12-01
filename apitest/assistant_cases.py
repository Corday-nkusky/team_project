"""材料助手端到端测试共用的真实 HTTP 操作。"""

import json
import time
import urllib.request
import uuid
from common import BASE, request


def call(method, path, token, body=None, expected=200):
    code, data, _ = request(method, path, token=token, body=body, timeout=100)
    if code != expected:
        raise AssertionError(f"{method} {path}: HTTP {code}, expected {expected}")
    return data


def ready(token, task):
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        state = call("GET", "/api/tasks/" + task["task_id"], token)
        if state["status"] == "succeeded":
            return task["material_id"]
        if state["status"] in ("dead", "failed"):
            raise AssertionError(f"索引状态 {state['status']}")
        time.sleep(0.3)
    raise AssertionError("材料索引超时")


def material(token, title, content):
    task = call(
        "POST", "/api/materials", token, {"title": title, "content": content}, 202
    )
    return ready(token, task)


def agent(token, name, materials, skills=()):
    return call(
        "POST",
        "/api/agents",
        token,
        {"name": name, "material_ids": materials, "skill_ids": list(skills)},
        201,
    )


def thread(token, agent_id):
    return call("POST", "/api/threads", token, {"agent_id": agent_id}, 201)["id"]


def send(token, tid, question, key=None, **extra):
    data = {"question": question, "client_message_id": key or uuid.uuid4().hex, **extra}
    req = urllib.request.Request(
        BASE + f"/api/threads/{tid}/messages",
        data=json.dumps(data).encode(),
        headers={
            "Content-Type": "application/json",
            "Authorization": "Bearer " + token,
        },
    )
    events = []
    with urllib.request.urlopen(req, timeout=200) as response:
        event = ""
        for raw in response:
            line = raw.decode().rstrip("\r\n")
            if line.startswith("event:"):
                event = line[6:].strip()
            elif line.startswith("data:"):
                events.append((event, json.loads(line[5:])))
    if not events or events[0][0] != "meta" or events[-1][0] != "done":
        raise AssertionError(f"流不完整 {[name for name, _ in events]}")
    return (
        events[0][1],
        "".join(item["text"] for name, item in events if name == "delta"),
        events[-1][1],
        [name for name, _ in events],
    )
