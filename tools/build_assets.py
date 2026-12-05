#!/usr/bin/env python3
"""Copy optional offline assets (topic books, speech engine) from V004 into the PWA with relative paths.
Run from project root:  python tools/build_assets.py
"""
import json, os, re, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "NihongoSelfLearn-V004-all-materials", "web")


def fresh(dst):
    if os.path.isdir(dst):
        shutil.rmtree(dst)


def rd(p):
    with open(p, encoding="utf8") as f:
        return f.read()


def wr(p, s):
    with open(p, "w", encoding="utf8", newline="") as f:
        f.write(s)


# ---- speech engine ----
sp = os.path.join(ROOT, "speech")
fresh(sp)
shutil.copytree(os.path.join(WEB, "speech"), sp)

# ---- topic books ----
tp = os.path.join(ROOT, "topics")
fresh(tp)
shutil.copytree(os.path.join(WEB, "offline-topics"), tp)

lic = {f for f in os.listdir(os.path.join(WEB, "licenses"))}
for fn in os.listdir(tp):
    p = os.path.join(tp, fn)
    s = rd(p)
    if fn == "reader.js":
        s = s.replace("const base='/offline-topics/';", "const base='./';")
        s = s.replace("import('/speech/offline-player.js')", "import('../speech/offline-player.js')")
    elif fn == "reader.html":
        s = s.replace('href="/offline-topics/reader.css"', 'href="reader.css"')
        s = s.replace('src="/offline-topics/reader.js"', 'src="reader.js"')
        s = s.replace('href="/offline-topics/reader.html"', 'href="reader.html"')
        s = re.sub(r'href="/licenses/([^"]+)"', r'href="../data/license-\1"', s)
        s = s.replace('href="/speech/openjtalk/NOTICES.txt"', 'href="../speech/openjtalk/NOTICES.txt"')
        # add link back to the main app
        s = s.replace('<header>', '<header><a href="../index.html">← 返回主程式</a> · ', 1)
    elif fn == "catalog.json":
        s = s.replace('"/offline-topics/', '"')
    elif fn.endswith(".json"):
        s = s.replace('"/speech/', '"../speech/')
    else:
        continue
    wr(p, s)

catalog = json.loads(rd(os.path.join(tp, "catalog.json")))
wr(os.path.join(tp, "installed.json"), json.dumps({"topics": [t["id"] for t in catalog]}))

# leftover absolute paths report
for folder in (sp, tp):
    files = []
    for dp, _, fs in os.walk(folder):
        for f in fs:
            rel = os.path.relpath(os.path.join(dp, f), folder).replace(os.sep, "/")
            if rel != "files.json":
                files.append(rel)
    wr(os.path.join(folder, "files.json"), json.dumps(sorted(files)))
    print(os.path.basename(folder), "files.json:", len(files))

left = 0
for fn in os.listdir(tp):
    if fn.endswith((".json", ".js", ".html", ".css")) and re.search(r'["\'(]/(speech|offline-topics|licenses)/', rd(os.path.join(tp, fn))):
        left += 1
        print("absolute path remains in", fn)
print("topics:", len(catalog), "files:", len(os.listdir(tp)), "leftover:", left)
print("licenses available:", sorted(lic))
