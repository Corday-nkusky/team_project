"""GET /api/me."""

import os
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from common import BASE, STUDENT, check, login
from route_cases import verify

verify("GET", "/api/me", "student", 200, field="class_id")


def cross_origin(origin, method="OPTIONS", requested="GET", header="Authorization", token=None):
    headers = {"Origin": origin}
    if method == "OPTIONS":
        headers.update({"Access-Control-Request-Method": requested, "Access-Control-Request-Headers": header})
    if token:
        headers["Authorization"] = "Bearer " + token
    req = Request(BASE + "/api/me", headers=headers, method=method)
    try:
        resp = urlopen(req, timeout=15)
    except HTTPError as err:
        resp = err
    with resp:
        return resp.status, resp.headers.get("Access-Control-Allow-Origin")


check("CD2.3 未登记的页面来源预检 403", cross_origin("https://unlisted.example") == (403, None))
origin = os.environ.get("CORS_TEST_ORIGIN", "")
if origin:
    token, _ = login(*STUDENT)
    check("CD2.3 获准 H5 预检 204", cross_origin(origin) == (204, origin))
    check("CD2.3 跨域仍需登录", cross_origin(origin, method="GET") == (401, origin))
    check("CD2.3 获准 H5 带学生令牌读取本人", cross_origin(origin, method="GET", token=token) == (200, origin))
    check("CD2.3 非业务方法 403", cross_origin(origin, requested="TRACE")[0] == 403)
    check("CD2.3 未登记请求头 403", cross_origin(origin, header="Unknown-Header")[0] == 403)
