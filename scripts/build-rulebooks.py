import json, re, subprocess, sys
from pathlib import Path

U = Path(sys.argv[1] if len(sys.argv) > 1 else "rulebooks")
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else "src/lib/rules/data")
OUT.mkdir(parents=True, exist_ok=True)

DOCS = [
    {"id": "cesqroo-general", "source": "CESQROO", "title": "Reglamento General CESQROO 2027", "file": "cesqroo-general.pdf", "mode": "pages"},
    {"id": "cesqroo-deportivo", "source": "CESQROO", "title": "Reglamento Deportivo CESQROO 2027", "file": "cesqroo-deportivo.pdf", "mode": "pages"},
    {"id": "cesqroo-conducta", "source": "CESQROO", "title": "Código de Conducta CESQROO 2027", "file": "cesqroo-conducta.pdf", "mode": "pages"},
    {"id": "cesqroo-sedes", "source": "CESQROO", "title": "Requisitos para Sedes CESQROO 2027", "file": "cesqroo-sedes.pdf", "mode": "pages"},
    {"id": "fem", "source": "FEM", "title": "Reglamento de Salto FEM 2026", "file": "fem.pdf", "mode": "pages"},
    {"id": "fei-jrs", "source": "FEI", "title": "FEI Jumping Rules 2027", "file": "fei-jrs.txt", "mode": "articles", "start": r"^PREAMBLE\s*$"},
    {"id": "fei-grs", "source": "FEI", "title": "FEI General Regulations 2027", "file": "fei-grs.pdf", "mode": "articles", "start": r"^Article 100\b"},
    {"id": "fei-vrs", "source": "FEI", "title": "FEI Veterinary Regulations 2027", "file": "fei-vrs.txt", "mode": "articles", "start": r"^FOREWORD\s*$"},
    {"id": "fei-tack", "source": "FEI", "title": "FEI Jumping Tack and Equipment", "file": "fei-tack.pdf", "mode": "pages"},
    {"id": "fei-tack-faq", "source": "FEI", "title": "FEI Jumping Tack FAQs", "file": "fei-tack-faq.pdf", "mode": "pages"},
    {"id": "fei-children", "source": "FEI", "title": "FEI Jumping Children's Classics Rules 2027", "file": "fei-children.pdf", "mode": "pages"},
]

def clean(s):
    s = s.replace("­", "").replace("\t", " ")
    s = re.sub(r"[  ]{3,}", "  ", s)
    lines = [l.rstrip() for l in s.split("\n")]
    out, blank = [], 0
    for l in lines:
        if not l.strip():
            blank += 1
            if blank > 1:
                continue
        else:
            blank = 0
        out.append(l)
    return "\n".join(out).strip()

def read(doc, layout):
    p = U / doc["file"]
    if p.suffix == ".pdf":
        args = ["pdftotext"] + (["-layout"] if layout else []) + [str(p), "-"]
        return subprocess.run(args, capture_output=True, text=True, check=True).stdout
    return p.read_text(encoding="utf-8", errors="replace")

def page_chunks(doc):
    pages = read(doc, True).split("\f")
    chunks = []
    for i, pg in enumerate(pages, 1):
        lines = pg.split("\n")
        lines = [l for l in lines if not re.fullmatch(r"\s*(Página\s*)?\d{1,3}\s*", l)]
        text = clean("\n".join(lines))
        if len(text) < 30:
            continue
        nonblank = [l for l in text.split("\n") if l.strip()]
        if sum(1 for l in nonblank if re.search(r"\.{6,}", l)) > 0.3 * len(nonblank):
            continue  # table of contents page
        chunks.append({"id": f"{doc['id']}-p{i}", "doc": doc["id"], "label": f"p. {i}", "page": i, "text": text})
    return chunks

HEAD = re.compile(r"^(?:ARTICLE|Article)\s+(\d{3,4})\b\s*[-–—]?\s*(.*)$|^(?:ANNEX|Annex|APPENDIX|Appendix)\s+([IVXLC]+|\d+|[A-Z])\b\s*[-–—:]?\s*(.*)$")
TOC = re.compile(r"(\.{4,}|…{2,}|\s\d{1,3}\s*$)")
RUNNING = re.compile(r"^(FEI JUMPING RULES, .*|FEI General Regulations.*effective.*|FEI Veterinary Regulations.*effective.*|\d{1,3})\s*$")

def article_chunks(doc, max_len=3200):
    raw = read(doc, False).replace("\f", "\n")
    lines = raw.split("\n")
    start = 0
    hits = [i for i, l in enumerate(lines) if re.match(doc["start"], l.strip())]
    if len(hits) >= 2:
        start = hits[1]
    elif hits:
        start = hits[0]
    lines = [l for l in lines[start:] if not RUNNING.match(l.strip())]
    sections, cur = [], {"label": "Preamble", "lines": []}
    i = 0
    while i < len(lines):
        l = lines[i].strip()
        m = HEAD.match(l)
        rest = (m.group(2) if m and m.group(1) else m.group(4) if m else "") or ""
        if m and not TOC.search(l) and len(l) < 100 and (not rest or rest[0].isupper() or rest[0] == "("):
            if m.group(1):
                title = m.group(2).strip()
                if not title and i + 1 < len(lines):
                    nxt = lines[i + 1].strip()
                    if nxt and not re.match(r"^\d", nxt) and len(nxt) < 80:
                        title = nxt
                if title.isupper() and i + 1 < len(lines):
                    nxt = lines[i + 1].strip()
                    if nxt and nxt.isupper() and not re.match(r"^\d", nxt) and not HEAD.match(nxt) and len(nxt) < 60:
                        title = f"{title} {nxt}"
                label = f"Art. {m.group(1)}" + (f" – {title.title() if title.isupper() else title}" if title else "")
            else:
                t = m.group(4).strip()
                label = f"Annex {m.group(3)}" + (f" – {t.title() if t.isupper() else t}" if t else "")
            if label.split(" – ")[0] == cur["label"].split(" – ")[0]:
                i += 1
                continue
            sections.append(cur)
            cur = {"label": label, "lines": [lines[i]]}
        else:
            cur["lines"].append(lines[i])
        i += 1
    sections.append(cur)
    chunks, n = [], 0
    for sec in sections:
        text = clean("\n".join(sec["lines"]))
        if len(text) < 40:
            continue
        parts, buf = [], []
        for para in re.split(r"\n(?=\d{3,4}\.\d)", text):
            if buf and sum(len(b) for b in buf) + len(para) > max_len:
                parts.append("\n".join(buf))
                buf = []
            while len(para) > max_len * 1.5:
                cut = para.rfind("\n", 0, max_len)
                cut = cut if cut > max_len // 2 else max_len
                parts.append(para[:cut])
                para = para[cut:].lstrip()
            buf.append(para)
        if buf:
            parts.append("\n".join(buf))
        for k, p in enumerate(parts):
            n += 1
            label = sec["label"] + (f" (parte {k + 1}/{len(parts)})" if len(parts) > 1 else "")
            chunks.append({"id": f"{doc['id']}-{n}", "doc": doc["id"], "label": label, "text": p.strip()})
    return chunks

core, fei = [], []
meta = []
for d in DOCS:
    ch = page_chunks(d) if d["mode"] == "pages" else article_chunks(d)
    (core if d["source"] != "FEI" else fei).extend(ch)
    meta.append({k: d[k] for k in ("id", "source", "title")})
    print(d["id"], len(ch), "chunks", sum(len(c["text"]) for c in ch), "chars", file=sys.stderr)

json.dump({"docs": meta, "chunks": core}, open(OUT / "core.json", "w"), ensure_ascii=False)
json.dump({"docs": meta, "chunks": fei}, open(OUT / "fei.json", "w"), ensure_ascii=False)
