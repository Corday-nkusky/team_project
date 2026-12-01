"""原件、字符位置和独立三种检索。"""

import hashlib
import os
import urllib.request
import uuid
from assistant_cases import call, ready
from common import BASE, check, login, request, TEACHER, STUDENT

teacher, _ = login(*TEACHER)
student, _ = login(*STUDENT)
foreign, _ = login("student2", "student123")
tag = uuid.uuid4().hex
raw = ("索引校验 " + tag + "\r\n\r\n🧭记号 " + tag + " 位于原文。").encode()


def upload(payload_bytes=raw, filename="source.md", mime="text/markdown"):
    boundary = uuid.uuid4().hex
    payload = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{filename}"\r\nContent-Type: {mime}\r\n\r\n'.encode()
        + payload_bytes
        + f"\r\n--{boundary}--\r\n".encode()
    )
    req = urllib.request.Request(
        BASE + "/api/materials",
        data=payload,
        headers={
            "Content-Type": "multipart/form-data; boundary=" + boundary,
            "Authorization": "Bearer " + teacher,
        },
    )
    import json

    with urllib.request.urlopen(req, timeout=30) as resp:
        assert resp.status == 202
        return json.load(resp)


task = upload()
mid = ready(teacher, task)
detail = call("GET", f"/api/materials/{mid}", student)
f = detail["files"][0]
path = f'/api/materials/{mid}/files/{f["id"]}/download'
with urllib.request.urlopen(
    urllib.request.Request(BASE + path, headers={"Authorization": "Bearer " + student})
) as resp:
    check(
        "MR3.1 原文件名、下载字节与 SHA-256 一致",
        resp.read() == raw
        and f["sha256"] == hashlib.sha256(raw).hexdigest()
        and "source.md" in resp.headers["Content-Disposition"],
    )
check(
    "MR3.2 未登录、跨班与错误配对拒绝",
    request("GET", path)[0] == 401
    and request("GET", path, token=foreign)[0] == 404
    and request(
        "GET", f'/api/materials/999999999/files/{f["id"]}/download', token=student
    )[0]
    == 404,
)
check(
    "MR3.3 重投文件不重复存原件",
    upload()["material_id"] == mid
    and len(call("GET", f"/api/materials/{mid}", teacher)["files"]) == 1,
)
for mode in ("keyword", "vector", "hybrid"):
    code, res, _ = request(
        "POST",
        "/api/materials/search",
        token=student,
        body={"mode": mode, "query": tag},
    )
    if mode == "hybrid":
        default_code, default_result, _ = request(
            "POST", "/api/materials/search", token=student, body={"query": tag}
        )
        def hit_ids(result):
            return [(hit["material_id"], hit["chunk_id"]) for hit in result.get("hits", [])]
        check(
            "KS1.1 省略模式与显式混合得到相同候选或依赖状态",
            default_code == code
            and default_result.get("mode") == res.get("mode")
            and default_result.get("error") == res.get("error")
            and hit_ids(default_result) == hit_ids(res),
        )
    if mode != "keyword" and code == 503 and os.getenv("QA_REAL_MODEL") != "1":
        check(
            "KS1.2 未配向量依赖时明确不可用",
            res["error"]["code"] == "vector_unavailable",
        )
        continue
    assert code == 200, (mode, code)
    relevant = [h for h in res["hits"] if h["material_id"] == mid]
    check(
        "KS1.1 " + mode + " 可从字符位置定位原文",
        bool(relevant)
        and all(
            detail["content"][h["char_start"] : h["char_end"]] == h["snippet"]
            for h in relevant
        ),
    )
check(
    "KS1.3 不能搜出另一班的真实命中",
    all(
        h["material_id"] != mid
        for h in call(
            "POST", "/api/materials/search", foreign, {"query": tag, "mode": "keyword"}
        )["hits"]
    ),
)
check(
    "KS1.2 空查询和非法模式",
    all(
        request("POST", "/api/materials/search", token=student, body=b)[0] == 400
        for b in ({"query": " "}, {"query": tag, "mode": "unknown"})
    ),
)


# A minimal text PDF with valid xref offsets. Distinct trailer comments preserve the same extracted lecture.
def text_pdf(text):
    stream = b"BT /F1 14 Tf 20 100 Td (" + text.encode("ascii") + b") Tj ET"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length "
        + str(len(stream)).encode()
        + b" >>\nstream\n"
        + stream
        + b"\nendstream",
    ]
    data = bytearray(b"%PDF-1.4\n%layout-A\n")
    offsets = [0]
    for n, obj in enumerate(objects, 1):
        offsets.append(len(data))
        data.extend(f"{n} 0 obj\n".encode() + obj + b"\nendobj\n")
    xref = len(data)
    data.extend(b"xref\n0 6\n0000000000 65535 f \n")
    for offset in offsets[1:]:
        data.extend(f"{offset:010} 00000 n \n".encode())
    data.extend(
        f"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    )
    return bytes(data)


pdf = text_pdf("Course " + tag)
second = pdf.replace(b"%layout-A", b"%layout-B", 1)
p1 = upload(pdf, "optics.pdf", "application/pdf")
p2 = upload(second, "optics.pdf", "application/pdf")
pid = ready(teacher, p1)
files = call("GET", f"/api/materials/{pid}", student)["files"]
check(
    "MR3.3 同文字不同 PDF 保留两份原件和一份索引任务",
    p1["task_id"] == p2["task_id"] and p2["material_id"] == pid and len(files) == 2,
)
for original in files:
    url = f'/api/materials/{pid}/files/{original["id"]}/download'
    req = urllib.request.Request(
        BASE + url, headers={"Authorization": "Bearer " + student}
    )
    with urllib.request.urlopen(req) as response:
        data = response.read()
        check(
            "MR3.1 PDF 原字节、文件名和摘要",
            data in (pdf, second)
            and original["sha256"] == hashlib.sha256(data).hexdigest()
            and response.headers.get_content_type() == "application/pdf"
            and original["name"] == "optics.pdf",
        )
legacy = call(
    "POST",
    "/api/materials",
    teacher,
    {"title": "仅正文" + tag, "content": "无上传文件" + tag},
    202,
)
check(
    "MR3.2 历史形态可阅读且没有虚构文件",
    call("GET", f'/api/materials/{legacy["material_id"]}', student)["files"] == [],
)

for extra in ({},{"class_id":1}):
    res=call("POST","/api/materials/search",foreign,{"query":tag,"mode":"keyword",**extra})
    check("KS1.3 独有词与伪造班级字段都返回空数组",res["hits"]==[])
