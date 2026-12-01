"""端到端：连接自建工具服务 → 保存引用 formula_hint 的技能 → 提问 → 调用记录出现成功。

不依赖模型网关：无网关时按技能显式 tool_refs 执行一次（design D6 / spec MC3）。
核对 meta.tool_calls 与 GET /api/mcp/calls 里的 tool@server 一致（spec MC5.1）。
"""
import sys, os, uuid, json, time, re
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../..")))
from common import check, request, login, section, mcp_token, TEACHER, STUDENT, BASE
import urllib.request

section("端到端：技能 → 工具调用 → 记录")

teacher, _ = login(*TEACHER)
student, _ = login(*STUDENT)
suffix = uuid.uuid4().hex[:8]
server_name = "e2e-srv-" + suffix
skill_name = "e2e-skill-" + suffix
token = mcp_token()

# 1) 登记并连接自建服务。
code, srv, raw = request("POST", "/api/mcp/servers", token=teacher, body={
    "name": server_name, "base_url": "http://mcp-server:8090", "auth_token": token,
})
if code != 200 or not srv:
    check("前置：登记服务", False, f"HTTP {code} {raw[:200]}")
    raise SystemExit(0)
sid = srv["id"]
code, conn, raw = request("POST", f"/api/mcp/servers/{sid}/connect", token=teacher)
if code != 200:
    check("前置：连接服务", False, f"HTTP {code} {raw[:200]}（请确认 mcp-server 已启动）")
    raise SystemExit(0)
check("连接成功", conn.get("connected") is True)
ref = "formula_hint@" + server_name

# 2) 保存引用该工具的技能。
code, sk, raw = request("POST", "/api/skills", token=teacher, body={
    "name": skill_name, "kind": "solve_hint", "enabled": True,
    "instruction": "给一个分步线索，不直接给答案。", "tool_refs": [ref],
})
if code != 200:
    check("前置：保存技能", False, f"HTTP {code} {raw[:200]}")
    raise SystemExit(0)
check("技能保存成功且引用一致", ref in (sk or {}).get("tool_refs", []))

# 独立助手绑定本用例创建的技能，避免其他测试的班级技能改变候选集。
from assistant_cases import agent, call, material, send, thread
mid = material(teacher, "单位实验" + suffix, "单位实验的采样尺长 2 m。做题从已知条件开始，再列出换算关系。")
call("POST", "/api/skills", teacher, {
    "name": skill_name, "kind": "solve_hint", "applies_when": "*", "enabled": True,
    "instruction": "先给分步提示，学生已经给出数值时可核对。", "tool_refs": [ref, "unit_convert@" + server_name]})
a = agent(teacher, "工具实验" + suffix, [mid], [sk["id"]])
tid = thread(student, a["id"])
question = "请实际调用 formula_hint 工具，按单位实验讲义给一个分步提示。"
meta, _, done, evs = send(student, tid, question)
calls_in_meta = meta.get("tool_calls", [])
check("MC6.1 引导工具成功且 meta 先于正文", evs[0] == "meta" and "delta" in evs and
      any(c["tool_ref"] == ref and c["result"] == "ok" for c in calls_in_meta))
check("meta.skill 标记启用", (meta.get("skill") or {}).get("enabled") is True)
items = call("GET", "/api/mcp/calls?limit=50", teacher)["items"]
match = [c for c in items if c["tool_ref"] == ref and c.get("turn_id") == done["turn_id"]]
check("MC6.4 记录、学生消息与助手会话可对回", any(c["result"] == "ok" and c["conversation_id"] == str(tid) and c["round"] >= 1 and c["actor_name"] for c in match))
if os.getenv("QA_REAL_MODEL") == "1":
    plain, _, _, events = send(student,tid,"只从讲义摘录采样尺长度，直接引用原句，不需要工具。")
    check("MC6.1 真实模型在同一候选集选择零调用", plain["tool_mode"]=="model" and plain["tool_calls"]==[] and "degraded" not in events)
    unit, answer, receipt, events = send(student,tid,"请只调用一次 unit_convert，把讲义中的 2 m 换成 cm，并写出工具给出的数值和单位。")
    uc = unit["tool_calls"]
    check("MC6.1 真实模型仅选中单位换算并成功", unit["tool_mode"]=="model" and len(uc)==1 and uc[0]["tool_ref"]=="unit_convert@"+server_name and uc[0]["result"]=="ok" and re.search(r"(?<![\d.])200(?:\.0+)?(?![\d.])", answer) and re.search(r"cm|厘米", answer, re.I) and "degraded" not in events)
    check("MC6.4 实际换算记录关联消息", any(c["turn_id"]==receipt["turn_id"] and c["conversation_id"]==str(tid) and c["tool_ref"]==uc[0]["tool_ref"] and c["result"]=="ok" for c in call("GET","/api/mcp/calls?limit=50",teacher)["items"]) if uc else False)

# 断开已登记的服务应让已经绑定的工具立即失效。
call("POST", f"/api/mcp/servers/{sid}/disconnect", teacher)
after, _, receipt, _ = send(student, tid, question)
check("MC6.3 断开后被拒并留记录", any(c["tool_ref"] == ref and c["result"] == "denied" for c in after["tool_calls"]) and
      any(c["turn_id"] == receipt["turn_id"] and c["result"] == "denied" for c in call("GET","/api/mcp/calls?limit=50",teacher)["items"]))
call("PATCH", "/api/agents/"+str(a["id"]), teacher, {"enabled":False})
call("DELETE", "/api/skills/"+str(sk["id"]), teacher)
call("DELETE", "/api/mcp/servers/"+str(sid), teacher)
