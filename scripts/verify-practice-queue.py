"""Verify real grading durability, submission latency and deduplication in an isolated Compose project."""

import argparse
import concurrent.futures
import json
import math
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apitest"))
from assistant_cases import call, material
from common import login, TEACHER, STUDENT


def main():
    args = argparse.ArgumentParser()
    args.add_argument(
        "--project", required=True, help="Dedicated Compose project under test"
    )
    project = args.parse_args().project
    container = subprocess.check_output(
        [
            "docker",
            "ps",
            "--filter",
            "label=com.docker.compose.project=" + project,
            "--filter",
            "label=com.docker.compose.service=worker",
            "--format",
            "{{.ID}}",
        ],
        text=True,
    ).split()
    if len(container) != 1:
        raise RuntimeError("需要这个隔离项目恰有一个运行中的 worker")
    teacher, _ = login(*TEACHER)
    student, _ = login(*STUDENT)
    tag = uuid4().hex[:8]
    excerpt = "仪器使用前必须校准三次。"
    mid = material(teacher, "异步校准 " + tag, excerpt)
    p = call(
        "POST",
        "/api/practices",
        teacher,
        dict(
            material_id=mid,
            char_start=0,
            excerpt=excerpt,
            question="怎样校准？",
            rubric="明确三次",
            deadline=(datetime.now(timezone.utc) + timedelta(hours=1)).isoformat(),
        ),
        201,
    )
    sk = call(
        "POST",
        "/api/skills",
        teacher,
        {
            "name": "校准初评 " + tag,
            "kind": "practice_grade",
            "instruction": "按讲义原文给分并返回逐字引文。",
            "enabled": True,
        },
    )
    path = f'/api/practices/{p["id"]}/submissions'
    timings = []

    def submit(i):
        start = time.perf_counter()
        r = call("POST", path, student, {"answer": "使用前校准三次"}, 202)
        return r, (time.perf_counter() - start) * 1000

    try:
        subprocess.run(
            ["docker", "stop", container[0]], check=True, stdout=subprocess.DEVNULL
        )
        try:
            with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
                replies = list(pool.map(submit, range(12)))
            receipt = replies[0][0]
            assert all(r == receipt for r, _ in replies)
            p95 = sorted(ms for _, ms in replies)[math.ceil(0.95 * len(replies)) - 1]
            assert call("GET", receipt["status_url"], student)["status"] == "pending"
            print(
                "PASS worker 停止期间 12 个 202，答卷和任务标识相同，轮询仍为 pending",
                flush=True,
            )
        finally:
            subprocess.run(
                ["docker", "start", container[0]], check=True, stdout=subprocess.DEVNULL
            )
        end = time.monotonic() + 150
        states = []
        while time.monotonic() < end:
            status = call("GET", receipt["status_url"], student)["status"]
            if not states or states[-1] != status:
                states.append(status)
            if status not in ("pending", "running"):
                break
            time.sleep(0.2)
        sub = call(
            "GET", "/api/practice-submissions/" + str(receipt["submission_id"]), student
        )
        assert status == "succeeded" and sub["machine_score"] is not None
        audits = call("GET", "/api/audit?limit=100", teacher)["items"]
        graded = [
            e
            for e in audits
            if e["action"] == "practice_grade"
            and e["object_id"] == str(sub["id"])
            and e["result"] == "ok"
        ]
        assert len(graded) == 1 and graded[0]["duration_ms"] > p95
        print(
            json.dumps(
                {
                    "states": states,
                    "accepted_p95_ms": round(p95, 2),
                    "grade_duration_ms": graded[0]["duration_ms"],
                    "receipts": len(replies),
                    "submissions": len(call("GET", path, teacher)["items"]),
                    "successful_grades": len(graded),
                },
                ensure_ascii=False,
            )
        )
    finally:
        call("DELETE", "/api/skills/" + str(sk["id"]), teacher)


if __name__ == "__main__":
    main()
