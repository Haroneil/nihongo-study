#!/usr/bin/env python3
"""Convert NihongoSelfLearn-V004 content into compact PWA data files under ./data/.
Run from project root:  python tools/build_data.py
"""
import json, os, re, sys, hashlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "NihongoSelfLearn-V004-all-materials")
C = os.path.join(SRC, "content")
OUT = os.path.join(ROOT, "data")
os.makedirs(OUT, exist_ok=True)
LV = ["N5", "N4", "N3", "N2", "N1"]


def load(p):
    with open(p, encoding="utf8") as f:
        return json.load(f)


def dump(name, obj):
    p = os.path.join(OUT, name)
    with open(p, "w", encoding="utf8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    return os.path.getsize(p)


KANA = re.compile(r"[ぁ-ゖァ-ヺー]")


def seg_ruby(s):
    """text + reading -> 漢字[かな], moving shared okurigana outside the brackets."""
    t, r = s["text"], s.get("reading")
    if not r or t == r:
        return t
    pre = suf = ""
    while len(t) > 1 and len(r) > 1 and t[-1] == r[-1] and KANA.match(t[-1]):
        suf, t, r = t[-1] + suf, t[:-1], r[:-1]
    while len(t) > 1 and len(r) > 1 and t[0] == r[0] and KANA.match(t[0]):
        pre, t, r = pre + t[0], t[1:], r[1:]
    return pre + t + "[%s]" % r + suf


def ruby(segs):
    return "".join(seg_ruby(s) for s in segs)


def norm(s):
    return re.sub(r"[〜~～\s・（）()]", "", s or "")


# ---- builtin entries from index.html (dedupe against them) ----
html = open(os.path.join(ROOT, "index.html"), encoding="utf8").read()
b_vocab = set(re.findall(r'jp: "(.*?)", kana: "(.*?)"', html))
b_vocab_jp = {a for a, _ in b_vocab}
b_gram = {norm(p) for p in re.findall(r'pattern: "(.*?)"', html)}

# ---- sentences ----
sent = {}
for lv in LV:
    for s in load(f"{C}/sentences_{lv.lower()}.json"):
        sent[s["id"]] = s
for s in load(f"{C}/authored-sentences.json"):
    sent.setdefault(s["id"], s)

# ---- categories ----
cats = load(f"{C}/vocabulary-categories.json")
catlabel = {c["id"]: c["label"] for c in cats}
manifest = {"version": 1, "levels": {}}

total = 0
# ---- vocabulary ----
for lv in LV:
    out, skipped = [], 0
    seen = set()
    for v in load(f"{C}/vocabulary_{lv.lower()}.json"):
        key = (v["japanese"], v["kana"])
        if key in b_vocab or key in seen:
            skipped += 1
            continue
        seen.add(key)
        zh = []
        for s in v.get("senses", []):
            z = (s.get("zh") or "").strip()
            if z and z not in zh:
                zh.append(z)
        en = []
        for s in v.get("senses", []):
            e = (s.get("en") or "").strip()
            if e and e not in en:
                en.append(e)
        rec = {
            "id": f"{lv}:{v['id']}",
            "jp": v["japanese"],
            "kana": v["kana"],
            "romaji": v.get("romaji", ""),
            "meaning": "；".join(zh[:4]),
            "cat": (v.get("categoryIds") or ["general"])[0],
            "pos": v.get("pos", ""),
        }
        if en:
            rec["en"] = "; ".join(en[:3])
        usage = next((s.get("usage") for s in v.get("senses", []) if s.get("usage")), "")
        if usage:
            rec["note"] = usage
        cats_all = v.get("categoryIds") or []
        if len(cats_all) > 1:
            rec["cats"] = cats_all
        sids = v.get("sentenceIds") or []
        exs = []
        for sid in sids[:2]:
            s = sent.get(sid)
            if s:
                exs.append([ruby(s["segments"]), s.get("translation", "")])
        if exs:
            rec["ex"] = exs
        if v.get("synonyms"):
            rec["syn"] = v["synonyms"][:5]
        if v.get("antonyms"):
            rec["ant"] = v["antonyms"][:5]
        out.append(rec)
    n = dump(f"vocab_{lv.lower()}.json", out)
    manifest["levels"].setdefault(lv, {})["vocab"] = len(out)
    total += n
    print(f"vocab {lv}: {len(out)} (skipped dup {skipped}) {n//1024} KB")

# ---- grammar ----
for lv in LV:
    out, skipped = [], 0
    for g in load(f"{C}/grammar_{lv.lower()}.json"):
        if norm(g["title"]) in b_gram:
            skipped += 1
            continue
        exs = []
        for e in g.get("examples", [])[:4]:
            if e.get("segments"):
                exs.append([ruby(e["segments"]), e.get("translation", "")])
        for sid in g.get("exampleSentenceIds", [])[:3]:
            s = sent.get(sid)
            if s:
                r = [ruby(s["segments"]), s.get("translation", "")]
                if r not in exs:
                    exs.append(r)
        rec = {
            "id": f"{lv}:{g['id']}",
            "level": lv,
            "pattern": g["title"],
            "form": g.get("structure", ""),
            "meaning": g.get("meaning", ""),
            "exp": g.get("explanation", ""),
            "ex": exs[:5],
        }
        if g.get("commonMistakes"):
            rec["mist"] = g["commonMistakes"][:3]
        if g.get("aliases"):
            rec["alias"] = g["aliases"][:6]
        out.append(rec)
    n = dump(f"grammar_{lv.lower()}.json", out)
    manifest["levels"][lv]["grammar"] = len(out)
    total += n
    print(f"grammar {lv}: {len(out)} (skipped dup {skipped}) {n//1024} KB")

# ---- grammar deep dives ----
deep = load(f"{C}/encyclopedia-grammar.json")
dout = []
for d in deep:
    secs = []
    for s in d.get("sections", []):
        secs.append({
            "t": s.get("title", ""), "b": s.get("body", ""),
            "h": s.get("headers", []), "tb": s.get("table", []),
            "ex": [[e.get("japanese", ""), e.get("translation", ""), e.get("note", "")] for e in s.get("examples", [])],
        })
    dout.append({"id": d["id"], "level": d.get("level", ""), "title": d["title"], "intro": d.get("intro", ""),
                 "goals": d.get("goals", []), "secs": secs})
n = dump("grammar_deep.json", dout)
total += n
manifest["grammarDeep"] = len(dout)
print(f"grammar deep: {len(dout)} {n//1024} KB")

# ---- verbs ----
vmean = {}
for lv in LV:
    for v in load(f"{C}/vocabulary_{lv.lower()}.json"):
        z = [s.get("zh", "").strip() for s in v.get("senses", []) if s.get("zh")]
        vmean[v["id"]] = "；".join(dict.fromkeys(z))[:60]
verbs = []
for v in load(f"{C}/verb-forms.json"):
    verbs.append({
        "id": v["id"], "level": v["level"], "dict": v["dictionary"], "reading": v["reading"],
        "group": v.get("verbGroup", ""), "trans": v.get("transitivity", ""),
        "forms": v["conjugations"], "rd": v.get("conjugationReadings", {}),
        "m": vmean.get(v.get("vocabularyId"), ""),
    })
n = dump("verbs.json", verbs)
total += n
manifest["verbs"] = len(verbs)
print(f"verbs: {len(verbs)} {n//1024} KB")

# ---- kanji + strokes ----
kanji = []
seenk = set()
for lv in LV:
    for k in load(f"{C}/kanji_{lv.lower()}.json"):
        if k["character"] in seenk:
            continue
        seenk.add(k["character"])
        kanji.append({"c": k["character"], "m": k.get("meaning", ""), "on": k.get("onyomi", []),
                      "kun": k.get("kunyomi", []), "st": k.get("strokes"), "rad": k.get("radical", ""), "lvl": lv})
n = dump("kanji.json", kanji)
total += n
manifest["kanji"] = len(kanji)
print(f"kanji: {len(kanji)} {n//1024} KB")
import shutil
shutil.copy(os.path.join(SRC, "web", "strokes", "kanjivg.json"), os.path.join(OUT, "kanjivg.json"))
shutil.copy(os.path.join(SRC, "web", "strokes", "LICENSE.txt"), os.path.join(OUT, "kanjivg-LICENSE.txt"))

# ---- exercises (choice-based only) ----
ok_types = {"grammar-comprehension", "vocabulary-meaning", "kanji-reading", "translation",
            "verb-conjugation", "fill-in-the-blank", "particle-choice", "error-correction"}
byl = {lv: [] for lv in LV}
for e in load(f"{C}/exercises.json"):
    ch = e.get("choices") or []
    if e["type"] not in ok_types or e.get("grading") != "choice" or len(ch) < 2 or e.get("correctAnswer") not in ch:
        continue
    byl[e["level"]].append({"id": e["id"], "t": e["type"], "q": e["prompt"], "c": ch, "a": e["correctAnswer"],
                            "x": e.get("explanation", "")})
for lv in LV:
    n = dump(f"exercises_{lv.lower()}.json", byl[lv])
    manifest["levels"][lv]["exercises"] = len(byl[lv])
    print(f"exercises {lv}: {len(byl[lv])} {n//1024} KB")

# ---- categories ----
used = set()
for lv in LV:
    for v in load(os.path.join(OUT, f"vocab_{lv.lower()}.json")):
        used.add(v["cat"])
dump("categories.json", [c for c in cats if c["id"] in used])

# ---- licenses ----
lic = os.path.join(SRC, "web", "licenses")
for f in os.listdir(lic):
    shutil.copy(os.path.join(lic, f), os.path.join(OUT, "license-" + f))

dump("manifest.json", manifest)
print("manifest:", json.dumps(manifest, ensure_ascii=False))
