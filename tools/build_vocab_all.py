#!/usr/bin/env python3
"""Populate HK Traditional Chinese / Cantonese meanings & furigana examples
for all 21,651 N5-N1 vocabulary entries (N5:2000, N4:2001, N3:3550, N2:6050, N1:8050)."""
import glob, json, os, re, zipfile
from opencc import OpenCC

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
SCR = os.path.join(ROOT, "scratch")

cc = OpenCC("s2hk")

# Natural Hong Kong Cantonese phrasing replacements (applied after s2hk)
HK_GLOSS_SUBS = [
    ("那裏", "嗰度"), ("那兒", "嗰度"), ("這裏", "呢度"), ("這兒", "呢度"),
    ("哪裏", "邊度"), ("哪兒", "邊度"), ("甚麼", "乜嘢"), ("什麼", "乜嘢"),
    ("怎麼", "點樣"), ("怎樣", "點樣"), ("為甚麼", "點解"), ("為什麼", "點解"),
    ("聊天", "傾偈"), ("閒聊", "傾閒偈"), ("撒謊", "講大話"), ("説謊", "講大話"),
    ("說謊", "講大話"), ("捉迷藏", "捉伊人"), ("開玩笑", "講笑"), ("生氣", "嬲；生氣"),
    ("發怒", "發嬲"), ("好吃", "好食"), ("難吃", "難食"), ("好喝", "好飲"),
    ("早上", "朝早"), ("昨天", "尋日"), ("明天", "聽日"), ("現在", "而家"),
    ("剛才", "頭先"), ("東西", "嘢；東西"), ("便宜", "平；抵買"), ("漂亮", "靚；漂亮"),
    ("疲憊", "攰；疲憊"), ("勞累", "勞累；攰"), ("睡覺", "瞓覺"), ("洗澡", "沖涼"),
    ("穿衣", "著衫"), ("衣服", "衫；衣服"), ("雨傘", "遮；雨傘"), ("冰箱", "雪櫃"),
    ("空調", "冷氣"), ("計程車", "的士"), ("出租車", "的士"), ("公車", "巴士"),
    ("公共汽車", "巴士"), ("地鐵", "地鐵"), ("單車", "單車"), ("自行車", "單車"),
    ("手機", "手機；手提電話"), ("軟件", "軟件"), ("網絡", "網絡"),
]

HK_SENT_SUBS = [
    ("那裏", "嗰度"), ("那兒", "嗰度"), ("這裏", "呢度"), ("這兒", "呢度"),
    ("哪裏", "邊度"), ("哪兒", "邊度"), ("甚麼", "乜嘢"), ("什麼", "乜嘢"),
    ("怎麼", "點樣"), ("為甚麼", "點解"), ("為什麼", "點解"),
    ("昨天", "尋日"), ("明天", "聽日"), ("現在", "而家"), ("剛才", "頭先"),
    ("沒有", "冇"), ("不是", "唔係"), ("不能", "唔可以"), ("不會", "唔會"),
    ("不要", "唔好"), ("不知道", "唔知"), ("他的", "佢嘅"), ("她的", "佢嘅"),
    ("我的", "我嘅"), ("你的", "你嘅"), ("我們", "我哋"), ("他們", "佢哋"),
    ("這台", "呢部"), ("這臺", "呢部"), ("這個", "呢個"), ("那個", "嗰個"),
]


def to_hk_gloss(s):
    t = cc.convert(s.strip())
    t = re.sub(r"\s*[（(][^）)]*[a-zA-Z][^）)]*[）)]", "", t).strip()
    for a, b in HK_GLOSS_SUBS:
        if t == a:
            t = b
        elif a in t and len(a) >= 2 and b not in t:
            t = t.replace(a, b.split("；")[0])
    return t


def to_hk_sent(s):
    t = cc.convert(s.strip())
    for a, b in HK_SENT_SUBS:
        t = t.replace(a, b)
    return t


def norm_key(s):
    return (s or "").replace("・", "").replace("〜", "").replace("～", "").strip()


# 1. Load staged vocab
by_lv = {lv: json.load(open(os.path.join(SCR, f"staged_vocab_{lv.lower()}.json"), encoding="utf8")) for lv in ["N5", "N4", "N3", "N2", "N1"]}

# Apply already-completed LLM Cantonese TSV files (out_A_*.tsv)
for p in sorted(glob.glob(os.path.join(SCR, "vtsv", "out_A_*.tsv"))):
    ci = os.path.basename(p).split("_")[2].split(".")[0]
    meta = json.load(open(os.path.join(SCR, "vtsv", f"meta_A_{ci}.json"), encoding="utf8"))
    out_map = {}
    for ln in open(p, encoding="utf8"):
        parts = ln.strip().split("\t", 1)
        if len(parts) == 2 and parts[0].isdigit():
            out_map[int(parts[0])] = parts[1].strip()
    if len(out_map) == len(meta):
        for row_i, (lv, idx) in enumerate(meta):
            if out_map.get(row_i):
                by_lv[lv][idx]["meaning"] = out_map[row_i]
        print(f"Applied LLM Cantonese TSV {os.path.basename(p)}: {len(out_map)} items")

# 2. Index inakaegg/zh-ja-dict (40,000 JA->ZH entries)
jazh_word = {}
for ln in open(os.path.join(SCR, "ja_zh_glosses.jsonl"), encoding="utf8"):
    o = json.loads(ln)
    w = o.get("word", "")
    senses = [to_hk_gloss(x["s"]) for x in o.get("zh", []) if x.get("s")]
    senses = list(dict.fromkeys(s for s in senses if s))
    if w and senses:
        jazh_word.setdefault(w, "；".join(senses[:3]))
        jazh_word.setdefault(norm_key(w), "；".join(senses[:3]))

# 3. Parse Jitendex-ZH (468 term_bank_*.json files) for both glosses AND furigana example sentences!
def extract_ast(node, glosses, examples):
    if isinstance(node, list):
        for ch in node:
            extract_ast(ch, glosses, examples)
        return
    if not isinstance(node, dict):
        return
    data = node.get("data") or {}
    ctype = data.get("content")
    if ctype == "glossary":
        collect_li_strings(node.get("content"), glosses)
        return
    if ctype == "example-sentence" and not examples:
        ja_ruby, zh_txt = extract_example_pair(node.get("content"))
        if ja_ruby and zh_txt:
            examples.append([ja_ruby, to_hk_sent(zh_txt)])
        return
    extract_ast(node.get("content"), glosses, examples)


def plain_text(node):
    if isinstance(node, str):
        return node
    if isinstance(node, list):
        return "".join(plain_text(x) for x in node)
    if isinstance(node, dict):
        if node.get("tag") == "rt":
            return ""
        return plain_text(node.get("content"))
    return ""


def ruby_text(node):
    if isinstance(node, str):
        return node
    if isinstance(node, list):
        return "".join(ruby_text(x) for x in node)
    if isinstance(node, dict):
        if node.get("tag") == "ruby":
            c = node.get("content")
            base, rt = [], []
            for item in (c if isinstance(c, list) else [c]):
                if isinstance(item, dict) and item.get("tag") == "rt":
                    rt.append(plain_text(item.get("content")))
                elif isinstance(item, dict) and item.get("tag") == "rp":
                    pass
                else:
                    base.append(plain_text(item))
            b_str, r_str = "".join(base).strip(), "".join(rt).strip()
            if b_str and r_str and b_str != r_str:
                return f"{b_str}[{r_str}]"
            return b_str
        return ruby_text(node.get("content"))
    return ""


def collect_li_strings(node, out):
    if isinstance(node, list):
        for x in node:
            collect_li_strings(x, out)
    elif isinstance(node, dict):
        if node.get("tag") == "li":
            s = plain_text(node.get("content")).strip()
            if s and len(s) <= 36 and not re.fullmatch(r"[a-zA-Z0-9\s.,;:'\"()\-/]+", s):
                out.append(s)
        else:
            collect_li_strings(node.get("content"), out)


def extract_example_pair(node):
    ja, zh = "", ""
    if isinstance(node, list):
        for x in node:
            if isinstance(x, dict):
                dt = (x.get("data") or {}).get("content")
                if dt == "example-sentence-a":
                    ja = ruby_text(x.get("content")).strip()
                elif dt == "example-sentence-b":
                    zh = plain_text(x.get("content")).strip()
    return ja, zh


jtd_jk = {}
jtd_j = {}
jtd_k = {}
jtd_ex_jk = {}
jtd_ex_j = {}

print("Indexing jitendex-zh.zip...")
with zipfile.ZipFile(os.path.join(SCR, "jitendex-zh.zip")) as z:
    for fn in z.namelist():
        if not fn.startswith("term_bank_"):
            continue
        arr = json.loads(z.open(fn).read().decode("utf8"))
        for e in arr:
            term, reading = e[0], e[1] or e[0]
            glosses, examples = [], []
            extract_ast(e[5], glosses, examples)
            if glosses:
                hk_list = []
                for g in glosses[:4]:
                    hg = to_hk_gloss(g)
                    if hg and hg not in hk_list:
                        hk_list.append(hg)
                if hk_list:
                    joined = "；".join(hk_list[:3])
                    jtd_jk.setdefault((term, reading), joined)
                    jtd_jk.setdefault((norm_key(term), norm_key(reading)), joined)
                    jtd_j.setdefault(term, joined)
                    jtd_j.setdefault(norm_key(term), joined)
                    if term == reading:
                        jtd_k.setdefault(reading, joined)
            if examples:
                jtd_ex_jk.setdefault((term, reading), examples[0])
                jtd_ex_j.setdefault(term, examples[0])

print(f"Indexed Jitendex-ZH: {len(jtd_jk)} (term,reading) pairs, {len(jtd_ex_jk)} example pairs")

# 4. Fill meanings & enrich examples across all 5 levels
missing = []
for lv in ["N5", "N4", "N3", "N2", "N1"]:
    ex_added = 0
    for idx, v in enumerate(by_lv[lv]):
        jp, kana = v["jp"], v["kana"]
        njp, nkana = norm_key(jp), norm_key(kana)
        if not v.get("meaning"):
            m = (
                jtd_jk.get((jp, kana))
                or jtd_jk.get((njp, nkana))
                or jazh_word.get(jp)
                or jazh_word.get(njp)
                or jtd_j.get(jp)
                or jtd_j.get(njp)
                or jazh_word.get(kana)
                or jtd_k.get(kana)
                or jtd_j.get(kana)
            )
            if m:
                v["meaning"] = m
            else:
                missing.append((lv, idx, jp, kana, v.get("en", "")))

        # Enrich missing example sentence or missing Chinese translation in OpenJLPT example
        ex_pair = jtd_ex_jk.get((jp, kana)) or jtd_ex_j.get(jp)
        if not v.get("ex") and ex_pair:
            v["ex"] = [ex_pair]
            ex_added += 1
        elif v.get("ex") and not v["ex"][0][1] and ex_pair:
            v["ex"] = [ex_pair]
            ex_added += 1

    json.dump(by_lv[lv], open(os.path.join(SCR, f"filled_vocab_{lv.lower()}.json"), "w", encoding="utf8"), ensure_ascii=False)
    empty_m = sum(1 for x in by_lv[lv] if not x.get("meaning"))
    has_ex = sum(1 for x in by_lv[lv] if x.get("ex") and x["ex"][0][1])
    print(f"{lv}: total={len(by_lv[lv])}, empty_meaning={empty_m}, bilingual_ex={has_ex} (+{ex_added})")

print("Total still missing meaning:", len(missing))
json.dump(missing, open(os.path.join(SCR, "still_missing_vocab.json"), "w", encoding="utf8"), ensure_ascii=False, indent=2)
for item in missing[:30]:
    print("  MISSING:", item)
