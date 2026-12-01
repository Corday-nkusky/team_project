"""Check all search modes before, during, and after a Qdrant outage in a nominated test stack."""

import argparse
import subprocess
import sys
import time
from pathlib import Path
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apitest"))
from assistant_cases import material
from common import STUDENT, TEACHER, login, request


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--project", required=True, help="Dedicated Compose project under test")
    project = parser.parse_args().project
    containers = subprocess.check_output(
        ["docker", "ps", "--filter", f"label=com.docker.compose.project={project}",
         "--filter", "label=com.docker.compose.service=qdrant", "--format", "{{.ID}}"],
        text=True,
    ).split()
    if len(containers) != 1:
        raise RuntimeError("隔离项目应恰有一个运行中的 Qdrant")

    teacher, _ = login(*TEACHER)
    student, _ = login(*STUDENT)
    tag = "量规" + uuid4().hex[:12]
    material_id = material(teacher, tag, f"{tag} 的校准频率为每日三次。")

    def check_modes(phase, dense_status):
        for mode in ("keyword", "vector", "hybrid"):
            status, data, _ = request("POST", "/api/materials/search", token=student,
                                      body={"query": tag, "mode": mode})
            expected = 200 if mode == "keyword" else dense_status
            assert status == expected, (phase, mode, status, expected)
            if status == 200:
                assert any(hit["material_id"] == material_id for hit in data["hits"]), (phase, mode)
                result = "命中本轮原文"
            else:
                assert data["error"]["code"] == "vector_unavailable" and "hits" not in data
                result = "vector_unavailable"
            print(f"{phase} {mode} HTTP {status} {result}", flush=True)

    check_modes("正常", 200)
    try:
        subprocess.run(["docker", "stop", containers[0]], check=True, stdout=subprocess.DEVNULL)
        check_modes("暂停", 503)
    finally:
        subprocess.run(["docker", "start", containers[0]], check=True, stdout=subprocess.DEVNULL)
    for _ in range(90):
        if request("GET", "/health", timeout=5)[0] == 200:
            break
        time.sleep(1)
    check_modes("恢复", 200)


if __name__ == "__main__":
    main()
