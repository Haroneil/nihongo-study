#!/usr/bin/env python3
"""Assemble full JLPT N5-N1 kanji.json (2,214 kanji) + compact kanjivg.json stroke paths."""
import json, os, re, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
SCR = os.path.join(ROOT, "scratch")


def hira_to_kata(s):
    return "".join(chr(ord(c) + 0x60) if "\u3041" <= c <= "\u3096" else c for c in s)


# 1. Existing 293 curated kanji
existing = json.load(open(os.path.join(DATA, "kanji.json"), encoding="utf8"))
by_char = {k["c"]: k for k in existing}

# 2. Radicals from Unihan
radicals = json.load(open(os.path.join(SCR, "kanji_radicals.json"), encoding="utf8"))

# 3. Merge 15 Cantonese meaning chunks (1,921 kanji)
for i in range(15):
    inp = json.load(open(os.path.join(SCR, "kanji_chunks", f"in_{i:02d}.json"), encoding="utf8"))
    out = json.load(open(os.path.join(SCR, "kanji_chunks", f"out_{i:02d}.json"), encoding="utf8"))
    for it in inp:
        c = it["c"]
        if c in by_char:
            continue
        m = out.get(c, "").strip()
        assert m, f"Missing Cantonese meaning for {c} in chunk {i}"
        by_char[c] = {
            "c": c,
            "m": m,
            "on": [hira_to_kata(r) for r in (it.get("on") or [])],
            "kun": it.get("kun") or [],
            "st": it.get("st") or 0,
            "rad": radicals.get(c, ""),
            "lvl": it["lvl"],
        }

# 4. Mine example words (with Cantonese/Chinese meaning) from builtin + vocab_n5..n1.json
vocab_pool = []
for lv in ["N5", "N4", "N3", "N2", "N1"]:
    arr = json.load(open(os.path.join(DATA, f"vocab_{lv.lower()}.json"), encoding="utf8"))
    for v in arr:
        jp = v.get("jp", "")
        kana = v.get("kana", "")
        mean = (v.get("meaning") or "").strip()
        if jp and kana and mean:
            vocab_pool.append((jp, kana, mean.split("；")[0][:18], lv))

# Index vocab by kanji char
ex_by_char = {c: [] for c in by_char}
seen_word = {c: set() for c in by_char}
for jp, kana, mean, lv in vocab_pool:
    for ch in set(jp):
        if ch in ex_by_char and len(ex_by_char[ch]) < 4 and jp not in seen_word[ch]:
            seen_word[ch].add(jp)
            ex_by_char[ch].append([jp, kana, mean])

for c, rec in by_char.items():
    if ex_by_char.get(c):
        rec["ex"] = ex_by_char[c]

# Order by JLPT level N5 -> N1, preserving original order within each level
lv_order = {"N5": 0, "N4": 1, "N3": 2, "N2": 3, "N1": 4}
all_kanji = sorted(by_char.values(), key=lambda x: lv_order.get(x["lvl"], 9))

kanji_out = os.path.join(DATA, "kanji.json")
with open(kanji_out, "w", encoding="utf8") as f:
    json.dump(all_kanji, f, ensure_ascii=False, separators=(",", ":"))

from collections import Counter
print("Wrote kanji.json:", len(all_kanji), dict(Counter(x["lvl"] for x in all_kanji)), f"{os.path.getsize(kanji_out)//1024} KB")

# 5. Compact KanjiVG stroke paths (round decimals to 1 place to save ~40% size)
def compact_path(d):
    return re.sub(r"\d+\.\d{2,}", lambda m: f"{float(m.group(0)):.1f}".rstrip("0").rstrip("."), d)

kvg_path = os.path.join(DATA, "kanjivg.json")
kvg = json.load(open(kvg_path, encoding="utf8"))
glyphs = {}
for ch, g in kvg.get("glyphs", {}).items():
    glyphs[ch] = {"paths": [compact_path(p) for p in g["paths"]]}

zip_path = os.path.join(SCR, "kanjivg-main.zip")
if os.path.exists(zip_path):
    with zipfile.ZipFile(zip_path) as z:
        names = set(z.namelist())
        for rec in all_kanji:
            ch = rec["c"]
            fn = f"kanji/{ord(ch):05x}.svg"
            if fn in names:
                svg = z.open(fn).read().decode("utf8")
                paths = re.findall(r'<path[^>]*\bd="([^"]+)"', svg)
                if paths:
                    glyphs[ch] = {"paths": [compact_path(p) for p in paths]}

kvg["glyphs"] = glyphs
with open(kvg_path, "w", encoding="utf8") as f:
    json.dump(kvg, f, ensure_ascii=False, separators=(",", ":"))
print("Wrote kanjivg.json:", len(glyphs), "glyphs,", f"{os.path.getsize(kvg_path)//1024} KB")
