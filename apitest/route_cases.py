"""Shared request and assertion helpers for per-operation HTTP contracts."""

from functools import lru_cache
from common import check, login, request, STUDENT, TEACHER


@lru_cache(maxsize=2)
def token(role):
    return login(*(TEACHER if role == "teacher" else STUDENT))[0]


def verify(method, path, role, expected, body=None, field=None):
    unauth, denial, _ = request(method, path, body=body)
    check(
        method + " " + path + " requires authentication",
        unauth == 401 and bool((denial or {}).get("error", {}).get("code")),
    )
    status, value, _ = request(method, path, token=token(role), body=body)
    ok = status == expected
    if expected >= 400:
        ok = ok and bool((value or {}).get("error", {}).get("message"))
    elif field:
        ok = ok and field in (value or {})
    check(f"{role} {method} {path} returns {expected}", ok, f"HTTP {status}")
