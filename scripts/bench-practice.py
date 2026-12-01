"""Benchmark accept, poll and search separately against disposable class data."""

import concurrent.futures
import json
import math
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apitest"))
from assistant_cases import call, material
from common import login

teacher, _ = login(
    os.getenv("BENCH_TEACHER", "teacher2"),
    os.getenv("BENCH_TEACHER_PASS", "teacher123"),
)
student, _ = login(
    os.getenv("BENCH_STUDENT", "student2"),
    os.getenv("BENCH_STUDENT_PASS", "student123"),
)
tag = uuid4().hex[:9]
phrase = "采样检查" + tag
mid = material(teacher, "批改负载 " + tag, phrase)
gate = "--gate" in sys.argv
n = int(os.getenv("REQUESTS", "4" if gate else "24"))
levels = [int(x) for x in os.getenv("LEVELS", "1,4" if gate else "1,4,8,16").split(",")]
result = []
deadline = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()


def measure(name, limit, work):
    def sample(i):
        start = time.perf_counter()
        result = work(i)
        return ((time.perf_counter() - start) * 1000, result)

    start = time.perf_counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=limit) as pool:
        outcomes = list(pool.map(sample, range(n)))
    seconds = time.perf_counter() - start
    values = sorted(v for v, _ in outcomes)
    row = dict(
        endpoint=name,
        concurrency=limit,
        requests=n,
        errors=0,
        p95_ms=round(values[math.ceil(0.95 * n) - 1], 2),
        rps=round(n / seconds, 2),
    )
    result.append(row)
    print(row, flush=True)
    return [r for _, r in outcomes]


for limit in levels:
    # Prepare one question per submission so every measured 202 is a new transaction.
    drafts = [
        call(
            "POST",
            "/api/practices",
            teacher,
            dict(
                material_id=mid,
                char_start=0,
                excerpt=phrase,
                question=f"采样核对 {tag}-{limit}-{i}",
                rubric="按原文核对",
                deadline=deadline,
            ),
            201,
        )["id"]
        for i in range(n)
    ]
    jobs = measure(
        "submit",
        limit,
        lambda i: call(
            "POST",
            f"/api/practices/{drafts[i]}/submissions",
            student,
            {"answer": "已核对"},
            202,
        ),
    )
    measure("poll", limit, lambda i: call("GET", jobs[i]["status_url"], student))

    def search(i):
        hits = call(
            "POST", "/api/materials/search", student, {"query": tag, "mode": "keyword"}
        )["hits"]
        if not any(hit["material_id"] == mid for hit in hits):
            raise RuntimeError("未检索到压测材料")

    measure("search", limit, search)
if not gate or os.getenv("OUT"):
    Path(os.getenv("OUT", "reports/practice-bench.json")).write_text(
        json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
if gate:
    max_p95 = float(os.getenv("BENCH_MAX_P95_MS", "1000"))
    min_rate = float(os.getenv("BENCH_MIN_RPS", "5"))
    failed = [row for row in result if row["p95_ms"] > max_p95 or row["rps"] < min_rate]
    if failed:
        raise SystemExit("性能门禁未通过：" + json.dumps(failed, ensure_ascii=False))
    print(
        f"通过 {len(result)} 组接口预算，P95 <= {max_p95:g} ms，吞吐 >= {min_rate:g} 请求/秒"
    )
