#!/usr/bin/env python3
"""Apply completed TSV chunks for a batch (A, B, or C) into staged_vocab_*.json and data/vocab_*.json."""
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
SCR = os.path.join(ROOT, "scratch")
VTSV = os.path.join(SCR, "vtsv")

BATCH_LVS = {"A": ["N5", "N4", "N3"], "B": ["N2"], "C": ["N1"]}
bname = sys.argv[1]
lvs = BATCH_LVS[bname]

by_lv = {lv: json.load(open(os.path.join(SCR, f"staged_vocab_{lv.lower()}.json"), encoding="utf8")) for lv in lvs}

ci = 0
applied = 0
while os.path.exists(os.path.join(VTSV, f"meta_{bname}_{ci:02d}.json")):
    meta = json.load(open(os.path.join(VTSV, f"meta_{bname}_{ci:02d}.json"), encoding="utf8"))
    out_p = os.path.join(VTSV, f"out_{bname}_{ci:02d}.tsv")
    out_map = {}
    with open(out_p, encoding="utf8") as f:
        for ln in f:
            ln = ln.strip()
            if not ln:
                continue
            parts = ln.split("\t", 1)
            if len(parts) == 2 and parts[0].isdigit():
                out_map[int(parts[0])] = parts[1].strip()
    assert len(out_map) == len(meta), f"Chunk {bname}-{ci:02d}: got {len(out_map)}/{len(meta)}"
    for row_i, (lv, idx) in enumerate(meta):
        m = out_map[row_i]
        assert m, f"Empty meaning at {bname}-{ci:02d} row {row_i}"
        by_lv[lv][idx]["meaning"] = m
        applied += 1
    ci += 1

for lv in lvs:
    arr = by_lv[lv]
    empty = sum(1 for x in arr if not x.get("meaning"))
    assert empty == 0, f"{lv} still has {empty} empty meanings!"
    out_file = os.path.join(DATA, f"vocab_{lv.lower()}.json")
    with open(out_file, "w", encoding="utf8") as f:
        json.dump(arr, f, ensure_ascii=False, separators=(",", ":"))
    print(f"Wrote {out_file}: {len(arr)} words ({os.path.getsize(out_file)//1024} KB), empty={empty}")
print(f"Batch {bname} applied {applied} Cantonese meanings.")
