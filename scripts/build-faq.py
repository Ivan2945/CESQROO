"""Convierte src/lib/rules/faq.md en src/lib/rules/data/faq.json para el Asistente de Reglamentos."""
import json, re, sys
from pathlib import Path

SRC = Path(sys.argv[1] if len(sys.argv) > 1 else "src/lib/rules/faq.md")
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else "src/lib/rules/data/faq.json")

def field(block, name):
    m = re.search(rf"\*\*{name}:\*\*\s*(.+?)(?=\n\*\*|\Z)", block, re.S)
    return re.sub(r"\s+", " ", m.group(1)).strip() if m else ""

entries = []
for m in re.finditer(r"^## (P\d+)\.\s*(.+?)\n(.*?)(?=^## |\Z)", SRC.read_text(encoding="utf-8"), re.S | re.M):
    pid, q, body = m.group(1), m.group(2).strip(), m.group(3)
    e = {"id": pid, "q": q, "a": field(body, "Respuesta"), "source": field(body, "Fuente"),
         "keywords": [k.strip() for k in field(body, "Palabras clave").split(",") if k.strip()]}
    if not e["a"] or not e["source"]:
        sys.exit(f"{pid}: falta Respuesta o Fuente")
    entries.append(e)
OUT.parent.mkdir(parents=True, exist_ok=True)
json.dump(entries, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(len(entries), "preguntas ->", OUT)
