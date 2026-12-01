"""Use real Chrome, the running API and seeded demo accounts. --record writes a subtitled MP4."""

import argparse
import base64
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from datetime import datetime, timedelta
from urllib.request import urlopen
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apitest"))
from assistant_cases import agent, call, material
from common import BASE, login, TEACHER, STUDENT


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--record", type=Path)
    parser.add_argument(
        "--threads-only",
        action="store_true",
        help="Verify both contextual follow-ups in the real browser",
    )
    parser.add_argument("--h5-cross-origin", action="store_true", help="Read the live local API from the H5 page on localhost:18082")
    args = parser.parse_args()
    import websocket
    from PIL import Image, ImageDraw, ImageFont, ImageOps

    teacher, _ = login(*TEACHER)
    tag = uuid4().hex[:6]
    title = "光学校准实验 " + tag
    source = "测量前需要校准三次，并记录三次读数的平均值。"
    a = None
    if not args.h5_cross_origin:
        mid = material(teacher, title, source)
        a = agent(teacher, "光学实验助手 " + tag, [mid])
    skills = []
    with tempfile.TemporaryDirectory(prefix="campusclaw-ui-") as tmp:
        folder = Path(tmp)
        chrome = (
            os.environ.get("CHROME")
            or shutil.which("google-chrome")
            or str(
                Path(os.environ.get("PROGRAMFILES", ""))
                / "Google/Chrome/Application/chrome.exe"
            )
        )
        proc = subprocess.Popen(
            [
                chrome,
                "--headless=new",
                "--disable-gpu",
                "--no-first-run",
                "--disable-extensions",
                "--remote-debugging-port=0",
                "--window-size=1280,800",
                "--user-data-dir=" + str(folder / "profile"),
                "about:blank",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        ws = None
        try:
            portfile = folder / "profile/DevToolsActivePort"
            for _ in range(150):
                if portfile.exists() and portfile.read_text().strip():
                    break
                time.sleep(0.1)
            port = portfile.read_text().splitlines()[0]
            target = next(
                t
                for t in json.load(urlopen("http://127.0.0.1:" + port + "/json/list"))
                if t["type"] == "page"
            )
            ws = websocket.create_connection(
                target["webSocketDebuggerUrl"], suppress_origin=True, timeout=15
            )
            counter = 0
            lock = threading.Lock()
            stop = threading.Event()
            frames = []
            labels = []
            caption = ["CampusClaw · 教师从本班讲义出题，学生凭原文提问、作答与订正。"]

            def cdp(method, params=None):
                nonlocal counter
                with lock:
                    counter += 1
                    i = counter
                    ws.send(
                        json.dumps({"id": i, "method": method, "params": params or {}})
                    )
                    while True:
                        res = json.loads(ws.recv())
                        if res.get("id") == i:
                            if "error" in res:
                                raise RuntimeError(res["error"]["message"])
                            return res.get("result", {})

            def js(expr):
                result = cdp(
                    "Runtime.evaluate",
                    {"expression": expr, "returnByValue": True, "awaitPromise": True},
                )
                if "exceptionDetails" in result:
                    raise RuntimeError(
                        result["exceptionDetails"]
                        .get("exception", {})
                        .get("description", "browser expression failed")[:300]
                    )
                return result.get("result", {}).get("value")

            def wait(expr, limit=24):
                end = time.monotonic() + limit
                while time.monotonic() < end:
                    if js(expr):
                        return
                    time.sleep(0.13)
                raise AssertionError(
                    "网页未达到预期："
                    + expr[:115]
                    + " | "
                    + str(js("document.body.innerText.slice(-250)"))
                )

            def pause(label, seconds=1.35):
                print("PASS", label, flush=True)
                caption[0] = label
                if args.record:
                    time.sleep(seconds)

            def click(text, where="button"):
                selector = (
                    "Array.from(document.querySelectorAll("
                    + json.dumps(where)
                    + ")).find(b=>b.textContent.trim()==="
                    + json.dumps(text)
                    + ")"
                )
                wait("!!(" + selector + ") && !(" + selector + ").disabled")
                js(selector + ".click()")

            def field(sel, v):
                el = "document.querySelector(" + json.dumps(sel) + ")"
                wait("!!" + el)
                js(
                    "(()=>{const e="
                    + el
                    + ";e.focus();Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),'value').set.call(e,"
                    + json.dumps(str(v))
                    + ");e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));})()"
                )

            def visit(path):
                cdp("Page.navigate", {"url": BASE + path})
                wait("document.readyState==='complete'")

            def signin(creds):
                field("#u", creds[0])
                field("#p", creds[1])
                click("登录")
                wait("!!document.querySelector('.home-cards')")

            def nav(name):
                click(name, ".main-nav button")

            captured_errors = []

            def capture():
                try:
                    font_path = next(
                        (
                            p
                            for p in (
                                Path("C:/Windows/Fonts/msyh.ttc"),
                                Path(
                                    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"
                                ),
                            )
                            if p.exists()
                        ),
                        None,
                    )
                    font = (
                        ImageFont.truetype(str(font_path), 23)
                        if font_path
                        else ImageFont.load_default()
                    )
                    while not stop.is_set():
                        raw = cdp(
                            "Page.captureScreenshot",
                            {
                                "format": "jpeg",
                                "quality": 82,
                                "captureBeyondViewport": False,
                            },
                        )["data"]
                        im = Image.open(io.BytesIO(base64.b64decode(raw))).convert(
                            "RGB"
                        )
                        im = ImageOps.contain(im, (1280, 768))
                        frame = Image.new("RGB", (1280, 824), "#142b24")
                        frame.paste(
                            im, ((1280 - im.width) // 2, (768 - im.height) // 2)
                        )
                        ImageDraw.Draw(frame).text(
                            (28, 781), caption[0], font=font, fill="white"
                        )
                        name = folder / ("frame-%05d.jpg" % len(frames))
                        frame.save(name, quality=85)
                        frames.append(name)
                        labels.append(caption[0])
                        stop.wait(0.45)
                except Exception as e:
                    captured_errors.append(str(e))

            cdp(
                "Emulation.setDeviceMetricsOverride",
                {"width": 1280, "height": 768, "deviceScaleFactor": 1, "mobile": False},
            )
            if args.h5_cross_origin:
                import http.server

                html = (ROOT / "frontend/public/h5.html").read_text(encoding="utf-8")
                html = html.replace('name="campus-api-origin" content=""', 'name="campus-api-origin" content="' + BASE + '"')

                class Page(http.server.BaseHTTPRequestHandler):
                    def do_GET(self):
                        self.send_response(200)
                        self.send_header("Content-Type", "text/html; charset=utf-8")
                        self.end_headers()
                        self.wfile.write(html.encode())

                    def log_message(self, *args):
                        pass

                with http.server.ThreadingHTTPServer(("127.0.0.1", 18082), Page) as demo:
                    threading.Thread(target=demo.serve_forever, daemon=True).start()
                    try:
                        cdp("Page.navigate", {"url": "http://localhost:18082/h5.html"})
                        wait("location.hostname==='localhost' && !!document.getElementById('user')")
                        field("#user", STUDENT[0])
                        field("#pass", STUDENT[1])
                        js("document.getElementById('loginBtn').click()")
                        wait("!!sessionStorage.getItem('h5_access') && !document.getElementById('answerCard').classList.contains('hidden')")
                        print("PASS CD2.3 独立 H5 来源完成预检、登录并读取本班作业", flush=True)
                        cdp("Page.navigate", {"url": "http://127.0.0.1:18082/h5.html"})
                        wait("location.hostname==='127.0.0.1' && location.port==='18082' && !!document.getElementById('user')")
                        blocked = js("fetch(" + json.dumps(BASE + "/api/me") + ",{headers:{Authorization:'Bearer fixture'}}).then(()=>false).catch(()=>true)")
                        if not blocked:
                            raise AssertionError("未登记来源应被浏览器的跨域预检阻止")
                        print("PASS CD2.3 未登记页面无法跨域读取 API", flush=True)
                    finally:
                        demo.shutdown()
                return
            if args.threads_only:
                import re

                facts = [("青栎", 2, 3), ("蓝槐", 4, 7)]
                materials = [
                    material(
                        teacher,
                        name + "采样规程 " + tag,
                        f"{name}规程。采样尺长 {length} m，使用前必须校准 {count} 次。",
                    )
                    for name, length, count in facts
                ]
                binding = agent(teacher, "双讲义复测 " + tag, materials)
                try:
                    visit("/")
                    signin(STUDENT)
                    nav("助手会话")
                    for name, length, count in facts:
                        selection = "document.querySelector('.thread-layout select')"
                        wait(
                            "Array.from("
                            + selection
                            + "?.options || []).some(x=>x.value==="
                            + json.dumps(str(binding["id"]))
                            + ")"
                        )
                        field(".thread-layout select", binding["id"])
                        click("新建会话")
                        wait("document.querySelector('.thread-messages h2')?.innerText==="+json.dumps(binding["name"])+" && !!document.querySelector('.thread-messages textarea') && !document.querySelectorAll('.qa-turn').length && !document.querySelector('.thread-messages textarea').disabled")

                        for n, (q, pattern) in enumerate(
                            [
                                (
                                    name
                                    + "规程里的采样尺有多长？请使用阿拉伯数字回答。",
                                    str(length) + r"\s*(m|米)",
                                ),
                                (
                                    "它在使用前需要校准几次？请使用阿拉伯数字回答。",
                                    str(count) + r"\s*次",
                                ),
                            ],
                            1,
                        ):
                            field(".thread-messages textarea", q)
                            click("发送")
                            wait(
                                "document.querySelectorAll('.qa-turn').length==="
                                + str(n)
                                + " && !document.querySelector('.thread-messages button[type=button]') && !!document.querySelector('.qa-turn:last-of-type .ghost')",
                                160,
                            )
                            answer = js(
                                "document.querySelector('.qa-turn:last-of-type .turn-answer').innerText"
                            ).replace("*", "")
                            assert re.search(pattern, answer, re.I), (name, q, answer)
                            assert name in js(
                                "document.querySelector('.qa-turn:last-of-type .ghost').innerText"
                            )
                        cdp("Page.reload")
                        wait("document.querySelectorAll('.qa-turn').length===2")
                        js(
                            "document.querySelector('.qa-turn:last-of-type .ghost').click()"
                        )
                        wait("!!document.querySelector('.reader-body mark')")
                        assert name in js(
                            "document.querySelector('.reader-panel').innerText"
                        )
                        js("document.querySelector('.reader-close').click()")
                        field(
                            ".thread-messages textarea",
                            "把刚才校准次数再用数字回答一次。",
                        )
                        click("发送")
                        wait(
                            "document.querySelectorAll('.qa-turn').length===3 && !document.querySelector('.thread-messages button[type=button]') && !!document.querySelector('.qa-turn:last-of-type .ghost')",
                            160,
                        )
                        pause(
                            f"H4.1 {name}：真实首轮 {length} m、相同第二问 {count} 次、刷新并完成第三轮"
                        )
                    return
                finally:
                    call(
                        "PATCH",
                        "/api/agents/" + str(binding["id"]),
                        teacher,
                        {"enabled": False},
                    )
            rec = None
            if args.record:
                from urllib.parse import quote

                terminal = "<meta charset=utf-8><body style='background:#11251e;color:#d6e7d9;font:24px Consolas,monospace;padding:30px'><h2>CampusClaw · 课程验收</h2><pre id=term style='white-space:pre-wrap;font-size:21px'></pre>"
                cdp(
                    "Page.navigate",
                    {"url": "data:text/html;charset=utf-8," + quote(terminal)},
                )
                wait("!!document.querySelector('#term')")
                rec = threading.Thread(target=capture, daemon=True)
                rec.start()
                time.sleep(2.4)
                for script, suffix in [
                    ("make check", []),
                    ("make check-security", ["security"]),
                ]:
                    command = ["node", "scripts/make-check.mjs", *suffix]
                    caption[0] = (
                        "在项目根目录执行 "
                        + " ".join(command)
                        + "，显示本次执行的输出。"
                    )
                    lines = ["$ " + " ".join(command)]

                    def display():
                        js(
                            "document.getElementById('term').textContent="
                            + json.dumps("\n".join(lines[:1] + lines[1:][-17:]))
                        )

                    display()
                    env = {**os.environ, "PYTHONUTF8": "1"}
                    run = subprocess.Popen(
                        command,
                        cwd=ROOT,
                        env=env,
                        stdout=subprocess.PIPE,
                        stderr=subprocess.STDOUT,
                        text=True,
                        encoding="utf-8",
                        errors="replace",
                    )
                    for line in run.stdout:
                        if line.strip():
                            lines.append(line.rstrip())
                            display()
                    if run.wait() != 0:
                        raise AssertionError("门禁退出码 " + str(run.returncode))
                    lines.append("exit 0")
                    display()
                    pause("门禁退出码 0 · " + script, 2.1)
            skills = [
                call(
                    "POST",
                    "/api/skills",
                    teacher,
                    {
                        "kind": k,
                        "name": k + tag,
                        "instruction": instruction,
                        "enabled": True,
                    },
                )
                for k, instruction in [
                    ("practice_grade", "按原文打分并给出逐字摘录。"),
                    ("mistake_hint", "用一个问题引导复查原答。"),
                ]
            ]
            visit("/")
            pause("教师登录，进入自己任教的班级。")
            signin(TEACHER)
            pause("教师主页展示本班讲义、助手和作业。")
            nav("助手配置")
            wait("!!document.querySelector('fieldset')")
            pause("教师可以把角色、讲义和技能绑定到本班助手。")
            nav("班级作业")
            js("document.querySelector('.practice-compose summary').click()")
            field(".practice-compose select", mid)
            wait("!!document.querySelector('textarea[readonly]')")
            js(
                "(()=>{const e=document.querySelector('textarea[readonly]');e.focus();e.setSelectionRange(0,e.value.length);e.dispatchEvent(new Event('select',{bubbles:true}));document.dispatchEvent(new Event('selectionchange'));})()"
            )
            click("使用所选原文")
            wait("!!document.querySelector('.practice-compose blockquote')")
            field("[name=question]", "校准后应怎样记录读数？ " + tag)
            field("[name=rubric]", "取三次校准读数的平均值")
            field(
                "[name=deadline]",
                (datetime.now() + timedelta(days=2)).strftime("%Y-%m-%dT%H:%M"),
            )
            pause("教师选择讲义原句、填写私有评分要点与截止时间。")
            click("发布作业")
            wait(
                "document.querySelector('.practice-page section h2')?.innerText.includes("
                + json.dumps(tag)
                + ")"
            )
            pause("题目已发布，教师可以从这里复核已交答卷。")
            click("退出登录")
            signin(STUDENT)
            nav("教学材料")
            field("input[type=search]", tag)
            field(".lecture-search select", "keyword")
            click("搜索")
            wait("!!document.querySelector('.search-hit button')")
            js("document.querySelector('.search-hit button').click()")
            wait("!!document.querySelector('.reader-body mark')")
            pause("学生检索讲义，命中的片段在原文中高亮。")
            js("document.querySelector('.reader-close').click()")
            nav("助手会话")
            wait(
                "!!document.querySelector('select option[value="
                + json.dumps(str(a["id"]))
                + "]')"
            )
            field(".thread-layout select", a["id"])
            click("新建会话")
            field(".thread-messages textarea", "按光学实验讲义，测量前校准几次？")
            click("发送")
            wait(
                "!!document.querySelector('.qa-turn .ghost') && !document.querySelector('.thread-messages button[type=button]')",
                125,
            )
            pause("助手按本轮讲义回答，引用可以直接打开。")
            js("document.querySelector('.qa-turn .ghost').click()")
            wait("!!document.querySelector('.reader-body mark')")
            pause("从回答的引用回到同一段讲义。")
            js("document.querySelector('.reader-close').click()")
            cdp("Page.reload")
            wait("!!document.querySelector('.qa-turn .turn-answer')")
            pause("刷新后，学生自己的会话和引用仍可回看。")
            nav("班级作业")
            wait("!!document.querySelector('textarea[name=answer]')")
            field("[name=answer]", "我只记第一次读数。")
            click("提交作业")
            wait("document.body.innerText.includes('已受理')")
            pause("学生提交后收到任务标识，页面自动轮询。")
            click("退出登录")
            signin(TEACHER)
            nav("班级作业")
            wait("!!document.querySelector('[name=score]')")
            field("[name=score]", 8)
            click("保存复核分")
            wait("document.body.innerText.includes('教师复核 8')")
            pause("教师将成绩复核为 8 分，机器初评单独保留。")
            nav("操作审计")
            wait("document.body.innerText.includes('grade_review')")
            pause("审计记录关联改分人、答卷和时间。")
            nav("运行观测")
            wait("!!document.querySelector('svg[aria-label*=每小时]')")
            pause("三项技能调用趋势、错误率、接口 P95 和本班队列。")
            click("退出登录")
            signin(STUDENT)
            nav("班级作业")
            wait("!!document.querySelector('[name=correction]')")
            click("查看错因提示")
            wait("!!document.querySelector('.search-hit [role=status]')", 90)
            field("[name=correction]", "应该取三次校准读数的平均值。")
            click("提交订正")
            wait("document.body.innerText.includes('已提交订正')")
            pause("学生查看错因、提交订正，原答与成绩可以回查。", 2.25)
            mobile = call(
                "POST",
                "/api/practices",
                teacher,
                {
                    "material_id": mid,
                    "char_start": 0,
                    "excerpt": source,
                    "question": "手机实验 · " + tag,
                    "rubric": "三次和平均值",
                    "deadline": (
                        datetime.now().astimezone() + timedelta(days=1)
                    ).isoformat(),
                },
                201,
            )
            cdp(
                "Emulation.setDeviceMetricsOverride",
                {"width": 414, "height": 736, "deviceScaleFactor": 1, "mobile": True},
            )
            visit("/h5.html")
            field("#user", STUDENT[0])
            field("#pass", STUDENT[1])
            click("登录")
            wait("!document.querySelector('#answerCard').classList.contains('hidden')")
            pause("手机轻量端复用相同班级、作业提交和任务接口。")
            field("#practice", mobile["id"])
            field("#answer", "重复三次，记录平均值。")
            click("提交并领取批改任务")
            wait(
                "document.querySelector('#answerState').innerText.includes('HTTP 202')"
            )
            click("从第 2 步的任务标识开始轮询")
            wait(
                "document.querySelector('#pollState').innerText.includes('succeeded')",
                130,
            )
            pause("手机端实际提交获得 202，批改任务已完成。")
            click("退出并切换班级账号")
            wait(
                "!sessionStorage.getItem('h5_access') && !!document.querySelector('#user')"
            )
            field("#user", "student2")
            field("#pass", "student123")
            click("登录")
            wait("!document.querySelector('#crossCard').classList.contains('hidden')")
            field("#otherId", mid)
            click("尝试读取")
            wait("document.querySelector('#crossState').innerText.includes('HTTP 404')")
            pause("切换到另一班账号，同一讲义返回 404。", 2.2)
            if args.record:
                stop.set()
                rec.join(10)
                if captured_errors or len(frames) < 10:
                    raise RuntimeError("录屏错误：" + str(captured_errors))
                import imageio_ffmpeg

                # Compress long waits while retaining the actual beginning, progress and outcome of each step.
                from itertools import groupby

                chosen = []
                for label, group in groupby(
                    zip(labels, frames), key=lambda pair: pair[0]
                ):
                    segment = [path for _, path in group]
                    n = min(16, max(6, len(segment)))
                    chosen.extend(
                        segment[round(i * (len(segment) - 1) / (n - 1))]
                        for i in range(n)
                    )
                movie = folder / "cut"
                movie.mkdir()
                for i, frame in enumerate(chosen):
                    os.link(frame, movie / ("frame-%05d.jpg" % i))
                fps = max(2, len(chosen) / 165)
                args.record.parent.mkdir(parents=True, exist_ok=True)
                subprocess.run(
                    [
                        imageio_ffmpeg.get_ffmpeg_exe(),
                        "-loglevel",
                        "error",
                        "-y",
                        "-framerate",
                        str(fps),
                        "-i",
                        str(movie / "frame-%05d.jpg"),
                        "-c:v",
                        "libx264",
                        "-preset",
                        "fast",
                        "-pix_fmt",
                        "yuv420p",
                        "-movflags",
                        "+faststart",
                        str(args.record),
                    ],
                    check=True,
                )
                print(
                    "MP4",
                    len(frames),
                    "真实浏览器帧",
                    round(len(chosen) / fps, 1),
                    "秒",
                    flush=True,
                )
        finally:
            if "stop" in locals():
                stop.set()
            if ws:
                ws.close()
            proc.terminate()
            proc.wait(12)
            if a is not None:
                call("PATCH", "/api/agents/" + str(a["id"]), teacher, {"enabled": False})
            for sk in skills:
                call("DELETE", "/api/skills/" + str(sk["id"]), teacher)


if __name__ == "__main__":
    main()
