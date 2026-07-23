import asyncio
import copy
import json
from pathlib import Path

from playwright.async_api import async_playwright


STATE = {
    "config": {
        "xnm": "2025",
        "xqm": "12",
        "semester_name": "2025-2026学年 下学期",
        "interval_minutes": 10,
        "notify_pushplus": True,
        "notify_desktop": True,
        "start_minimized": False,
    },
    "academic_years": [
        {"value": str(year), "label": f"{year}-{year + 1}学年"}
        for year in range(2026, 2019, -1)
    ],
    "pushplus_configured": True,
    "pushplus_token": "example-token-visible-in-plain-text",
    "session": {"state": "ready", "message": "校园网直连 · 已登录"},
    "connection": {
        "mode": "campusdirect",
        "label": "校园网直连",
        "detecting": False,
        "detected_at": "2026-07-23T21:19:00+08:00",
        "login_button": "校园网登录",
    },
    "scheduler": {"active": True, "next_check": "2026-07-23T21:30:00+08:00"},
    "querying": False,
    "checked_at": "2026-07-23T21:20:00+08:00",
    "scores": [
        {"course_name": "人工智能课程设计", "score": "良好", "grade_point": "3.70", "credit": "1.0"},
        {"course_name": "微积分II(二)", "score": "95", "grade_point": "4.00", "credit": "5.0"},
        {"course_name": "经典控制理论与应用", "score": "93", "grade_point": "4.00", "credit": "4.0"},
    ],
    "notifications": [],
    "diagnostics": {"log_path": "C:\\Users\\User\\AppData\\Roaming\\SCUTScoreChecker\\app.log", "recent_logs": ["21:20:00 [INFO] 查询完成：3 门课程"]},
    "toast": None,
    "toast_error": False,
}


async def main():
    root = Path(__file__).resolve().parents[1]
    output = root / "build" / "ui-screenshots"
    page_url = (root / "src" / "SCUTScoreChecker" / "www" / "index.html").as_uri()
    output.mkdir(parents=True, exist_ok=True)
    failures = []
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(channel="msedge", headless=True)
        for width in (320, 768, 1180, 1440):
            page = await browser.new_page(viewport={"width": width, "height": 900})
            errors = []
            page.on("console", lambda message: errors.append(message.text) if message.type == "error" else None)
            page.on("pageerror", lambda error: errors.append(str(error)))
            await page.add_init_script(
                """
                (() => {
                  const state = __STATE__;
                  const listeners = [];
                  window.chrome = { webview: {
                    addEventListener(type, callback) {
                      if (type === 'message') listeners.push(callback);
                    },
                    postMessage(message) {
                      if (message?.type === 'ready') {
                        queueMicrotask(() => listeners.forEach(callback => callback({data: state})));
                      }
                    }
                  }};
                })();
                """.replace("__STATE__", json.dumps(STATE, ensure_ascii=False))
            )
            await page.goto(page_url, wait_until="networkidle")
            await page.wait_for_selector("#statusText:text-is('校园网直连 · 已登录')")
            metrics = await page.evaluate(
                """() => ({
                  overflow: document.documentElement.scrollWidth > window.innerWidth,
                  saveVisible: !!document.querySelector('#saveButton')?.getClientRects().length,
                  queryVisible: !!document.querySelector('#queryButton')?.getClientRects().length,
                  redetectVisible: !!document.querySelector('#redetectButton')?.getClientRects().length,
                  status: document.querySelector('#statusText')?.textContent
                })"""
            )
            await page.screenshot(path=output / f"scut-ui-{width}.png", full_page=True)
            unavailable = copy.deepcopy(STATE)
            unavailable["session"] = {"state": "error", "message": "当前网络无法访问校园网或 WebVPN"}
            unavailable["connection"] = {
                "mode": "unavailable",
                "label": "网络不可用",
                "detecting": False,
                "detected_at": "2026-07-23T21:25:00+08:00",
                "login_button": "检测后登录",
            }
            await page.evaluate("next => render(next)", unavailable)
            await page.wait_for_selector("#statusText:text-is('当前网络无法访问校园网或 WebVPN')")
            error_metrics = await page.evaluate(
                """() => ({
                  overflow: document.documentElement.scrollWidth > window.innerWidth,
                  loginLabel: document.querySelector('#loginButton')?.textContent,
                  statusClass: document.querySelector('#statusBadge')?.className
                })"""
            )
            if error_metrics["overflow"] or error_metrics["loginLabel"] != "检测后登录" or "error" not in error_metrics["statusClass"]:
                errors.append("Unavailable state did not render correctly: " + json.dumps(error_metrics, ensure_ascii=False))

            detecting = copy.deepcopy(STATE)
            detecting["session"] = {"state": "validating", "message": "正在检测网络环境"}
            detecting["connection"]["detecting"] = True
            await page.evaluate("next => render(next)", detecting)
            await page.wait_for_selector("#statusText:text-is('正在检测网络环境')")
            if not await page.locator("#redetectButton").is_disabled():
                errors.append("Redetect button must be disabled while detection is running")

            result = {"width": width, "errors": errors, "metrics": metrics}
            print(json.dumps(result, ensure_ascii=False))
            if errors or metrics["overflow"] or not metrics["saveVisible"] or not metrics["queryVisible"] or not metrics["redetectVisible"]:
                failures.append(result)
            await page.close()
        await browser.close()
    if failures:
        raise RuntimeError("UI verification failed: " + json.dumps(failures, ensure_ascii=False))


if __name__ == "__main__":
    asyncio.run(main())
