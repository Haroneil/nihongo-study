#!/usr/bin/env python3
"""Synchronize data/manifest.json counts with actual data/*.json files."""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
LV = ["N5", "N4", "N3", "N2", "N1"]


def cnt(fn):
    p = os.path.join(DATA, fn)
    if not os.path.exists(p):
        return 0
    with open(p, encoding="utf8") as f:
        return len(json.load(f))


manifest = {"version": 2, "levels": {}}
for lv in LV:
    l = lv.lower()
    manifest["levels"][lv] = {
        "vocab": cnt(f"vocab_{l}.json"),
        "grammar": cnt(f"grammar_{l}.json"),
        "exercises": cnt(f"exercises_{l}.json"),
    }
manifest["grammarDeep"] = cnt("grammar_deep.json")
manifest["verbs"] = cnt("verbs.json")
manifest["kanji"] = cnt("kanji.json")
if os.path.exists(os.path.join(DATA, "readings.json")):
    manifest["readings"] = cnt("readings.json")

out_path = os.path.join(DATA, "manifest.json")
with open(out_path, "w", encoding="utf8") as f:
    json.dump(manifest, f, ensure_ascii=False, separators=(",", ":"))
print("Updated manifest.json:", json.dumps(manifest, ensure_ascii=False))
