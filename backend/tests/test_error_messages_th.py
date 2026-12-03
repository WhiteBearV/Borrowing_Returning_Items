"""ทุกข้อความ error ภาษาอังกฤษที่ backend ส่งให้หน้าเว็บต้องมีคำแปลไทยใน frontend/src/data/errorMessagesTh.json
(หน้าเว็บแปลที่ axiosInstance จุดเดียว) — เพิ่ม HTTPException/ValueError ข้อความใหม่แล้วลืมเพิ่มคำแปล = เทสนี้ตก
"""
import ast
import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
APP = ROOT / "backend" / "app"
TABLE = ROOT / "frontend" / "src" / "data" / "errorMessagesTh.json"
THAI = re.compile("[฀-๿]")
SAMPLE = "7"  # ค่าแทน placeholder ของ f-string (ตัวเลข — ใช้ได้ทั้งช่อง \\d+ และ .+?)


def _text(node: ast.expr) -> str | None:
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.JoinedStr):
        return "".join(v.value if isinstance(v, ast.Constant) else SAMPLE for v in node.values)
    return None


def _messages() -> set[str]:
    out: set[str] = set()
    for p in APP.rglob("*.py"):
        for n in ast.walk(ast.parse(p.read_text())):
            if not isinstance(n, ast.Call):
                continue
            args = [k.value for k in n.keywords if k.arg == "detail"]
            if getattr(n.func, "id", None) == "ValueError" and n.args:
                args.append(n.args[0])
            for a in args:
                for v in ([a.body, a.orelse] if isinstance(a, ast.IfExp) else [a]):
                    t = _text(v)
                    if t and not THAI.search(t):
                        out.add(t)
    return out


@pytest.mark.skipif(not TABLE.exists(), reason="ไม่มีโฟลเดอร์ frontend (รันใน container backend)")
def test_every_english_error_has_thai_translation() -> None:
    rules = [re.compile(r) for r, _ in json.loads(TABLE.read_text())]
    missing = sorted(m for m in _messages() if not any(r.search(m) for r in rules))
    assert not missing, "ยังไม่มีคำแปลไทยใน errorMessagesTh.json:\n" + "\n".join(missing)
