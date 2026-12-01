"""GET /api/skills：教师可读本班配置，未登录 401，学生 403。"""
import sys, os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../..")))
from common import check, request, login, section, STUDENT, TEACHER

section("GET /api/skills")
code0, _, _ = request("GET", "/api/skills")
check("未登录 401", code0 == 401, f"HTTP {code0}")

student, _ = login(*STUDENT)
code, body, raw = request("GET", "/api/skills", token=student)
check("学生不能读取教师配置", code == 403, f"HTTP {code}")
teacher, _ = login(*TEACHER)
code, body, _ = request("GET", "/api/skills", token=teacher)
check("教师可读", code == 200)
check("返回 items 数组", isinstance(body, dict) and isinstance(body.get("items"), list))
