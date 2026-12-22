#!/usr/bin/env python3
"""本地联调用 mock 模型侧 SSE 服务（无第三方依赖）。

启动：
    MODEL_PORT=38000 MOCK_MODEL_API_KEY=local-model-key python3 scripts/mock_model_server.py

按接口文档逐事件发送 step / done，用于验证应用端 SSE 原样透传与逐事件下发。
"""
import json
import os
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("MODEL_PORT", "38000"))
API_KEY = os.environ.get("MOCK_MODEL_API_KEY", "")
DELAY = float(os.environ.get("MOCK_STEP_DELAY", "0.15"))


def step(index, status, elapsed_ms, payload=None, error=None):
    data = {"index": index, "status": status, "elapsedMs": elapsed_ms}
    if payload is not None:
        data["payload"] = payload
    if error is not None:
        data["error"] = error
    return ("step", data)


def done(status, session, actions=None, changes=None, error=None):
    data = {"status": status, "session": session}
    if actions is not None:
        data["actions"] = actions
    if changes is not None:
        data["changes"] = changes
    if error is not None:
        data["error"] = error
    return ("done", data)


def chat_events(body):
    session = body.get("session", {})
    out_session = {
        "id": session.get("id"),
        "agentId": "internal_corrosion",
        "values": {"temperature": {"value": 65, "source": "llm"}},
        "confidence": 0.95,
        "computed": None,
    }
    # 6 步流程，每步建议发送 running + 终态两条
    return [
        step(0, "running", 0),
        step(0, "done", 12, {
            "category": "内腐蚀速率预测", "confidence": 0.95,
            "evidence": [{"text": "内腐蚀", "weight": 6}, {"text": "CO₂", "weight": 3}],
        }),
        step(1, "done", 8, {
            "agentId": "internal_corrosion", "switched": False,
            "keptContext": False, "ambiguous": False,
            "scores": [{"agentId": "internal_corrosion", "score": 31.5},
                       {"agentId": "external_corrosion", "score": 5.5}],
        }),
        step(2, "done", 16500, {
            "extracted": [{"key": "temperature", "value": 65, "source": "llm"},
                          {"key": "ph", "value": 5.2, "source": "nlu"}],
            "warnings": [],
        }),
        step(3, "warn", 3, {
            "filled": 4, "total": 19,
            "missing": ["total_pressure", "h2s_pp"],
            "outOfRange": [], "badType": [], "ok": False,
            "warnings": ["CO₂分压偏高且pH偏酸，酸性水腐蚀敏感性较高"],
        }),
        step(4, "skip", 0),
        step(5, "skip", 0),
        done("needs_params", out_session, actions=["fill", "focus"]),
    ]


def recalculate_events(body):
    session = body.get("session", {})
    out_session = {
        "id": session.get("id"),
        "agentId": session.get("agentId"),
        "values": session.get("values", {}),
        "confidence": session.get("confidence", 0.93),
        "computed": session.get("computed"),
    }
    # 4 步流程
    return [
        step(0, "done", 2, {"first": False, "changedCount": 1, "total": 19}),
        step(1, "done", 3, {
            "filled": 19, "total": 19, "missing": [], "outOfRange": [],
            "badType": [], "ok": True, "warnings": [],
        }),
        step(2, "running", 0),
        step(2, "done", 30102),
        step(3, "done", 6, {
            "outputs": [{"key": "corrosion_rate", "value": 0.123}],
            "level": "轻微",
            "derived": [{"key": "base_rate", "value": 3.46}],
            "implicit": ["total_pressure", "water_content", "carbon_source"],
            "chart": {"type": "factors", "factors": [{"key": "f_T", "value": 0.875}]},
        }),
        done("complete", out_session, changes=[{"key": "co2_pp", "from": 0.5, "to": 0.8}]),
    ]


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print("[mock-model] " + (fmt % args), flush=True)

    def read_request_body(self):
        if "chunked" in (self.headers.get("Transfer-Encoding") or "").lower():
            chunks = []
            while True:
                line = self.rfile.readline().strip()
                size = int(line.split(b";")[0], 16) if line else 0
                if size == 0:
                    self.rfile.readline()
                    break
                chunks.append(self.rfile.read(size))
                self.rfile.readline()
            return b"".join(chunks)
        length = int(self.headers.get("Content-Length") or "0")
        return self.rfile.read(length) if length else b""

    def do_POST(self):
        raw = self.read_request_body()
        if API_KEY and self.headers.get("X-API-Key") != API_KEY:
            self.send_response(401)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"code": "UNAUTHORIZED", "message": "invalid model api key"}).encode())
            return
        if self.path == "/api/v1/chat/stream":
            events = chat_events(json.loads(raw.decode("utf-8")))
        elif self.path == "/api/v1/recalculate/stream":
            events = recalculate_events(json.loads(raw.decode("utf-8")))
        else:
            self.send_error(404)
            return

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache, no-transform")
        self.send_header("Connection", "close")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()

        for event, data in events:
            frame = f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n".encode("utf-8")
            self.wfile.write(frame)
            self.wfile.flush()
            if DELAY > 0:
                time.sleep(DELAY)


if __name__ == "__main__":
    print(f"[mock-model] listening on http://localhost:{PORT}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
