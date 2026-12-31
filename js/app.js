/* にほんご ゼロから v3.0.0 - Main Application Logic */
(function () {
  "use strict";

  const APP_VER = "v3.15.0";
  // Date-based content version shown in the progress tab (reconciled at push time).
  // APP_VER stays the cache key and is left untouched.
  const APP_VERSION = "2026.12.29";
  const LEVELS = ["N5", "N4", "N3", "N2", "N1"];
  const VOCAB_PAGE = 60;
  const GRAMMAR_PAGE = 50;

  // Extend normalizeState so masteredKanji, favorites, readingDone, etc. persist cleanly across reloads & imports
  const _origNormalize = window.normalizeState;
  function dedupStrArr(arr) {
    if (!Array.isArray(arr)) return [];
    const seen = new Set();
    const out = [];
    for (const x of arr) {
      if (typeof x === "string" && x && !seen.has(x)) {
        seen.add(x);
        out.push(x);
      }
    }
    return out;
  }
  window.normalizeState = function (parsed) {
    const base = _origNormalize(parsed);
    const p = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    base.masteredHira = dedupStrArr(base.masteredHira);
    base.masteredKata = dedupStrArr(base.masteredKata);
    base.masteredVocab = dedupStrArr(base.masteredVocab);
    base.masteredGrammar = dedupStrArr(base.masteredGrammar);
    base.masteredKanji = dedupStrArr(p.masteredKanji);
    base.favorites = dedupStrArr(p.favorites);
    const rawRate = Number(p.speechRate);
    base.speechRate = Number.isFinite(rawRate) && rawRate > 0 ? Math.min(1.5, Math.max(0.5, rawRate)) : 0.9;
    // Per-lesson read marks for the in-app topic reader: { topicId: [lessonId, ...] }
    base.readLessons = {};
    if (p.readLessons && typeof p.readLessons === "object" && !Array.isArray(p.readLessons)) {
      for (const [k, v] of Object.entries(p.readLessons)) {
        if (Array.isArray(v)) base.readLessons[k] = dedupStrArr(v);
      }
    }
    // Reading comprehension progress: { passageId: { score, total, date } }
    base.readingDone = {};
    if (p.readingDone && typeof p.readingDone === "object" && !Array.isArray(p.readingDone)) {
      for (const [k, v] of Object.entries(p.readingDone)) {
        if (!v || typeof v !== "object" || Array.isArray(v)) continue;
        const score = Math.max(0, Math.floor(Number(v.score) || 0));
        const total = Math.max(0, Math.floor(Number(v.total) || 0));
        if (total > 0) {
          base.readingDone[String(k).slice(0, 80)] = {
            score: Math.min(score, total),
            total,
            date: typeof v.date === "string" ? v.date.slice(0, 32) : ""
          };
        }
      }
    }
    // Answer accuracy stats for the weakness map: { byType: { label: {ok, ng} } }
    base.answerStats = { byType: {} };
    if (p.answerStats && typeof p.answerStats === "object" && p.answerStats.byType && typeof p.answerStats.byType === "object") {
      for (const [k, v] of Object.entries(p.answerStats.byType)) {
        if (!v || typeof v !== "object") continue;
        const ok = Math.max(0, Math.floor(Number(v.ok) || 0));
        const ng = Math.max(0, Math.floor(Number(v.ng) || 0));
        if (ok + ng > 0) base.answerStats.byType[String(k).slice(0, 80)] = { ok, ng };
      }
    }
    base.srs = {};
    if (p.srs && typeof p.srs === "object" && !Array.isArray(p.srs)) {
      for (const [k, v] of Object.entries(p.srs)) {
        if (!v || typeof v !== "object" || typeof v.due !== "string") continue;
        const entry = {
          due: /^\d{4}-\d{2}-\d{2}$/.test(v.due) ? v.due : todayStr(),
          interval: Number.isFinite(Number(v.interval)) && Number(v.interval) >= 0 ? Math.floor(Number(v.interval)) : 0,
          reps: Number.isFinite(Number(v.reps)) && Number(v.reps) >= 0 ? Math.floor(Number(v.reps)) : 0
        };
        if (v.meta && typeof v.meta === "object") entry.meta = v.meta;
        base.srs[k] = entry;
      }
    }
    base.mockSettled = {};
    if (p.mockSettled && typeof p.mockSettled === "object" && !Array.isArray(p.mockSettled)) {
      for (const [k, v] of Object.entries(p.mockSettled)) {
        if (typeof v === "string") base.mockSettled[k] = v;
      }
    }
    return base;
  };
  // Wrap saveState so QuotaExceededError / storage failure notifies the user instead of failing silently
  let _quotaWarned = false;
  const _origSaveState = typeof saveState === "function" ? saveState : null;
  if (_origSaveState) {
    saveState = function () {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        _quotaWarned = false;
      } catch (e) {
        if (!_quotaWarned) {
          _quotaWarned = true;
          try {
            showToast("本機儲存空間已滿或受限，建議立即匯出備份！");
          } catch (_) {}
        }
      }
      renderProgress();
    };
  }
  function todayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }
  function addDaysStr(dateStr, days) {
    const parts = String(dateStr || todayStr()).split("-").map(Number);
    const dt = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
    dt.setDate(dt.getDate() + days);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  }
  try {
    const rawSaved = localStorage.getItem(STORAGE_KEY);
    if (rawSaved) state = window.normalizeState(JSON.parse(rawSaved));
    else {
      state.masteredKanji = state.masteredKanji || [];
      state.srs = state.srs || {};
      state.answerStats = state.answerStats || { byType: {} };
    }
  } catch (e) {
    state.masteredKanji = state.masteredKanji || [];
    state.srs = state.srs || {};
    state.answerStats = state.answerStats || { byType: {} };
  }

  // ---- SRS (Spaced Repetition) helpers ----
  const SRS_INTERVALS = [1, 3, 7, 14, 30, 60];
  let srsNewLimit = 20;
  let srsSessionStats = { done: 0, remembered: 0, forgot: 0 };

  function syncWrongToSrs() {
    state.srs = state.srs || {};
    let changed = false;
    const today = todayStr();
    (state.wrong || []).forEach((w) => {
      if (!w || !w.id) return;
      const key = `wrong:${w.id}`;
      if (!state.srs[key]) {
        state.srs[key] = {
          due: today,
          interval: 0,
          reps: 0,
          meta: {
            kind: "wrong",
            badge: `錯題・${w.level || w.typeLabel || "複習"}`,
            q: w.prompt || "",
            sub: w.typeLabel || "",
            a: w.answer || "",
            speak: w.speak || ""
          }
        };
        changed = true;
      }
    });
    return changed;
  }

  function buildSrsDailyQueue(limitOverride) {
    syncWrongToSrs();
    const today = todayStr();
    const cap = Number.isFinite(limitOverride) ? limitOverride : srsNewLimit;
    const dueReviews = [];
    const newCards = [];
    for (const [key, entry] of Object.entries(state.srs || {})) {
      if (!entry || !entry.due || entry.due > today) continue;
      const item = { srsKey: key, entry };
      if ((entry.reps || 0) === 0 && (entry.interval || 0) === 0) newCards.push(item);
      else dueReviews.push(item);
    }
    dueReviews.sort((a, b) => a.entry.due.localeCompare(b.entry.due));
    const cappedNew = newCards.slice(0, cap);
    return {
      queue: dueReviews.concat(cappedNew),
      reviewCount: dueReviews.length,
      newCount: cappedNew.length,
      totalNew: newCards.length
    };
  }

  function rateSrsCard(key, remembered) {
    const entry = state.srs && state.srs[key];
    if (!entry) return null;
    const today = todayStr();
    if (remembered) {
      const idx = Math.min(entry.reps || 0, SRS_INTERVALS.length - 1);
      const nextInt = SRS_INTERVALS[idx];
      entry.reps = (entry.reps || 0) + 1;
      entry.interval = nextInt;
      entry.due = addDaysStr(today, nextInt);
    } else {
      entry.reps = 0;
      entry.interval = 1;
      entry.due = addDaysStr(today, 1);
    }
    saveState();
    return entry;
  }

  function updateSrsBadges() {
    const info = buildSrsDailyQueue();
    const n = info.queue.length;
    const fcBadge = document.getElementById("srsDueBadge");
    if (fcBadge) fcBadge.textContent = String(n);
    const pBtn = document.getElementById("progressSrsBtn");
    if (pBtn) pBtn.textContent = `今日複習（${n}）`;
    const pDesc = document.getElementById("progressSrsDesc");
    if (pDesc) {
      const total = Object.keys(state.srs || {}).length;
      pDesc.textContent = `總共 ${total} 張複習卡 · 今日到期 ${info.reviewCount} ＋ 新卡 ${info.newCount}（遺忘曲線 1→3→7→14→30→60 日）。`;
    }
    const qSum = document.getElementById("srsQueueSummary");
    if (qSum) {
      qSum.textContent = `今日到期 ${info.reviewCount} · 新卡 ${info.newCount}${info.totalNew > info.newCount ? `（尚餘 ${info.totalNew - info.newCount} 張明日排入）` : ""}`;
    }
  }

  function toggleSrsEntry(key, meta) {
    state.srs = state.srs || {};
    if (state.srs[key]) {
      delete state.srs[key];
      saveState();
      updateSrsBadges();
      return false;
    }
    state.srs[key] = { due: todayStr(), interval: 0, reps: 0, meta };
    saveState();
    updateSrsBadges();
    return true;
  }

  // ---- Weakness map (弱點地圖) ----
  function weakCategoryOf(w) {
    const label = String((w && w.typeLabel) || "其他");
    return label.split("・")[0].split("｜")[0].trim() || "其他";
  }
  function recordAnswerStat(typeLabel, ok) {
    try {
      const cat = weakCategoryOf({ typeLabel: typeLabel || "其他" });
      state.answerStats = state.answerStats || { byType: {} };
      state.answerStats.byType = state.answerStats.byType || {};
      const cur = state.answerStats.byType[cat] || { ok: 0, ng: 0 };
      if (ok) cur.ok += 1; else cur.ng += 1;
      state.answerStats.byType[cat] = cur;
    } catch (e) {}
  }
  function renderWeakMap() {
    const box = document.getElementById("weakMapBody");
    if (!box) return;
    const wrong = Array.isArray(state.wrong) ? state.wrong : [];
    const byCat = {};
    const byLevel = {};
    wrong.forEach((w) => {
      const cat = weakCategoryOf(w);
      byCat[cat] = (byCat[cat] || 0) + 1;
      const m = String(w.typeLabel || w.level || "").match(/N[1-5]/);
      if (m) byLevel[m[0]] = (byLevel[m[0]] || 0) + 1;
    });
    const catRows = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const stats = (state.answerStats && state.answerStats.byType) || {};
    const accRows = Object.entries(stats)
      .map(([cat, v]) => ({ cat, ok: v.ok || 0, ng: v.ng || 0, total: (v.ok || 0) + (v.ng || 0) }))
      .filter((r) => r.total >= 3)
      .sort((a, b) => a.ok / a.total - b.ok / b.total)
      .slice(0, 6);
    // SRS due forecast: overdue+today, then next 6 days
    const today = todayStr();
    const forecast = [];
    for (let i = 0; i < 7; i++) forecast.push({ date: addDaysStr(today, i), n: 0 });
    Object.values(state.srs || {}).forEach((e) => {
      if (!e || !e.due) return;
      if (e.due <= today) forecast[0].n += 1;
      else {
        const slot = forecast.find((f) => f.date === e.due);
        if (slot) slot.n += 1;
      }
    });
    // Today's bar/button use the actual daily queue (due reviews + new cards
    // capped at srsNewLimit), matching the SRS card's 今日複習（N）.
    const queueInfo = buildSrsDailyQueue();
    const overflowNew = Math.max(0, queueInfo.totalNew - queueInfo.newCount);
    forecast[0].n = queueInfo.queue.length;
    const maxCat = catRows.length ? catRows[0][1] : 0;
    const maxFc = Math.max(1, ...forecast.map((f) => f.n));
    const bar = (pct, color) =>
      `<div class="progress-track" style="flex:1;"><div class="progress-fill" style="width:${Math.max(0, Math.min(100, pct))}%;${color ? ` background:${color};` : ""}"></div></div>`;
    let html = "";
    if (!wrong.length && !accRows.length && !Object.keys(state.srs || {}).length) {
      html = `<p style="margin:0; font-size:13px; color:var(--text-muted);">暫時未有數據。做小測驗或教材課內測驗之後，答錯嘅題目會喺度按題型／教材冊分類，幫你睇邊度最弱。</p>`;
    } else {
      if (catRows.length) {
        html += `<div style="font-size:13px; font-weight:600; margin-bottom:6px;">錯題分佈（共 ${wrong.length} 題${Object.keys(byLevel).length ? "；等級：" + LEVELS.filter((lv) => byLevel[lv]).map((lv) => `${lv} ${byLevel[lv]}`).join("、") : ""}）</div>`;
        html += catRows.map(([cat, n]) =>
          `<div style="display:flex; align-items:center; gap:10px; margin-bottom:6px; font-size:13px;"><span style="min-width:110px; max-width:40%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(cat)}</span>${bar(maxCat ? (n / maxCat) * 100 : 0, "var(--primary)")}<strong>${n}</strong></div>`
        ).join("");
      }
      if (accRows.length) {
        html += `<div style="font-size:13px; font-weight:600; margin:12px 0 6px;">答題正確率（最弱在前，只計答過 3 題以上）</div>`;
        html += accRows.map((r) => {
          const pct = Math.round((r.ok / r.total) * 100);
          return `<div style="display:flex; align-items:center; gap:10px; margin-bottom:6px; font-size:13px;"><span style="min-width:110px; max-width:40%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(r.cat)}</span>${bar(pct, pct < 60 ? "var(--primary)" : pct < 80 ? "var(--warning)" : "var(--success)")}<strong>${pct}%</strong><span style="color:var(--text-muted);">${r.ok}/${r.total}</span></div>`;
        }).join("");
      }
      html += `<div style="font-size:13px; font-weight:600; margin:12px 0 6px;">SRS 未來 7 日到期</div>`;
      html += `<div style="display:flex; gap:6px; align-items:flex-end;">` + forecast.map((f, i) =>
        `<div style="flex:1; text-align:center; font-size:11px; color:var(--text-muted);"><div style="font-weight:700; color:var(--text); font-size:13px;">${f.n}</div><div style="height:${8 + Math.round((f.n / maxFc) * 36)}px; background:${i === 0 && f.n ? "var(--primary)" : "var(--accent-soft)"}; border-radius:4px 4px 0 0; margin:2px 0;"></div>${i === 0 ? "今日" : f.date.slice(5)}</div>`
      ).join("") + `</div>`;
      if (overflowNew) html += `<div style="font-size:12px; color:var(--text-muted); margin-top:4px;">另有 ${overflowNew} 張新卡超出每日上限，明日排入。</div>`;
      const tips = [];
      if (catRows.length) tips.push(`最弱係「${catRows[0][0]}」（${catRows[0][1]} 題錯題），先重做錯題本清走佢。`);
      if (forecast[0].n) tips.push(`今日有 ${forecast[0].n} 張 SRS 卡到期，複習咗先再學新嘢。`);
      if (accRows.length && accRows[0].ok / accRows[0].total < 0.6) tips.push(`「${accRows[0].cat}」正確率得 ${Math.round((accRows[0].ok / accRows[0].total) * 100)}%，建議返去嗰個主題重溫再測。`);
      if (tips.length) {
        html += `<div style="font-size:13px; font-weight:600; margin:12px 0 6px;">建議下一步</div><ul style="margin:0 0 10px; padding-left:18px; font-size:13px;">` +
          tips.map((t) => `<li>${esc(t)}</li>`).join("") + `</ul>`;
      }
      html += `<div style="display:flex; gap:8px; flex-wrap:wrap;">` +
        (wrong.length ? `<button type="button" class="btn btn-primary" data-weak-action="wrong">重做錯題本（${wrong.length}）</button>` : "") +
        (forecast[0].n ? `<button type="button" class="btn" data-weak-action="srs">今日複習（${forecast[0].n}）</button>` : "") +
        `</div>`;
    }
    box.innerHTML = html;
  }
  document.getElementById("weakMapBody")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-weak-action]");
    if (!btn) return;
    if (btn.dataset.weakAction === "wrong") {
      document.querySelector('.nav-btn[data-tab="quiz"]')?.click();
      document.querySelector('#quizModeSwitch [data-qmode="wrong"]')?.click();
    } else if (btn.dataset.weakAction === "srs") {
      document.getElementById("progressSrsBtn")?.click();
    }
  });

  window.__nihongoSrs = {
    todayStr,
    addDaysStr,
    SRS_INTERVALS,
    syncWrongToSrs,
    buildSrsDailyQueue,
    rateSrsCard,
    toggleSrsEntry
  };

  // ---- HTML & Ruby helpers ----
  const ESC_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ESC_MAP[c]);
  }

  // Ruby notation is base[reading], but the base start is not marked in the
  // data: in コピー機[き] the reading belongs only to 機, yet the regex base
  // greedily includes the preceding katakana run. splitRubyBase() therefore
  // moves a leading katakana run out of the ruby when the reading does not
  // already cover it (exact katakana prefix, as in ローマ字[ローマじ], or its
  // hiragana transliteration, as in アメリカ人[あめりかじん]). ヶ/ヵ are
  // counter kanji, not katakana prefixes (ヶ月[かげつ] stays whole).
  // A trailing okurigana run the reading does not end with likewise belongs
  // outside the ruby (受け[う] -> 受[う]け). Digit/latin bases (１[いっ],
  // Web[ウェブ]) are a separate alternative so they render instead of showing
  // literal brackets, without swallowing a following kanji base
  // (２人[ふたり] still matches 人[ふたり] only).
  const RUBY_RE = /([一-鿿々ヶァ-ヺー]+[ぁ-ゖ]*|[0-9０-９A-Za-zＡ-Ｚａ-ｚ○〇]+)\[([ぁ-ゖァ-ヺー・]+)\]/g;
  function kataToHira(str) {
    return String(str).replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  }
  function splitRubyBase(base, reading) {
    let prefix = "";
    let suffix = "";
    let core = String(base);
    const kata = core.match(/^[ァ-ヺー]+/);
    if (kata && !/[ヶヵ]/.test(kata[0])) {
      const rest = core.slice(kata[0].length);
      if (/[一-鿿々ヶ]/.test(rest) && !reading.startsWith(kata[0]) && !reading.startsWith(kataToHira(kata[0]))) {
        prefix = kata[0];
        core = rest;
      }
    }
    const okuri = core.match(/[ぁ-ゖ]+$/);
    if (okuri && core.length > okuri[0].length && !reading.endsWith(okuri[0])) {
      suffix = okuri[0];
      core = core.slice(0, -okuri[0].length);
    }
    return { prefix, core, suffix };
  }
  function rubyHtml(base, reading) {
    const parts = splitRubyBase(base, reading);
    return `${esc(parts.prefix)}<ruby>${esc(parts.core)}<rt>${esc(reading)}</rt></ruby>${esc(parts.suffix)}`;
  }
  function renderRuby(input) {
    const str = String(input == null ? "" : input);
    let out = "";
    let last = 0;
    for (const m of str.matchAll(RUBY_RE)) {
      out += esc(str.slice(last, m.index));
      out += rubyHtml(m[1], m[2]);
      last = m.index + m[0].length;
    }
    out += esc(str.slice(last));
    return out;
  }


  // Highlight the grammar pattern inside its example sentences, so the
  // conjugated form (買ってきます for 〜てくる) is easy to spot.
  function patternCores(pattern) {
    const cores = new Set();
    const addCore = (c) => {
      if (!c) return;
      cores.add(c);
      if (c.endsWith("ます")) { cores.add(c.slice(0, -2) + "まし"); cores.add(c.slice(0, -2)); }
      if (c.endsWith("くる")) { const stem = c.slice(0, -2); ["きます", "きました", "きた", "こない", "きて"].forEach((suf) => cores.add(stem + suf)); }
      if (c.endsWith("する")) { const stem = c.slice(0, -2); ["します", "しました", "した", "しない", "して"].forEach((suf) => cores.add(stem + suf)); }
      if (c.endsWith("る")) { const stem = c.slice(0, -1); ["た", "て", "ない", "ます", "ました", "ません", "れば", "よう"].forEach((suf) => cores.add(stem + suf)); cores.add(stem); }
      if (c.endsWith("い")) { const stem = c.slice(0, -1); ["かった", "くない", "くて", "ければ", "くなかった"].forEach((suf) => cores.add(stem + suf)); }
      if (c.endsWith("ない")) { const stem = c.slice(0, -2); ["ありません", "なかった", "なくて", "ないで"].forEach((suf) => cores.add(stem + suf)); }
      if (c.endsWith("だ")) { const stem = c.slice(0, -1); ["です", "でした", "ではない", "じゃありません"].forEach((suf) => cores.add(stem + suf)); }
      if (c.endsWith("いく")) { const stem = c.slice(0, -2); ["いきます", "いきました", "いった", "いかない"].forEach((suf) => cores.add(stem + suf)); }
      if (c.length >= 3) cores.add(c.slice(0, -1));
    };
    (String(pattern || "").includes("〜") || String(pattern || "").includes("~") ? String(pattern || "").split(/／|\/| vs /) : String(pattern || "").split(/／|\/|・| vs /)).forEach((part) => {
      // cores inside parentheses, e.g. い形容詞否定（〜くない）
      for (const m of part.matchAll(/（([^）]*)）/g)) {
        m[1].split(/[・、]/).forEach((x) => {
          let c = x.replace(/[〜~～・\s]/g, "");
          if (c.includes("＋")) c = c.split("＋").pop();
          if (/[ぁ-んァ-ヶ一-龯]/.test(c) && c.length >= 2) addCore(c);
        });
      }
      let c = part.replace(/[〜~～・\s]/g, "").replace(/（[^）]*）/g, "");
      // two-part patterns 〜から〜まで / 〜たり〜たりする: each piece is a core
      part.split(/[〜~～]/).forEach((piece) => {
        let pc = piece.replace(/[・\s]/g, "").replace(/（[^）]*）/g, "");
        if (pc.includes("＋")) pc = pc.split("＋").pop();
        pc = pc.replace(/^(動詞|名詞|形容詞|副詞|疑問詞|時間|場所|普通形|辞書形|ない形|た形|て形|ます形|意向形|可能形|受身形|使役形|条件形|命令形|禁止形|い形容詞|な形容詞|A|B|vs)/, "");
        if (pc.length >= 2 && /[ぁ-んァ-ヶ]/.test(pc)) addCore(pc);
      });
      if (c.includes("＋")) c = c.split("＋").pop();
      c = c.replace(/^(動詞|名詞|形容詞|副詞|疑問詞|時間|場所|普通形|辞書形|ない形|た形|て形|ます形|意向形|可能形|受身形|使役形|条件形|命令形|禁止形|い形容詞|な形容詞)/, "");
      if (c.length >= 2) addCore(c);
      else if (c.length === 1 && /[ぁ-ん]/.test(c)) cores.add(c); // particle-only patterns 〜も 〜を 〜で
    });
    return [...cores].filter((c) => c.length >= 1).sort((a, b) => b.length - a.length);
  }
  function renderRubyHighlight(jp, pattern) {
    const cores = patternCores(pattern);
    if (!cores.length) return renderRuby(jp);
    // tokenise into ruby units / single chars, match on plain text
    const tokens = [];
    let last = 0;
    for (const m of String(jp).matchAll(RUBY_RE)) {
      for (const ch of String(jp).slice(last, m.index)) tokens.push({ plain: ch, html: esc(ch) });
      tokens.push({ plain: m[1], html: rubyHtml(m[1], m[2]) });
      last = m.index + m[0].length;
    }
    for (const ch of String(jp).slice(last)) tokens.push({ plain: ch, html: esc(ch) });
    const plain = tokens.map((t) => t.plain).join("");
    let best = null;
    for (const core of cores) {
      const idx = plain.indexOf(core);
      if (idx >= 0) { best = { idx, len: core.length }; break; }
    }
    if (!best) return renderRuby(jp);
    let pos = 0, out = "", inMark = false;
    for (const t of tokens) {
      const start = pos, end = pos + t.plain.length;
      const hit = end > best.idx && start < best.idx + best.len;
      if (hit && !inMark) { out += `<mark class="pat-hl">`; inMark = true; }
      if (!hit && inMark) { out += `</mark>`; inMark = false; }
      out += t.html; pos = end;
    }
    if (inMark) out += `</mark>`;
    return out;
  }

  // Beginner note: why the pattern looks different inside examples.
  function patternFormNote(pattern) {
    let core = String(pattern || "").split(/[／/]/)[0].replace(/[〜~～・\s]/g, "").replace(/（[^）]*）/g, "");
    if (core.includes("＋")) core = core.split("＋").pop();
    const rules = [
      [/くる$/, "句尾嘅「くる」係動詞，要跟時態同禮貌程度變形：きます（禮貌・現在）、きました／きた（過去）、こない（否定）。例子入面見到呢啲形，全部都係同一個句形。"],
      [/いく$/, "句尾嘅「いく」係動詞，要跟時態同禮貌程度變形：いきます（禮貌・現在）、いきました／いった（過去）、いかない（否定）。例子入面見到呢啲形，全部都係同一個句形。"],
      [/いる$/, "句尾嘅「いる」要跟時態變形：います（禮貌）、いました／いた（過去）、いない（否定）。例子入面見到呢啲形，全部都係同一個句形。"],
      [/ある$/, "句尾嘅「ある」要跟時態變形：あります（禮貌）、ありました／あった（過去）、ない（否定）。例子入面見到呢啲形，全部都係同一個句形。"],
      [/する$/, "句尾嘅「する」要跟時態變形：します（禮貌）、しました／した（過去）、しない（否定）。例子入面見到呢啲形，全部都係同一個句形。"],
      [/ます$/, "句尾「ます」係禮貌形，過去式變「ました」、否定變「ません」、過去否定「ませんでした」。例子入面見到呢啲形，全部都係同一個句形。"],
      [/です$/, "句尾「です」係禮貌形，過去式變「でした」、否定變「ではありません／じゃありません」。例子入面見到呢啲形，全部都係同一個句形。"],
      [/たい$/, "「たい」跟い形容詞一樣變形：たかった（過去・當時想）、たくない（否定）。例子入面見到呢啲形，全部都係同一個句形。"],
      [/ない$/, "「ない」跟い形容詞一樣變形：なかった（過去否定）、なくて／ないで（連接）。例子入面見到呢啲形，全部都係同一個句形。"],
      [/れる$|られる$/, "被動／可能形會再變時態：れます（禮貌）、れました／れた（過去）、れない（否定）。例子入面見到呢啲形，全部都係同一個句形。"],
      [/せる$|させる$/, "使役形會再變時態：せます（禮貌）、せました／せた（過去）、せない（否定）。例子入面見到呢啲形，全部都係同一個句形。"],
      [/だ$/, "句尾「だ」係普通體，禮貌形變「です」、過去變「だった」、否定變「ではない」。例子入面見到呢啲形，全部都係同一個句形。"],
      [/る$/, "句尾係動詞形，要跟時態同禮貌程度變：ます（禮貌）、ました／た（過去）、ない（否定）。例子入面 highlight 嗰部分就係變咗形嘅句形。"],
      [/い$/, "句尾跟い形容詞一樣變形：かった（過去）、くない（否定）、くて（連接）。例子入面 highlight 嗰部分就係變咗形嘅句形。"]
    ];
    for (const [re, note] of rules) if (re.test(core)) return note;
    return "";
  }
  function stripRuby(input) {
    return String(input == null ? "" : input).replace(/\[[^\]]*\]/g, "");
  }

  function cleanVocabSpeak(v) {
    return String(v.jp || v.kana || "").replace(/\s*\([^)]*\)/g, "").trim();
  }

  function debounce(fn, ms) {
    let t = null;
    return function (...args) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), ms);
    };
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = a[i];
      a[i] = a[j];
      a[j] = tmp;
    }
    return a;
  }

  // ---- In-memory data cache & lazy loaders ----
  const memCache = new Map();
  function fetchJSON(url) {
    if (memCache.has(url)) return memCache.get(url);
    const p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .catch((err) => {
        memCache.delete(url);
        throw err;
      });
    memCache.set(url, p);
    return p;
  }

  let dataManifest = null;
  const vocabByLevel = {};
  const grammarByLevel = {};
  const exByLevel = {};

  async function ensureManifest() {
    if (!dataManifest) {
      try {
        dataManifest = await fetchJSON("./data/manifest.json");
      } catch (e) {
        dataManifest = null;
      }
    }
    return dataManifest;
  }

  async function ensureVocab(lv) {
    const levels = lv === "ALL" ? LEVELS : [lv];
    await Promise.all(
      levels.map(async (L) => {
        if (vocabByLevel[L]) return;
        const arr = await fetchJSON(`./data/vocab_${L.toLowerCase()}.json`);
        vocabByLevel[L] = arr.map((it) => (it.level ? it : Object.assign({ level: L }, it)));
      })
    );
  }

  async function ensureGrammar(lv) {
    const levels = lv === "ALL" ? LEVELS : [lv];
    await Promise.all(
      levels.map(async (L) => {
        if (grammarByLevel[L]) return;
        const arr = await fetchJSON(`./data/grammar_${L.toLowerCase()}.json`);
        grammarByLevel[L] = arr.map((it) => (it.level ? it : Object.assign({ level: L }, it)));
      })
    );
  }

  async function ensureExercises(lv) {
    const levels = lv === "ALL" ? LEVELS : [lv];
    await Promise.all(
      levels.map(async (L) => {
        if (exByLevel[L]) return;
        const arr = await fetchJSON(`./data/exercises_${L.toLowerCase()}.json`);
        exByLevel[L] = arr.map((it) => Object.assign({ level: L }, it));
      })
    );
  }

  // ---- Voice Engine Selector & Modal Backdrop Dismissal ----
  const engineSelect = document.getElementById("engineSelect");
  if (engineSelect) {
    engineSelect.value = state.speechEngine || "system";
    document.getElementById("openVoiceModalBtn")?.addEventListener("click", () => {
      engineSelect.value = state.speechEngine || "system";
    });
    engineSelect.addEventListener("change", () => {
      state.speechEngine = engineSelect.value === "offline" ? "offline" : "system";
      saveState();
      if (state.speechEngine === "offline") {
        showToast("已切換為離線語音（如未下載語音包會自動退回系統語音）");
      }
    });
  }

  document.querySelectorAll(".modal-backdrop").forEach((bd) => {
    bd.addEventListener("click", (e) => {
      if (e.target === bd) bd.classList.remove("open");
    });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.querySelectorAll(".modal-backdrop.open").forEach((bd) => bd.classList.remove("open"));
    }
  });

  // Global delegated click for any [data-speak] element
  document.addEventListener("click", (e) => {
    const spBtn = e.target.closest("[data-speak]");
    if (spBtn) {
      e.stopPropagation();
      speakJP(spBtn.dataset.speak);
    }
  });

  // ---- Stroke Order Modal (KanjiVG) ----
  const strokeModal = document.getElementById("strokeModal");
  const strokeSvg = document.getElementById("strokeSvg");
  const strokeTitle = document.getElementById("strokeTitle");
  const strokeMeta = document.getElementById("strokeMeta");
  const strokeChars = document.getElementById("strokeChars");
  let activeStrokeChar = "あ";
  let strokeTimers = [];

  const KANA_VARIANTS = {
    ka: ["が", "ガ"], ki: ["ぎ", "ギ"], ku: ["ぐ", "グ"], ke: ["げ", "ゲ"], ko: ["ご", "ゴ"],
    sa: ["ざ", "ザ"], shi: ["じ", "ジ"], su: ["ず", "ズ"], se: ["ぜ", "ゼ"], so: ["ぞ", "ゾ"],
    ta: ["だ", "ダ"], chi: ["ぢ", "ヂ"], tsu: ["づ", "ヅ", "っ", "ッ"], te: ["で", "デ"], to: ["ど", "ド"],
    ha: ["ば", "バ", "ぱ", "パ"], hi: ["び", "ビ", "ぴ", "ピ"], fu: ["ぶ", "ブ", "ぷ", "プ"],
    he: ["べ", "ベ", "ぺ", "ペ"], ho: ["ぼ", "ボ", "ぽ", "ポ"],
    ya: ["ゃ", "ャ"], yu: ["ゅ", "ュ"], yo: ["ょ", "ョ"]
  };

  function clearStrokeTimers() {
    strokeTimers.forEach((t) => clearTimeout(t));
    strokeTimers = [];
  }

  async function openStrokeModal(kanaItem) {
    strokeModal.classList.add("open");
    strokeTitle.textContent = `筆順動畫：${kanaItem.hira} / ${kanaItem.kata} (${kanaItem.romaji})`;
    strokeMeta.textContent = "載入筆順資料中…";
    strokeSvg.innerHTML = "";
    try {
      const kvg = await fetchJSON("./data/kanjivg.json");
      const glyphs = (kvg && kvg.glyphs) || {};
      const candidates = [kanaItem.hira, kanaItem.kata, ...(KANA_VARIANTS[kanaItem.id] || [])]
        .filter((ch, idx, a) => ch && glyphs[ch] && a.indexOf(ch) === idx);
      activeStrokeChar = kanaMode === "katakana" && glyphs[kanaItem.kata] ? kanaItem.kata : candidates[0] || kanaItem.hira;

      strokeChars.innerHTML = candidates
        .map((ch) => `<button type="button" class="cat-pill ${ch === activeStrokeChar ? "active" : ""}" data-stroke-ch="${esc(ch)}">${esc(ch)}</button>`)
        .join("");
      drawStrokeGlyph(glyphs[activeStrokeChar], activeStrokeChar);
    } catch (err) {
      strokeMeta.textContent = "未能讀取筆順資料，請確認網路或快取狀態。";
    }
  }

  let cachedKvg = null;
  async function openKanjiStrokeModal(k) {
    if (!strokeModal || !k) return;
    strokeModal.classList.add("open");
    strokeTitle.textContent = `漢字筆順動畫：${k.c}（${k.lvl}）`;
    strokeMeta.textContent = "載入筆順資料中…";
    strokeSvg.innerHTML = "";
    if (strokeChars) strokeChars.innerHTML = "";
    activeStrokeChar = k.c;
    try {
      if (!cachedKvg) cachedKvg = await fetchJSON("./data/kanjivg.json");
      const glyphs = (cachedKvg && cachedKvg.glyphs) || {};
      drawStrokeGlyph(glyphs[k.c], k.c);
    } catch (err) {
      strokeMeta.textContent = "未能讀取筆順資料，請確認網路或快取狀態。";
    }
  }

  function drawStrokeGlyph(glyph, ch) {
    clearStrokeTimers();
    if (!glyph || !Array.isArray(glyph.paths)) {
      strokeSvg.innerHTML = "";
      strokeMeta.textContent = `暫無「${ch}」的筆順資料。`;
      return;
    }
    const NS = "http://www.w3.org/2000/svg";
    strokeSvg.innerHTML =
      `<line x1="54.5" y1="4" x2="54.5" y2="105" stroke="#f1f5f9" stroke-width="1" stroke-dasharray="3,3"/>` +
      `<line x1="4" y1="54.5" x2="105" y2="54.5" stroke="#f1f5f9" stroke-width="1" stroke-dasharray="3,3"/>`;

    const animPaths = [];
    glyph.paths.forEach((d, idx) => {
      const bg = document.createElementNS(NS, "path");
      bg.setAttribute("d", d);
      bg.setAttribute("fill", "none");
      bg.setAttribute("stroke", "#e2e8f0");
      bg.setAttribute("stroke-width", "4.2");
      bg.setAttribute("stroke-linecap", "round");
      bg.setAttribute("stroke-linejoin", "round");
      strokeSvg.appendChild(bg);

      const fg = document.createElementNS(NS, "path");
      fg.setAttribute("d", d);
      fg.setAttribute("fill", "none");
      fg.setAttribute("stroke", "#e11d48");
      fg.setAttribute("stroke-width", "4.2");
      fg.setAttribute("stroke-linecap", "round");
      fg.setAttribute("stroke-linejoin", "round");
      strokeSvg.appendChild(fg);
      animPaths.push(fg);

      const m = /^M\s*([0-9.]+)[,\s]+([0-9.]+)/i.exec(d);
      if (m) {
        const lbl = document.createElementNS(NS, "text");
        lbl.setAttribute("x", String(Math.max(4, parseFloat(m[1]) - 5)));
        lbl.setAttribute("y", String(Math.max(10, parseFloat(m[2]) - 3)));
        lbl.setAttribute("font-size", "7.5");
        lbl.setAttribute("font-weight", "700");
        lbl.setAttribute("fill", "#64748b");
        lbl.textContent = String(idx + 1);
        strokeSvg.appendChild(lbl);
      }
    });

    let delay = 80;
    animPaths.forEach((p) => {
      let len = 160;
      try { len = Math.ceil(p.getTotalLength()) + 4; } catch (e) {}
      p.style.strokeDasharray = String(len);
      p.style.strokeDashoffset = String(len);
      p.style.transition = "none";
      const dur = Math.min(750, Math.max(280, Math.round(len * 4.2)));
      strokeTimers.push(
        setTimeout(() => {
          p.style.transition = `stroke-dashoffset ${dur}ms ease-in-out`;
          p.style.strokeDashoffset = "0";
        }, delay)
      );
      delay += dur + 140;
    });

    strokeMeta.textContent = `「${ch}」共 ${glyph.paths.length} 畫 · 資料來源：KanjiVG (CC BY-SA 3.0)`;
  }

  document.getElementById("detailStrokeBtn")?.addEventListener("click", () => {
    const item = ALL_KANA.find((k) => k.id === selectedKanaId) || ALL_KANA[0];
    if (item) openStrokeModal(item);
  });
  strokeChars?.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-stroke-ch]");
    if (!btn) return;
    activeStrokeChar = btn.dataset.strokeCh;
    strokeChars.querySelectorAll("[data-stroke-ch]").forEach((b) => b.classList.toggle("active", b === btn));
    speakJP(activeStrokeChar);
    const kvg = await fetchJSON("./data/kanjivg.json");
    drawStrokeGlyph(kvg.glyphs[activeStrokeChar], activeStrokeChar);
  });
  document.getElementById("strokeReplayBtn")?.addEventListener("click", async () => {
    const kvg = await fetchJSON("./data/kanjivg.json");
    if (kvg && kvg.glyphs) drawStrokeGlyph(kvg.glyphs[activeStrokeChar], activeStrokeChar);
  });
  document.getElementById("strokeCloseBtn")?.addEventListener("click", () => {
    clearStrokeTimers();
    strokeModal.classList.remove("open");
  });

  // ---- TAB 2: VOCABULARY (N5-N1) ----
  const POS_LABELS = {
    noun: "名詞", verb: "動詞", adjective: "い形容詞", "i-adjective": "い形容詞",
    "na-adjective": "な形容詞", adverb: "副詞", expression: "慣用表達", counter: "量詞",
    pronoun: "代名詞", conjunction: "接續詞", particle: "助詞", adnominal: "連體詞", interjection: "感嘆詞"
  };
  const BUILTIN_CATS = [
    { id: "greetings", label: "日常問候" },
    { id: "daily", label: "日常生活" },
    { id: "business", label: "職場商務" }
  ];

  let vocabFiltered = [];
  let vocabShown = VOCAB_PAGE;
  // Sorting: default is random, reshuffled on every visit (not persisted).
  let vocabSort = "random";
  let vocabSeed = Math.random();

  function kanaKey(s) {
    // katakana -> hiragana, drop long-vowel mark and spaces so sorting follows the gojuon table
    return (s || "")
      .replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
      .replace(/[\u30fc\s・～〜]/g, "");
  }
  function seededRank(id) {
    let h = 2166136261 ^ Math.floor(vocabSeed * 4294967295);
    const s = String(id);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) / 4294967295;
  }
  function sortVocab(list) {
    const lvIdx = (v) => LEVELS.indexOf(v.level);
    const byKana = (a, b) =>
      kanaKey(a.kana || a.jp).localeCompare(kanaKey(b.kana || b.jp), "ja") ||
      String(a.jp).localeCompare(String(b.jp), "ja");
    const byRand = (a, b) => seededRank(a.id) - seededRank(b.id);
    const arr = list.slice();
    if (vocabSort === "gojuon") arr.sort(byKana);
    else if (vocabSort === "gojuon-desc") arr.sort((a, b) => byKana(b, a));
    else if (vocabSort === "level-gojuon") arr.sort((a, b) => lvIdx(a) - lvIdx(b) || byKana(a, b));
    else if (vocabSort === "level-random") arr.sort((a, b) => lvIdx(a) - lvIdx(b) || byRand(a, b));
    else if (vocabSort === "level-random-desc") arr.sort((a, b) => lvIdx(b) - lvIdx(a) || byRand(a, b));
    else if (vocabSort === "original") return arr;
    else arr.sort(byRand);
    return arr;
  }
  let catsLoaded = false;

  async function initVocabCategories() {
    if (catsLoaded) return;
    const sel = document.getElementById("vocabCatSelect");
    if (!sel) return;
    let extCats = [];
    try {
      extCats = await fetchJSON("./data/categories.json");
    } catch (e) {}
    const seen = new Set(["all"]);
    const merged = [...BUILTIN_CATS, ...extCats].filter((c) => {
      if (!c || !c.id || seen.has(c.id)) return false;
      seen.add(c.id);
      return true;
    });
    sel.innerHTML =
      '<option value="all">全部主題</option>' +
      merged.map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join("");
    sel.value = vocabCat;
    catsLoaded = true;
  }

  function getCombinedVocab(lv) {
    const base = lv === "ALL" ? VOCAB_DATA : VOCAB_DATA.filter((v) => v.level === lv);
    const ext =
      lv === "ALL"
        ? LEVELS.flatMap((L) => vocabByLevel[L] || [])
        : vocabByLevel[lv] || [];
    return base.concat(ext);
  }

  // ---- Pitch accent (Kanjium CC BY-SA 4.0; see data/license-pitch-accent.txt) ----
  let pitchData = null;
  let pitchMode = "line";
  try { pitchMode = localStorage.getItem("nihongo:pitchMode") || "line"; } catch (e) {}
  if (!["line", "number", "color", "off"].includes(pitchMode)) pitchMode = "line";
  async function ensurePitch() {
    if (pitchData || pitchMode === "off") return;
    try { pitchData = await fetchJSON("./data/pitch.json"); }
    catch (e) { pitchData = {}; }
  }
  function pitchHtmlFor(v) {
    if (pitchMode === "off" || !pitchData || !window.PitchAccent) return "";
    const accents = pitchData[v.id];
    if (!accents) return "";
    const effMode = pitchMode === "color" && window.NihongoEink && window.NihongoEink.isOn() ? "line" : pitchMode;
    const h = window.PitchAccent.html(v.kana, accents, effMode);
    return h ? `<div class="vocab-pitch">${h}</div>` : "";
  }

  async function refreshVocab(resetPage = true) {
    const grid = document.getElementById("vocabGrid");
    const countEl = document.getElementById("vocabCount");
    const moreBtn = document.getElementById("vocabMoreBtn");
    if (!grid) return;
    if (resetPage) vocabShown = VOCAB_PAGE;

    initVocabCategories();
    try {
      await Promise.all([ensureVocab(vocabLevel), ensurePitch()]);
    } catch (e) {
      showToast("離線狀態下部分詞庫未能載入，現顯示內建詞彙。");
    }

    const q = vocabQuery.trim().toLowerCase().replace(/^#/, "");
    const favSet = new Set(state.favorites || []);
    const all = getCombinedVocab(vocabLevel);
    vocabFiltered = all.filter((v) => {
      if (vocabFavOnly && !favSet.has(`vocab:${v.id}`)) return false;
      if (vocabCat !== "all") {
        const matchCat = v.cat === vocabCat || (Array.isArray(v.cats) && v.cats.includes(vocabCat));
        if (!matchCat) return false;
      }
      if (vocabPos !== "all" && v.pos !== vocabPos) return false;
      if (!q) return true;
      const exHit = Array.isArray(v.ex) && v.ex.some((ex) => {
        const jp = ex && ex[0] ? stripRuby(ex[0]).toLowerCase() : "";
        const zh = ex && ex[1] ? String(ex[1]).toLowerCase() : "";
        return jp.includes(q) || zh.includes(q);
      });
      return (
        (v.jp && v.jp.toLowerCase().includes(q)) ||
        (v.kana && v.kana.toLowerCase().includes(q)) ||
        (v.romaji && v.romaji.toLowerCase().includes(q)) ||
        (v.meaning && v.meaning.toLowerCase().includes(q)) ||
        (v.en && v.en.toLowerCase().includes(q)) ||
        (Array.isArray(v.tags) && v.tags.some((t) => t.toLowerCase().includes(q))) ||
        exHit
      );
    });

    vocabFiltered = sortVocab(vocabFiltered);
    renderVocabSlice(grid, countEl, moreBtn);
  }

  function renderVocabSlice(grid, countEl, moreBtn) {
    const total = vocabFiltered.length;
    const slice = vocabFiltered.slice(0, vocabShown);
    const masSet = new Set(state.masteredVocab);
    const favSet = new Set(state.favorites || []);

    if (countEl) {
      countEl.textContent =
        total > slice.length
          ? `共 ${total.toLocaleString()} 個詞彙（顯示前 ${slice.length.toLocaleString()} 個）`
          : `共 ${total.toLocaleString()} 個詞彙`;
    }
    const stripInfo = document.getElementById("vocabStripInfo");
    if (stripInfo) {
      const lvTxt = vocabLevel === "ALL" ? "全部等級" : vocabLevel;
      stripInfo.textContent = `${lvTxt} · 共 ${total.toLocaleString()} 個詞彙`;
    }

    if (!total) {
      grid.innerHTML = '<div class="card" style="grid-column:1/-1; color:var(--text-muted); text-align:center;">找不到相符的詞彙，請試試其他關鍵字或篩選條件。</div>';
      if (moreBtn) moreBtn.style.display = "none";
      return;
    }

    grid.innerHTML = slice
      .map((v) => {
        const isMas = masSet.has(v.id);
        const isFav = favSet.has(`vocab:${v.id}`);
        const posLabel = v.pos ? POS_LABELS[v.pos] || v.pos : "";
        const showNote = v.note && v.note !== "日常用語" ? v.note : "";
        const exHtml = Array.isArray(v.ex) && v.ex.length
          ? `<div class="ex-block">${v.ex
              .map(
                (ex) =>
                  `<div class="ex-jp">${renderRuby(ex[0])}<button type="button" class="ex-speak" data-speak="${esc(stripRuby(ex[0]))}" title="朗讀例句">🔊</button></div>` +
                  (ex[1] ? `<div class="ex-zh">${esc(ex[1])}</div>` : "")
              )
              .join("")}</div>`
          : "";
        return `
          <article class="vocab-card ${isMas ? "mastered" : ""}" data-vid="${esc(v.id)}">
            <div>
              <div class="vocab-top">
                <div>
                  <p class="vocab-jp">${esc(v.jp)}</p>
                  <div class="vocab-kana">${esc(v.kana)}${posLabel ? `<span class="pos-tag">${esc(posLabel)}</span>` : ""}</div>
                  ${pitchHtmlFor(v)}
                  ${v.romaji ? `<div class="vocab-romaji">${esc(v.romaji)}</div>` : ""}
                </div>
                <span class="jlpt-badge jlpt-${esc(v.level)}">${esc(v.level)}</span>
              </div>
              <div class="vocab-meaning">${esc(v.meaning)}</div>
              ${v.en ? `<div class="vocab-en">${esc(v.en)}</div>` : ""}
              ${showNote ? `<div class="vocab-note">💡 ${esc(showNote)}</div>` : ""}
              ${exHtml}
              ${Array.isArray(v.tags) && v.tags.length ? `<div class="vocab-tags">${v.tags.map((t) => `<button type="button" class="tag-chip" data-tag="${esc(t)}">#${esc(t)}</button>`).join(" ")}</div>` : ""}
            </div>
            <div class="vocab-actions">
              <button type="button" class="icon-btn" data-speak="${esc(cleanVocabSpeak(v))}">🔊 發音</button>
              <button type="button" class="icon-btn ${isFav ? "learned" : ""}" data-fav-vocab="${esc(v.id)}">${isFav ? "★ 已收藏" : "☆ 收藏"}</button>
              <button type="button" class="icon-btn ${state.srs && state.srs[`vocab:${v.id}`] ? "learned" : ""}" data-srs-vocab="${esc(v.id)}">${state.srs && state.srs[`vocab:${v.id}`] ? "✓ 已入複習" : "＋ 複習"}</button>
              <button type="button" class="icon-btn ${isMas ? "learned" : ""}" data-master-vocab="${esc(v.id)}">${isMas ? "✓ 已掌握" : "標記掌握"}</button>
            </div>
          </article>`;
      })
      .join("");

    if (moreBtn) {
      if (vocabShown < total) {
        moreBtn.style.display = "inline-flex";
        moreBtn.textContent = `顯示更多（剩餘 ${(total - vocabShown).toLocaleString()} 個）`;
      } else {
        moreBtn.style.display = "none";
      }
    }
  }

  document.getElementById("vocabLevels")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-level]");
    if (!btn) return;
    vocabLevel = btn.dataset.level;
    document.querySelectorAll("#vocabLevels [data-level]").forEach((b) => b.classList.toggle("active", b === btn));
    refreshVocab(true);
  });
  window.addEventListener("nihongo:einkchange", () => {
    // Pitch cards may have been rendered in colour mode; redraw as lines.
    try { refreshVocab(false); } catch (e) {}
    const tEl = document.getElementById("mockTimerText");
    if (tEl && typeof mockDraft !== "undefined" && mockDraft && mockDraft.status === "in_progress") {
      tEl.textContent = mockFormatDisplay(Math.max(0, (mockDraft.deadlineAt || Date.now()) - Date.now()));
    }
  });
  const pitchModeSelect = document.getElementById("pitchModeSelect");
  if (pitchModeSelect) {
    pitchModeSelect.value = pitchMode;
    pitchModeSelect.addEventListener("change", async () => {
      pitchMode = pitchModeSelect.value;
      try { localStorage.setItem("nihongo:pitchMode", pitchMode); } catch (e) {}
      await ensurePitch();
      renderVocabSlice(
        document.getElementById("vocabGrid"),
        document.getElementById("vocabCount"),
        document.getElementById("vocabMoreBtn")
      );
    });
  }
  document.getElementById("vocabSortSelect")?.addEventListener("change", (e) => {
    vocabSort = e.target.value;
    vocabSeed = Math.random();
    refreshVocab(true);
  });
  let vocabFavOnly = false;
  document.getElementById("vocabFavOnlyBtn")?.addEventListener("click", (e) => {
    vocabFavOnly = !vocabFavOnly;
    const btn = e.currentTarget;
    btn.classList.toggle("learned", vocabFavOnly);
    btn.setAttribute("aria-pressed", String(vocabFavOnly));
    btn.textContent = vocabFavOnly ? "★ 只看收藏" : "☆ 只看收藏";
    refreshVocab(true);
  });
  document.getElementById("vocabAnkiExportBtn")?.addEventListener("click", () => {
    const favSet = new Set(state.favorites || []);
    const list = vocabFavOnly
      ? vocabFiltered
      : vocabFiltered.length > 0 && vocabQuery.trim()
      ? vocabFiltered
      : favSet.size > 0
      ? getCombinedVocab("ALL").filter((v) => favSet.has(`vocab:${v.id}`))
      : vocabFiltered.slice(0, 500);
    if (!list.length) {
      showToast("未有可匯出嘅詞彙，請先搜尋或收藏詞彙。");
      return;
    }
    const items = list.map((v) => ({
      front: v.jp || "",
      reading: [v.kana || "", v.romaji || ""].filter(Boolean).join(" · "),
      meaning: [v.meaning || "", v.en || ""].filter(Boolean).join("<br>"),
      example: Array.isArray(v.ex) && v.ex[0] ? `${renderRuby(v.ex[0][0] || "")}${v.ex[0][1] ? "<br>" + esc(v.ex[0][1]) : ""}` : "",
      tags: ["nihongo", v.level ? `JLPT_${v.level}` : "", v.cat || ""].filter(Boolean).join(" ")
    }));
    exportAnkiTsv(items, `nihongo-anki-vocab-${todayStr()}.tsv`);
  });
  document.getElementById("vocabShuffleBtn")?.addEventListener("click", () => {
    vocabSeed = Math.random();
    const sel = document.getElementById("vocabSortSelect");
    if (!/random/.test(vocabSort)) {
      vocabSort = "random";
      if (sel) sel.value = "random";
    }
    refreshVocab(true);
  });
  document.getElementById("vocabCatSelect")?.addEventListener("change", (e) => {
    vocabCat = e.target.value;
    refreshVocab(true);
  });
  document.getElementById("vocabPosSelect")?.addEventListener("change", (e) => {
    vocabPos = e.target.value;
    refreshVocab(true);
  });
  document.getElementById("vocabSearch")?.addEventListener(
    "input",
    debounce((e) => {
      vocabQuery = e.target.value;
      refreshVocab(true);
    }, 150)
  );
  document.getElementById("vocabMoreBtn")?.addEventListener("click", () => {
    vocabShown += VOCAB_PAGE;
    renderVocabSlice(
      document.getElementById("vocabGrid"),
      document.getElementById("vocabCount"),
      document.getElementById("vocabMoreBtn")
    );
  });
  document.getElementById("vocabGrid")?.addEventListener("click", (e) => {
    const tagBtn = e.target.closest("[data-tag]");
    if (tagBtn) {
      const tag = tagBtn.dataset.tag;
      const searchInput = document.getElementById("vocabSearch");
      if (searchInput) searchInput.value = tag;
      vocabQuery = tag;
      refreshVocab(true);
      return;
    }
    const favBtn = e.target.closest("[data-fav-vocab]");
    if (favBtn) {
      const id = favBtn.dataset.favVocab;
      const key = `vocab:${id}`;
      state.favorites = Array.isArray(state.favorites) ? state.favorites : [];
      const idx = state.favorites.indexOf(key);
      const nowFav = idx < 0;
      if (nowFav) state.favorites.push(key);
      else state.favorites.splice(idx, 1);
      favBtn.classList.toggle("learned", nowFav);
      favBtn.textContent = nowFav ? "★ 已收藏" : "☆ 收藏";
      saveState();
      showToast(nowFav ? "已加入收藏！" : "已取消收藏");
      if (vocabFavOnly && !nowFav) refreshVocab(false);
      return;
    }
    const srsBtn = e.target.closest("[data-srs-vocab]");
    if (srsBtn) {
      const id = srsBtn.dataset.srsVocab;
      const v = vocabFiltered.find((x) => x.id === id);
      if (!v) return;
      const added = toggleSrsEntry(`vocab:${id}`, {
        kind: "vocab",
        badge: `單字・${v.level}`,
        q: v.jp,
        sub: `${v.kana}${v.romaji ? " · " + v.romaji : ""}`,
        a: v.meaning,
        speak: cleanVocabSpeak(v)
      });
      srsBtn.classList.toggle("learned", added);
      srsBtn.textContent = added ? "✓ 已入複習" : "＋ 複習";
      showToast(added ? "已加入今日複習隊列" : "已從複習隊列移除");
      return;
    }
    const mBtn = e.target.closest("[data-master-vocab]");
    if (!mBtn) return;
    const id = mBtn.dataset.masterVocab;
    const idx = state.masteredVocab.indexOf(id);
    const nowMas = idx < 0;
    if (nowMas) state.masteredVocab.push(id);
    else state.masteredVocab.splice(idx, 1);
    mBtn.classList.toggle("learned", nowMas);
    mBtn.textContent = nowMas ? "✓ 已掌握" : "標記掌握";
    mBtn.closest(".vocab-card")?.classList.toggle("mastered", nowMas);
    saveState();
  });

  // ---- TAB 3: GRAMMAR (N5-N1 + Deep Dives) ----
  let grammarMode = "patterns";
  let grammarFiltered = [];
  let grammarShown = GRAMMAR_PAGE;
  let grammarDeepData = null;

  function getCombinedGrammar(lv) {
    const base = lv === "ALL" ? GRAMMAR_DATA : GRAMMAR_DATA.filter((g) => g.level === lv);
    const ext =
      lv === "ALL"
        ? LEVELS.flatMap((L) => grammarByLevel[L] || [])
        : grammarByLevel[lv] || [];
    return base.concat(ext);
  }

  async function refreshGrammar(resetPage = true) {
    const grid = document.getElementById("grammarGrid");
    const deepEl = document.getElementById("grammarDeep");
    const countEl = document.getElementById("grammarCount");
    const moreBtn = document.getElementById("grammarMoreBtn");
    if (!grid || !deepEl) return;
    if (resetPage) grammarShown = GRAMMAR_PAGE;

    const q = grammarQuery.trim().toLowerCase();

    if (grammarMode === "deep") {
      grid.style.display = "none";
      if (moreBtn) moreBtn.style.display = "none";
      deepEl.style.display = "block";
      try {
        if (!grammarDeepData) grammarDeepData = await fetchJSON("./data/grammar_deep.json");
      } catch (e) {
        deepEl.innerHTML = '<div class="card" style="color:var(--text-muted);">離線狀態下未能讀取深化專題資料。</div>';
        return;
      }
      const list = (grammarDeepData || []).filter((d) => {
        if (grammarLevel !== "ALL" && d.level !== grammarLevel) return false;
        if (!q) return true;
        const hay = [
          d.title, d.intro, ...(d.goals || []),
          ...(d.secs || []).flatMap((s) => [s.t, s.b, ...(s.ex || []).map((x) => x.join(" "))])
        ].join(" ").toLowerCase();
        return hay.includes(q);
      });
      if (countEl) countEl.textContent = `共 ${list.length} 篇深化專題`;
      const gStripInfo = document.getElementById("grammarStripInfo");
      if (gStripInfo) gStripInfo.textContent = `${grammarLevel === "ALL" ? "全部等級" : grammarLevel} · 深化專題 ${list.length} 篇`;
      if (!list.length) {
        deepEl.innerHTML = '<div class="card" style="color:var(--text-muted); text-align:center;">此等級或關鍵字下暫無相符的深化專題（專題主要涵蓋 N2–N1 易混淆句型）。</div>';
        return;
      }
      deepEl.innerHTML = list
        .map((d) => {
          const secsHtml = (d.secs || [])
            .map((s) => {
              const tbl =
                Array.isArray(s.tb) && s.tb.length
                  ? `<table><thead><tr>${(s.h || []).map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${s.tb
                      .map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`)
                      .join("")}</tbody></table>`
                  : "";
              const exs = (s.ex || [])
                .map(
                  (ex) =>
                    `<div class="ex-block"><div class="ex-jp">${renderRuby(ex[0])}<button type="button" class="ex-speak" data-speak="${esc(stripRuby(ex[0]))}" title="朗讀">🔊</button></div>` +
                    `<div class="ex-zh">${esc(ex[1] || "")}${ex[2] ? ` <span style="opacity:0.8">（${esc(ex[2])}）</span>` : ""}</div></div>`
                )
                .join("");
              return `<div style="margin-top:12px;"><h4 style="margin:0 0 4px; font-size:15px;">${esc(s.t)}</h4><p style="margin:0 0 6px; font-size:13px; color:var(--text-muted);">${esc(s.b)}</p>${tbl}${exs}</div>`;
            })
            .join("");
          return `<details><summary><span class="jlpt-badge jlpt-${esc(d.level)}" style="margin-right:8px;">${esc(d.level)}</span>${esc(d.title)}</summary><p style="margin:8px 0 4px; font-size:13px; color:var(--text-muted);">${esc(d.intro)}</p>${secsHtml}</details>`;
        })
        .join("");
      return;
    }

    deepEl.style.display = "none";
    grid.style.display = "";
    try {
      await ensureGrammar(grammarLevel);
    } catch (e) {
      showToast("離線狀態下部分文法庫未能載入，現顯示內建句型。");
    }

    const all = getCombinedGrammar(grammarLevel);
    grammarFiltered = all.filter((g) => {
      if (!q) return true;
      const exStr = Array.isArray(g.ex)
        ? g.ex.map((x) => x.join(" ")).join(" ")
        : `${g.exJp || ""} ${g.exZh || ""} ${g.exRomaji || ""}`;
      const aliasStr = Array.isArray(g.alias) ? g.alias.join(" ") : "";
      return (
        (g.pattern && g.pattern.toLowerCase().includes(q)) ||
        (g.form && g.form.toLowerCase().includes(q)) ||
        (g.meaning && g.meaning.toLowerCase().includes(q)) ||
        (g.exp && g.exp.toLowerCase().includes(q)) ||
        aliasStr.toLowerCase().includes(q) ||
        exStr.toLowerCase().includes(q)
      );
    });

    renderGrammarSlice(grid, countEl, moreBtn);
  }

  function renderGrammarSlice(grid, countEl, moreBtn) {
    const total = grammarFiltered.length;
    const slice = grammarFiltered.slice(0, grammarShown);
    const masSet = new Set(state.masteredGrammar);

    if (countEl) {
      countEl.textContent =
        total > slice.length
          ? `共 ${total.toLocaleString()} 條句型（顯示前 ${slice.length.toLocaleString()} 條）`
          : `共 ${total.toLocaleString()} 條句型`;
    }
    const gStripInfo = document.getElementById("grammarStripInfo");
    if (gStripInfo) {
      const lvTxt = grammarLevel === "ALL" ? "全部等級" : grammarLevel;
      gStripInfo.textContent = `${lvTxt} · 共 ${total.toLocaleString()} 條句型`;
    }

    if (!total) {
      grid.innerHTML = '<div class="card" style="grid-column:1/-1; color:var(--text-muted); text-align:center;">找不到相符的文法句型。</div>';
      if (moreBtn) moreBtn.style.display = "none";
      return;
    }

    grid.innerHTML = slice
      .map((g) => {
        const isMas = masSet.has(g.id);
        const examples = Array.isArray(g.ex) && g.ex.length
          ? g.ex.map((x) => ({ jp: x[0], zh: x[1] || "", romaji: "" }))
          : g.exJp
          ? [{ jp: g.exJp, zh: g.exZh || "", romaji: g.exRomaji || "" }]
          : [];
        const firstSpeak = examples.length ? stripRuby(examples[0].jp) : g.pattern.replace(/[〜~～]/g, "");
        const exHtml = examples
          .map(
            (ex) => `
            <div class="grammar-example">
              <div class="grammar-ex-jp">${renderRubyHighlight(ex.jp, g.pattern)} <button type="button" class="ex-speak" data-speak="${esc(stripRuby(ex.jp))}" title="朗讀例句">🔊</button></div>
              ${ex.romaji ? `<div style="color:var(--text-muted); font-size:12px;">${esc(ex.romaji)}</div>` : ""}
              <div>${esc(ex.zh)}</div>
            </div>`
          )
          .join("");
        const mistHtml =
          Array.isArray(g.mist) && g.mist.length
            ? g.mist.map((m) => `<div class="grammar-mist">⚠ 注意：${esc(m)}</div>`).join("")
            : "";

        return `
          <article class="grammar-card ${isMas ? "mastered" : ""}" data-gid="${esc(g.id)}">
            <div style="display:flex; flex-direction:column; gap:8px;">
              <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                <div class="grammar-pattern">${esc(g.pattern)}</div>
                <span class="jlpt-badge jlpt-${esc(g.level)}">${esc(g.level)}</span>
              </div>
              ${g.form ? `<div><span class="grammar-form">接續：${esc(g.form)}</span></div>` : ""}
              <div style="font-weight:700; font-size:15px;">${esc(g.meaning)}</div>
              ${g.exp ? `<div class="grammar-exp">${esc(g.exp)}</div>` : ""}
              ${mistHtml}
              ${patternFormNote(g.pattern) ? `<div class="grammar-formnote">💡 點解例子入面個樣唔同？${esc(patternFormNote(g.pattern))}</div>` : ""}
              ${exHtml}
            </div>
            <div class="vocab-actions">
              <button type="button" class="icon-btn" data-speak="${esc(firstSpeak)}">🔊 讀例句</button>
              <button type="button" class="icon-btn ${state.srs && state.srs[`grammar:${g.id}`] ? "learned" : ""}" data-srs-grammar="${esc(g.id)}">${state.srs && state.srs[`grammar:${g.id}`] ? "✓ 已入複習" : "＋ 複習"}</button>
              <button type="button" class="icon-btn ${isMas ? "learned" : ""}" data-master-grammar="${esc(g.id)}">${isMas ? "✓ 已掌握" : "標記掌握"}</button>
            </div>
          </article>`;
      })
      .join("");

    if (moreBtn) {
      if (grammarShown < total) {
        moreBtn.style.display = "inline-flex";
        moreBtn.textContent = `顯示更多（剩餘 ${total - grammarShown} 條）`;
      } else {
        moreBtn.style.display = "none";
      }
    }
  }

  document.getElementById("grammarLevels")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-glevel]");
    if (!btn) return;
    grammarLevel = btn.dataset.glevel;
    document.querySelectorAll("#grammarLevels [data-glevel]").forEach((b) => b.classList.toggle("active", b === btn));
    refreshGrammar(true);
  });
  document.getElementById("grammarModeSwitch")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-gmode]");
    if (!btn) return;
    grammarMode = btn.dataset.gmode;
    document.querySelectorAll("#grammarModeSwitch [data-gmode]").forEach((b) => b.classList.toggle("active", b === btn));
    refreshGrammar(true);
  });
  document.getElementById("grammarSearch")?.addEventListener(
    "input",
    debounce((e) => {
      grammarQuery = e.target.value;
      refreshGrammar(true);
    }, 150)
  );
  document.getElementById("grammarMoreBtn")?.addEventListener("click", () => {
    grammarShown += GRAMMAR_PAGE;
    renderGrammarSlice(
      document.getElementById("grammarGrid"),
      document.getElementById("grammarCount"),
      document.getElementById("grammarMoreBtn")
    );
  });
  document.getElementById("grammarGrid")?.addEventListener("click", (e) => {
    const srsBtn = e.target.closest("[data-srs-grammar]");
    if (srsBtn) {
      const id = srsBtn.dataset.srsGrammar;
      const g = grammarFiltered.find((x) => x.id === id);
      if (!g) return;
      const exSample = Array.isArray(g.ex) && g.ex.length ? `${stripRuby(g.ex[0][0])}（${g.ex[0][1] || ""}）` : "";
      const added = toggleSrsEntry(`grammar:${id}`, {
        kind: "grammar",
        badge: `文法・${g.level}`,
        q: g.pattern,
        sub: g.form ? `接續：${g.form}` : "",
        a: g.meaning + (exSample ? ` — 例：${exSample}` : ""),
        speak: Array.isArray(g.ex) && g.ex.length ? stripRuby(g.ex[0][0]) : g.pattern.replace(/[〜~～]/g, "")
      });
      srsBtn.classList.toggle("learned", added);
      srsBtn.textContent = added ? "✓ 已入複習" : "＋ 複習";
      showToast(added ? "已加入今日複習隊列" : "已從複習隊列移除");
      return;
    }
    const mBtn = e.target.closest("[data-master-grammar]");
    if (!mBtn) return;
    const id = mBtn.dataset.masterGrammar;
    const idx = state.masteredGrammar.indexOf(id);
    const nowMas = idx < 0;
    if (nowMas) state.masteredGrammar.push(id);
    else state.masteredGrammar.splice(idx, 1);
    mBtn.classList.toggle("learned", nowMas);
    mBtn.textContent = nowMas ? "✓ 已掌握" : "標記掌握";
    mBtn.closest(".grammar-card")?.classList.toggle("mastered", nowMas);
    saveState();
  });

  // ---- TAB 4: VERB CONJUGATION ----
  const VERB_FORM_LABELS = [
    ["dictionary", "辭書形（原形）"],
    ["masu", "ます形（禮貌現在）"],
    ["mashita", "ました形（禮貌過去）"],
    ["masen", "ません形（禮貌否定）"],
    ["masendeshita", "ませんでした（過去否定）"],
    ["nai", "ない形（普通否定）"],
    ["nakatta", "なかった形（過去否定）"],
    ["te", "て形（連接／請求）"],
    ["ta", "た形（普通過去）"],
    ["potential", "可能形（能夠…）"],
    ["passive", "受身形（被動）"],
    ["causative", "使役形（讓／叫…）"],
    ["causativePassive", "使役受身形（被迫…）"],
    ["volitional", "意向形（…吧／打算）"],
    ["imperative", "命令形"],
    ["conditionalBa", "ば形（假定條件）"],
    ["conditionalTara", "たら形（假定／之後）"],
    ["tai", "たい形（想做…）"],
    ["teiru", "ている形（進行／狀態）"],
    ["teoku", "ておく形（預先做…）"],
    ["temiru", "てみる形（試下做…）"],
    ["teshimau", "てしまう形（做完／遺憾）"]
  ];
  // 每變化形框架例句：用該形實際字串造句，附廣東話用法說明。
  const VERB_EXAMPLE_TEMPLATES = {
    dictionary: ["明日、{f}つもりです。", "辭書形＋つもり：打算做…"],
    masu: ["毎日{f}。", "ます形：禮貌現在／習慣"],
    mashita: ["昨日{f}。", "ました形：禮貌過去"],
    masen: ["今日は{f}。", "ません形：禮貌否定"],
    masendeshita: ["昨日は{f}。", "ませんでした：禮貌過去否定"],
    nai: ["今日は{f}。", "ない形：普通否定"],
    nakatta: ["昨日は{f}。", "なかった形：普通過去否定"],
    te: ["{f}ください。", "て形＋ください：請…"],
    ta: ["もう{f}。", "た形：普通過去／已經做咗"],
    potential: ["私は{f}。", "可能形：能夠…"],
    passive: ["私は{f}。", "受身形：被…"],
    causative: ["先生は学生に{f}。", "使役形：讓／叫人做…"],
    causativePassive: ["私は{f}。", "使役受身形：被迫…"],
    volitional: ["一緒に{f}。", "意向形：…吧／一齊做"],
    imperative: ["「{f}！」", "命令形：強烈命令，日常少用"],
    conditionalBa: ["{f}、連絡してください。", "ば形：如果…就…"],
    conditionalTara: ["{f}、連絡してください。", "たら形：如果／做完之後…"],
    tai: ["私は{f}です。", "たい形：想做…"],
    teiru: ["今、{f}。", "ている形：進行中／狀態"],
    teoku: ["前に{f}。", "ておく形：預先做…"],
    temiru: ["一度{f}。", "てみる形：試下做…"],
    teshimau: ["もう{f}。", "てしまう形：做完／遺憾"]
  };
  let verbExamplesData = null;

  const VERB_GROUP_MAP = {
    godan: "五段動詞 (I類)",
    ichidan: "一段動詞 (II類)",
    suru: "サ行變格 (III類)",
    kuru: "カ行變格 (III類)"
  };
  const VERB_TRANS_MAP = {
    transitive: "他動詞",
    intransitive: "自動詞",
    both: "自他同形"
  };

  let verbsData = null;
  let verbLevel = "ALL";
  let verbQuery = "";
  let selectedVerbId = null;

  // 動詞列表下拉選單：預設收起（入頁直接見到變化表）；撳標題列開合，撳一個動詞自動收起。
  // 搜尋有字嗰陣展開顯示結果，清除搜尋後返去收起。
  let verbListOpen = false;

  // 動詞列表下拉標題：顯示而家揀咗邊個動詞（原形 · 讀音 · 級別 — 中文意思頭一段），開合狀態跟 panel。
  function updateVerbToggle() {
    const dropdown = document.getElementById("verbDropdown");
    const btn = document.getElementById("verbToggle");
    const panel = document.getElementById("verbPanel");
    if (!btn) return;
    const v = (verbsData || []).find((x) => x.id === selectedVerbId) || null;
    const arrow = verbListOpen ? "▾" : "▸";
    btn.textContent = v
      ? `${arrow} ${v.dict} · ${v.reading} · ${v.level}${v.m ? " — " + v.m.split("；")[0] : ""}`
      : `${arrow} 動詞`;
    btn.setAttribute("aria-expanded", verbListOpen ? "true" : "false");
    if (dropdown) dropdown.classList.toggle("open", verbListOpen);
    if (panel) panel.hidden = !verbListOpen;
  }

  async function refreshVerbs() {
    const listEl = document.getElementById("verbList");
    const detailEl = document.getElementById("verbDetail");
    if (!listEl || !detailEl) return;

    try {
      if (!verbsData) verbsData = await fetchJSON("./data/verbs.json");
      if (!verbExamplesData) {
        try { verbExamplesData = await fetchJSON("./data/verb-examples.json"); }
        catch (e) { verbExamplesData = {}; }
      }
    } catch (e) {
      listEl.innerHTML = '<div class="card" style="color:var(--text-muted);">未能載入動詞變化資料。</div>';
      detailEl.innerHTML = "";
      return;
    }

    const q = verbQuery.trim().toLowerCase();
    const filtered = (verbsData || []).filter((v) => {
      if (verbLevel !== "ALL" && v.level !== verbLevel) return false;
      if (!q) return true;
      if (
        v.dict.toLowerCase().includes(q) ||
        v.reading.toLowerCase().includes(q) ||
        (v.m && v.m.toLowerCase().includes(q))
      ) {
        return true;
      }
      return Object.values(v.forms || {}).some((f) => f && f.toLowerCase().includes(q));
    });

    if (!filtered.length) {
      const lvlLabel = verbLevel === "ALL" ? "全部等級" : esc(verbLevel);
      listEl.innerHTML = `<div class="card" style="color:var(--text-muted);">找不到相符的動詞（目前篩選：${lvlLabel}）。</div>`;
      detailEl.innerHTML =
        verbLevel !== "ALL"
          ? `<div style="color:var(--text-muted); text-align:center; padding:24px;">而家只係睇緊 ${lvlLabel}，試下轉「全部等級」或者改搜尋字詞。</div>`
          : '<div style="color:var(--text-muted); text-align:center; padding:24px;">請嘗試其他搜尋字詞。</div>';
      updateVerbToggle();
      return;
    }

    if (!selectedVerbId || !filtered.some((v) => v.id === selectedVerbId)) {
      selectedVerbId = filtered[0].id;
    }

    listEl.innerHTML = filtered
      .map(
        (v) => `
        <button type="button" class="verb-item ${v.id === selectedVerbId ? "active" : ""}" data-verb-id="${esc(v.id)}">
          <span class="jlpt-badge jlpt-${esc(v.level)}" style="margin-right:6px;">${esc(v.level)}</span>
          <strong>${esc(v.dict)}</strong>
          <small>（${esc(v.reading)}）${v.m ? "・" + esc(v.m.split("；")[0]) : ""}</small>
        </button>`
      )
      .join("");

    renderVerbDetail(filtered.find((v) => v.id === selectedVerbId) || filtered[0]);
    updateVerbToggle();
  }

  function renderVerbDetail(v) {
    const detailEl = document.getElementById("verbDetail");
    if (!detailEl || !v) return;
    const grp = VERB_GROUP_MAP[v.group] || v.group || "";
    const tr = VERB_TRANS_MAP[v.trans] || v.trans || "";
    const formsHtml = VERB_FORM_LABELS.filter(([k]) => v.forms && v.forms[k])
      .map(([k, label]) => {
        const val = v.forms[k];
        const rd = v.rd && v.rd[k] && v.rd[k] !== val ? v.rd[k] : "";
        const tpl = VERB_EXAMPLE_TEMPLATES[k];
        const exJp = tpl ? tpl[0].replace("{f}", val) : "";
        return `
          <button type="button" class="verb-form" data-speak="${esc(exJp || val)}" title="點擊朗讀例句">
            <span>${esc(label)} 🔊</span>
            <b>${esc(val)}</b>
            ${rd ? `<em>${esc(rd)}</em>` : ""}
            ${exJp ? `<span class="verb-ex">${esc(exJp)}</span><em>${esc(tpl[1])}</em>` : ""}
          </button>`;
      })
      .join("");

    detailEl.innerHTML = `
      <div class="split-collapsed-bar">
        <div style="display:flex; align-items:center; gap:8px; min-width:0;">
          <strong style="font-family:var(--font-jp); font-size:20px; color:var(--primary);">${esc(v.dict)}</strong>
          <span style="font-size:13px; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(v.reading)}${v.m ? " · " + esc(v.m.split("；")[0]) : ""}</span>
        </div>
        <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
          <button type="button" class="strip-btn" data-speak="${esc(v.dict)}">🔊</button>
          <button type="button" class="split-collapse-btn" data-split-toggle="verbDetail" data-expand="1">展開 ▼</button>
        </div>
      </div>
      <div class="verb-detail-full">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap; padding-bottom:12px; border-bottom:1px solid var(--border);">
          <div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span style="font-family:var(--font-jp); font-size:28px; font-weight:800;">${esc(v.dict)}</span>
              <span style="font-family:var(--font-jp); font-size:16px; color:var(--primary); font-weight:700;">${esc(v.reading)}</span>
              <span class="jlpt-badge jlpt-${esc(v.level)}">${esc(v.level)}</span>
            </div>
            <div style="margin-top:4px; font-size:13px; color:var(--text-muted);">
              ${grp ? `<span class="pos-tag" style="margin-left:0; margin-right:6px;">${esc(grp)}</span>` : ""}
              ${tr ? `<span class="pos-tag" style="margin-left:0;">${esc(tr)}</span>` : ""}
            </div>
            ${v.m ? `<div style="margin-top:8px; font-size:15px; font-weight:600;">${esc(v.m)}</div>` : ""}
          </div>
          <div style="display:flex; align-items:center; gap:6px;">
            <button type="button" class="btn btn-primary" data-speak="${esc(v.dict)}">🔊 朗讀原形</button>
            <button type="button" class="split-collapse-btn" data-split-toggle="verbDetail" data-expand="0">收起 ▲</button>
          </div>
        </div>
        <div class="verb-forms">${formsHtml}</div>
        ${(() => {
          const exs = (verbExamplesData && verbExamplesData[v.id]) || [];
          if (!exs.length) return "";
          return `<div class="verb-examples"><h3>例句</h3><div class="ex-block">${exs.map((ex) =>
            `<div class="ex-jp">${renderRuby(ex[0])}<button type="button" class="ex-speak" data-speak="${esc(stripRuby(ex[0]))}" title="朗讀例句">🔊</button></div>` +
            (ex[1] ? `<div class="ex-zh">${esc(ex[1])}</div>` : "")
          ).join("")}</div></div>`;
        })()}
      </div>
    `;
  }

  document.getElementById("verbLevels")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-vlevel]");
    if (!btn) return;
    verbLevel = btn.dataset.vlevel;
    document.querySelectorAll("#verbLevels [data-vlevel]").forEach((b) => b.classList.toggle("active", b === btn));
    refreshVerbs();
  });
  document.getElementById("verbSearch")?.addEventListener(
    "input",
    debounce((e) => {
      verbQuery = e.target.value;
      // 搜尋嗰陣展開下拉顯示結果；清除搜尋後返去收起。
      verbListOpen = verbQuery.trim() !== "";
      refreshVerbs();
    }, 120)
  );
  document.getElementById("verbToggle")?.addEventListener("click", () => {
    verbListOpen = !verbListOpen;
    updateVerbToggle();
  });
  document.getElementById("verbList")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-verb-id]");
    if (!btn) return;
    selectedVerbId = btn.dataset.verbId;
    document.querySelectorAll("#verbList [data-verb-id]").forEach((b) => b.classList.toggle("active", b === btn));
    const v = (verbsData || []).find((x) => x.id === selectedVerbId);
    if (v) {
      speakJP(v.dict);
      renderVerbDetail(v);
      // 主列表撳一個動詞即顯示變化表並自動收起下拉。
      verbListOpen = false;
      updateVerbToggle();
    }
  });

  // ---- TAB 5: KANJI ----
  let kanjiData = null;
  let kanjiLevel = "ALL";
  let kanjiQuery = "";
  let selectedKanjiChar = null;

  function ensureKanjiDetailBox() {
    let box = document.getElementById("kanjiDetailBox");
    if (!box) {
      const grid = document.getElementById("kanjiGrid");
      if (!grid || !grid.parentNode) return null;
      box = document.createElement("div");
      box.id = "kanjiDetailBox";
      box.className = "card";
      box.style.marginBottom = "14px";
      grid.parentNode.insertBefore(box, grid);
    }
    return box;
  }

  const KANJI_PAGE = 240;
  let kanjiFiltered = [];
  let kanjiShown = KANJI_PAGE;

  async function refreshKanji(resetPage = true) {
    const grid = document.getElementById("kanjiGrid");
    const countEl = document.getElementById("kanjiCount");
    const moreBtn = document.getElementById("kanjiMoreBtn");
    if (!grid) return;
    if (resetPage) kanjiShown = KANJI_PAGE;
    try {
      if (!kanjiData) kanjiData = await fetchJSON("./data/kanji.json");
    } catch (e) {
      grid.innerHTML = '<div class="card" style="grid-column:1/-1; color:var(--text-muted);">未能載入漢字資料。</div>';
      return;
    }

    const q = kanjiQuery.trim().toLowerCase();
    kanjiFiltered = (kanjiData || []).filter((k) => {
      if (kanjiLevel !== "ALL" && k.lvl !== kanjiLevel) return false;
      if (!q) return true;
      return (
        k.c.includes(q) ||
        (k.m && k.m.toLowerCase().includes(q)) ||
        (k.rad && k.rad.includes(q)) ||
        (k.on || []).some((r) => r.toLowerCase().includes(q)) ||
        (k.kun || []).some((r) => r.toLowerCase().includes(q)) ||
        (k.ex || []).some((w) => w.some((s) => s && s.toLowerCase().includes(q)))
      );
    });

    const detailBox = ensureKanjiDetailBox();
    const masCount = (state.masteredKanji || []).length;
    if (countEl) {
      countEl.textContent = `顯示 ${Math.min(kanjiShown, kanjiFiltered.length).toLocaleString()} / ${kanjiFiltered.length.toLocaleString()} 字（已掌握 ${masCount}）`;
    }

    if (!kanjiFiltered.length) {
      if (detailBox) detailBox.style.display = "none";
      if (moreBtn) moreBtn.style.display = "none";
      grid.innerHTML = '<div class="card" style="grid-column:1/-1; color:var(--text-muted); text-align:center;">找不到相符的漢字。</div>';
      return;
    }

    if (!selectedKanjiChar || !kanjiFiltered.some((k) => k.c === selectedKanjiChar)) {
      selectedKanjiChar = kanjiFiltered[0].c;
    }

    const slice = kanjiFiltered.slice(0, kanjiShown);
    const masSet = new Set(state.masteredKanji || []);
    grid.innerHTML = slice
      .map((k) => {
        const isSel = k.c === selectedKanjiChar;
        const isMas = masSet.has(k.c);
        return `
          <button type="button" class="kanji-cell" data-kanji-ch="${esc(k.c)}" style="${isSel ? "border-color:var(--primary); background:var(--primary-soft);" : ""}">
            ${isMas ? '<span class="s">✓</span>' : ""}
            <span class="k">${esc(k.c)}</span>
            <span class="m">${esc(k.m)}</span>
          </button>`;
      })
      .join("");

    if (moreBtn) {
      if (kanjiShown < kanjiFiltered.length) {
        moreBtn.style.display = "inline-flex";
        moreBtn.textContent = `顯示更多漢字（剩餘 ${(kanjiFiltered.length - kanjiShown).toLocaleString()} 字）`;
      } else {
        moreBtn.style.display = "none";
      }
    }

    renderKanjiDetail(kanjiFiltered.find((k) => k.c === selectedKanjiChar) || kanjiFiltered[0]);
  }

  function renderKanjiDetail(k) {
    const box = ensureKanjiDetailBox();
    if (!box || !k) return;
    box.style.display = "block";
    const isMas = (state.masteredKanji || []).includes(k.c);
    const onStr = (k.on || []).length ? k.on.join("、") : "—";
    const kunStr = (k.kun || []).length ? k.kun.join("、") : "—";
    const speakSample = (k.kun && k.kun[0] ? k.kun[0].replace(/[.\-]/g, "") : "") || k.c;
    const exHtml =
      Array.isArray(k.ex) && k.ex.length
        ? `<div style="margin-top:8px; display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
            <strong style="font-size:13px;">常用例詞：</strong>
            ${k.ex
              .map(
                (w) =>
                  `<button type="button" class="icon-btn" data-speak="${esc(w[0])}" title="點擊朗讀" style="font-size:12px; padding:3px 8px;">🔊 <span style="font-family:var(--font-jp); font-weight:700;">${esc(w[0])}</span>（${esc(w[1])}）${esc(w[2])}</button>`
              )
              .join("")}
          </div>`
        : "";

    box.innerHTML = `
      <div class="split-collapsed-bar">
        <div style="display:flex; align-items:center; gap:8px; min-width:0;">
          <strong style="font-family:var(--font-jp); font-size:24px; color:var(--primary); line-height:1;">${esc(k.c)}</strong>
          <span class="jlpt-badge jlpt-${esc(k.lvl)}">${esc(k.lvl)}</span>
          <span style="font-size:13px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(k.m)}</span>
        </div>
        <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
          <button type="button" class="strip-btn" data-speak="${esc(k.c)}">🔊</button>
          <button type="button" class="strip-btn" id="kanjiMiniStrokeBtn" data-kstroke="${esc(k.c)}">✍️</button>
          <button type="button" class="split-collapse-btn" data-split-toggle="kanjiDetailBox" data-expand="1">展開 ▼</button>
        </div>
      </div>
      <div class="kanji-detail-full">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:16px; flex-wrap:wrap;">
          <div style="display:flex; align-items:flex-start; gap:16px; flex:1; min-width:240px;">
            <div style="font-family:var(--font-jp); font-size:54px; font-weight:800; color:var(--primary); line-height:1; padding-top:2px;">${esc(k.c)}</div>
            <div style="flex:1;">
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <strong style="font-size:18px;">${esc(k.m)}</strong>
                <span class="jlpt-badge jlpt-${esc(k.lvl)}">${esc(k.lvl)}</span>
                ${k.st ? `<span class="pos-tag" style="margin-left:0;">${esc(k.st)} 畫</span>` : ""}
                ${k.rad ? `<span class="pos-tag" style="margin-left:0;">部首：${esc(k.rad)}</span>` : ""}
              </div>
              <div style="margin-top:6px; font-size:13px;"><strong>音讀：</strong><span style="font-family:var(--font-jp);">${esc(onStr)}</span></div>
              <div style="margin-top:2px; font-size:13px;"><strong>訓讀：</strong><span style="font-family:var(--font-jp);">${esc(kunStr)}</span></div>
              ${exHtml}
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <button type="button" class="btn btn-primary" data-speak="${esc(k.c)}">🔊 讀漢字</button>
            <button type="button" class="btn" id="kanjiStrokeBtn" data-kstroke="${esc(k.c)}">✍️ 筆順動畫</button>
            ${speakSample !== k.c ? `<button type="button" class="btn" data-speak="${esc(speakSample)}">🔊 訓讀示範</button>` : ""}
            <button type="button" class="btn ${state.srs && state.srs[`kanji:${k.c}`] ? "btn-success" : ""}" id="kanjiSrsToggleBtn" data-kchar="${esc(k.c)}">${state.srs && state.srs[`kanji:${k.c}`] ? "✓ 已入複習" : "＋ 加入複習"}</button>
            <button type="button" class="btn ${isMas ? "btn-success" : ""}" id="kanjiMasterToggleBtn" data-kchar="${esc(k.c)}">${isMas ? "✓ 已掌握" : "標記掌握"}</button>
            <button type="button" class="split-collapse-btn" data-split-toggle="kanjiDetailBox" data-expand="0">收起 ▲</button>
          </div>
        </div>
      </div>
    `;
  }

  document.getElementById("kanjiLevels")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-klevel]");
    if (!btn) return;
    kanjiLevel = btn.dataset.klevel;
    document.querySelectorAll("#kanjiLevels [data-klevel]").forEach((b) => b.classList.toggle("active", b === btn));
    refreshKanji(true);
  });
  document.getElementById("kanjiSearch")?.addEventListener(
    "input",
    debounce((e) => {
      kanjiQuery = e.target.value;
      refreshKanji(true);
    }, 120)
  );
  document.getElementById("kanjiMoreBtn")?.addEventListener("click", () => {
    kanjiShown += KANJI_PAGE;
    refreshKanji(false);
  });
  document.getElementById("kanjiGrid")?.addEventListener("click", (e) => {
    const cell = e.target.closest("[data-kanji-ch]");
    if (!cell) return;
    selectedKanjiChar = cell.dataset.kanjiCh;
    speakJP(selectedKanjiChar);
    document.querySelectorAll("#kanjiGrid .kanji-cell").forEach((b) => {
      const sel = b === cell;
      b.style.borderColor = sel ? "var(--primary)" : "";
      b.style.background = sel ? "var(--primary-soft)" : "";
    });
    const found = kanjiFiltered.find((k) => k.c === selectedKanjiChar);
    if (found) renderKanjiDetail(found);
  });
  document.getElementById("tab-kanji")?.addEventListener("click", (e) => {
    const strokeBtn = e.target.closest("#kanjiStrokeBtn, #kanjiMiniStrokeBtn");
    if (strokeBtn) {
      const k = (kanjiData || []).find((x) => x.c === strokeBtn.dataset.kstroke);
      if (k) openKanjiStrokeModal(k);
      return;
    }
    const srsBtn = e.target.closest("#kanjiSrsToggleBtn");
    if (srsBtn) {
      const ch = srsBtn.dataset.kchar;
      const k = (kanjiData || []).find((x) => x.c === ch);
      if (!k) return;
      const onStr = (k.on || []).join("、") || "—";
      const kunStr = (k.kun || []).join("、") || "—";
      const added = toggleSrsEntry(`kanji:${ch}`, {
        kind: "kanji",
        badge: `漢字・${k.lvl}`,
        q: k.c,
        sub: `音：${onStr} ｜ 訓：${kunStr}`,
        a: k.m,
        speak: k.c
      });
      srsBtn.classList.toggle("btn-success", added);
      srsBtn.textContent = added ? "✓ 已入複習" : "＋ 加入複習";
      showToast(added ? "已加入今日複習隊列" : "已從複習隊列移除");
      return;
    }
    const btn = e.target.closest("#kanjiMasterToggleBtn");
    if (!btn) return;
    const ch = btn.dataset.kchar;
    state.masteredKanji = state.masteredKanji || [];
    const idx = state.masteredKanji.indexOf(ch);
    if (idx >= 0) state.masteredKanji.splice(idx, 1);
    else state.masteredKanji.push(ch);
    saveState();
    refreshKanji(false);
  });

  // ---- TAB 6: TOPIC BOOKS ----
  let booksCatalog = null;
  let booksQuery = "";
  let booksLevelFilter = ""; // "" = 全部, otherwise one of N5..N1
  // 教材冊分組手風琴：同一時間只開一組，存開住嗰組嘅名（null = 全部收起），
  // localStorage key "booksOpenGroup"。undefined = 未決定（未讀過儲存）。
  // 舊版存收起組嘅集合（"booksCollapsedGroups"）；第一次讀到舊 key 會遷移一次：
  // 開住嗰組 = 書單順序入面第一個唔收起嘅組，之後用新 key 儲存，舊 key 清走。
  let booksOpenGroup = undefined;
  function readBooksOpenGroup(groups) {
    if (booksOpenGroup !== undefined) return booksOpenGroup;
    // 注意：「無 key」同「key 係 null（全部收起）」係兩回事——getItem 回傳 null
    // 時唔可以直接 JSON.parse，否則預設狀態會被誤當成全部收起。
    const raw = localStorage.getItem("booksOpenGroup");
    if (raw !== null) {
      try {
        const saved = JSON.parse(raw);
        if (typeof saved === "string" || saved === null) {
          booksOpenGroup = saved;
          return booksOpenGroup;
        }
      } catch (e) {}
    }
    let open = groups.length ? groups[0] : null;
    try {
      const old = JSON.parse(localStorage.getItem("booksCollapsedGroups") || "null");
      if (Array.isArray(old)) {
        const collapsed = new Set(old.filter((g) => typeof g === "string"));
        const found = groups.find((g) => !collapsed.has(g));
        open = found === undefined ? null : found;
      }
    } catch (e) {}
    booksOpenGroup = open;
    try {
      localStorage.setItem("booksOpenGroup", JSON.stringify(open));
      localStorage.removeItem("booksCollapsedGroups");
    } catch (e) {}
    return booksOpenGroup;
  }

  // Effective collapsed set for this render: searching/filtering expands everything
  // so results stay visible; otherwise use the saved state, or the default.

  // ---- 教材冊發現區：hashtag / 文法主題 / 情境入門 ----
  // Hashtag definitions are derived from the catalog (title keywords / groups).
  // Every entry matches >= 1 real book (verified 2026-12-08 against 111 books).
  // match rules: titleIn = exact book title, titleKeys = title contains,
  // groups = catalog group, ids = book id. Any rule matching is enough.
  const BOOK_HASHTAGS = [
    {
      group: "想學乜",
      items: [
        { label: "#助詞", titleKeys: ["助詞"] },
        { label: "#文法", titleKeys: ["文法"] },
        { label: "#組句", titleKeys: ["組句", "句型", "句子結構"] },
        { label: "#五十音", titleKeys: ["五十音"], groups: ["五十音綜合詞彙"], ids: ["kana-hiragana", "kana-katakana"] },
        { label: "#發音", groups: ["發音與書寫"] },
        { label: "#生字", groups: ["分類生字"] },
        { label: "#漢字", titleKeys: ["漢字"], ids: ["kanji-readings"] },
        { label: "#閱讀", titleKeys: ["讀解", "對話", "聆聽"] },
        { label: "#練習", groups: ["閱讀與練習"] },
      ],
    },
    {
      group: "使用場合",
      items: [
        { label: "#生活", groups: ["生活口語"], titleKeys: ["生活"] },
        { label: "#口語", titleKeys: ["口語"] },
        { label: "#商業書寫", titleKeys: ["商業", "書寫"] },
        { label: "#場合比較", titleKeys: ["場合", "敬語", "書面"] },
        { label: "#交通", titleKeys: ["交通"] },
        { label: "#買賣", titleKeys: ["買賣", "購物"] },
        { label: "#租屋", titleKeys: ["租屋"] },
        { label: "#行政手續", titleKeys: ["行政手續"] },
      ],
    },
    {
      group: "文法主題",
      items: [
        { label: "詞性與基本句", titleIn: ["名詞", "副詞", "形容詞", "動詞", "肯定句", "否定句", "疑問句", "文節", "單字", "連體詞", "基礎句子結構"] },
        { label: "助詞・移動・時間", titleIn: ["助詞", "移動表現", "時間", "量詞", "過去", "助詞用法與場合"] },
        { label: "比較與動詞變化", titleIn: ["比較", "動詞變化", "相近句型", "進階文法比較", "動詞活用", "助動詞"] },
        { label: "口語・書面・敬語", titleIn: ["書面與口語", "敬語與平輩", "平語、敬語與使用場合", "短縮語與口語縮約"] },
      ],
    },
  ];

  // Scenario entry cards. Every target was verified against the catalog and
  // the topic files on 2026-12-08 (topic id + lesson id + lesson title + level).
  const BOOK_SCENARIOS = [
    { scene: "初次見面", topic: "spoken-introductions", lesson: "spoken-meeting-intro", title: "初次見面：介紹自己並追問", level: "N5" },
    { scene: "自我介紹", topic: "living-e887aae68891e4bb8be7b4b9", lesson: "introduce", title: "用日文講身份：我係日本人", level: "N5" },
    { scene: "交通", topic: "spoken-transport", lesson: "spoken-transport-delay", title: "電車延誤時通知對方", level: "N3" },
    { scene: "租屋", topic: "living-e7a79fe5b18b", lesson: "repair", title: "向管理公司報修：交代邊度漏水", level: "N4" },
    { scene: "買賣", topic: "spoken-shopping", lesson: "spoken-shopping-size", title: "買衫：尺寸、試身與婉拒", level: "N5" },
    { scene: "生病求助", topic: "spoken-help", lesson: "spoken-health-clinic", title: "睇醫生：講清症狀與時間", level: "N4" },
  ];

  // Active discovery hashtag label ("" = none). One active at a time; combined
  // with the level filter and the text search.
  let booksHashtag = "";

  function bookMatchesHashtag(b, def) {
    if (!b || !def) return false;
    if (def.titleIn && def.titleIn.includes(b.title)) return true;
    if (def.groups && def.groups.includes(b.group)) return true;
    if (def.ids && def.ids.includes(b.id)) return true;
    if (def.titleKeys && def.titleKeys.some((k) => (b.title || "").includes(k))) return true;
    return false;
  }

  function findHashtagDef(label) {
    for (const g of BOOK_HASHTAGS) {
      const found = g.items.find((it) => it.label === label);
      if (found) return found;
    }
    return null;
  }

  function hashtagHitCount(def) {
    return (booksCatalog || []).filter((b) => bookMatchesHashtag(b, def)).length;
  }

  // Discovery zone shown at the top of the books tab (above the level filter).
  function renderBooksDiscovery() {
    const rows = BOOK_HASHTAGS.map((g) => {
      const chips = g.items
        .map((it) => {
          const n = hashtagHitCount(it);
          const active = booksHashtag === it.label;
          return `<button type="button" class="hash-chip${active ? " active" : ""}" data-hashtag="${esc(it.label)}">${esc(it.label)} <span class="hash-chip-count">${n}</span></button>`;
        })
        .join("");
      return `<div class="discovery-row"><span class="discovery-label">${esc(g.group)}</span><div class="chip-row">${chips}</div></div>`;
    }).join("");
    const cards = BOOK_SCENARIOS.map(
      (sc) => `<button type="button" class="scenario-card" data-topic="${esc(sc.topic)}" data-lesson="${esc(sc.lesson)}">
        <span class="scenario-name">${esc(sc.scene)}</span>
        <span class="scenario-lesson">${esc(sc.title)}</span>
        <span class="scenario-meta">#${esc(sc.level)}</span>
      </button>`
    ).join("");
    return `<div class="discovery">
      <h3 class="discovery-title">搵教材</h3>
      <p class="discovery-desc">撳一個 hashtag 即篩書單，再撳取消；或者由生活情境開始。</p>
      ${rows}
      <div class="discovery-row"><span class="discovery-label">由生活情境開始</span><div class="scenario-grid">${cards}</div></div>
    </div>`;
  }
  // 文法課程地圖：將現有文法書按教科書編排（第一編–第六編 + 參考工具）排成學習路線。
  // 每章對應一本真實存在的書（book id 已於 2026-12-08 對 catalog 核實；書名、課數、級別全部由 catalog 讀取，唔寫死）。
  // 缺口：感動詞無獨立成書（連接詞書只講連接詞）；形容動詞無獨立成書（內容在「形容詞」第 1 課「い形容詞與な形容詞」）；
  // 「句子的成分」無同名書，以「基礎句子結構」（句子砌法教學）作最接近對應。
  const GRAMMAR_COURSE_MAP = [
    { part: "第一編", title: "句子・文節・單字", chapters: [
      { num: 1, book: "grammar-bunsetsu" },
      { num: 2, book: "grammar-words" },
      { num: 3, book: "structure-basics" },
    ]},
    { part: "第二編", title: "自立語", chapters: [
      { num: 4, book: "grammar-nouns" },
      { num: 5, book: "grammar-adverbs" },
      { num: 6, book: "grammar-rentaishi" },
      { num: 7, book: "grammar-conjunctions" },
    ]},
    { part: "第三編", title: "用言", chapters: [
      { num: 8, book: "grammar-verbs" },
      { num: 9, book: "grammar-conjugation" },
      { num: 10, book: "verb-guide" },
      { num: 11, book: "grammar-adjectives" },
    ]},
    { part: "第四編", title: "助詞", chapters: [
      { num: 12, book: "grammar-particles" },
      { num: 13, book: "particle-guide" },
    ]},
    { part: "第五編", title: "助動詞", chapters: [
      { num: 14, book: "grammar-auxiliary" },
    ]},
    { part: "第六編", title: "敬語", chapters: [
      { num: 15, book: "grammar-politeness" },
      { num: 16, book: "register-guide" },
    ]},
  ];
  // 參考工具：句型索引，唔入必修次序。
  const GRAMMAR_COURSE_REFS = ["grammar-reference", "grammar-systematic", "grammar-contrast", "grammar-advanced"];

  // 地圖摺疊狀態：同分組一樣係手風琴，一次只開一編，存開住嗰編嘅 key
  // （null = 全部收起），localStorage key "courseMapOpenPart"。undefined = 未決定。
  // 舊版存收起編嘅集合（"courseMapCollapsedParts"）；第一次讀到舊 key 會遷移一次：
  // 開住嗰編 = 順序入面第一個唔收起嘅編，之後用新 key 儲存，舊 key 清走。
  let courseMapOpenPart = undefined;
  function readCourseMapOpenPart() {
    if (courseMapOpenPart !== undefined) return courseMapOpenPart;
    // 注意：同上，「無 key」唔等於「key 係 null（全部收起）」。
    const raw = localStorage.getItem("courseMapOpenPart");
    if (raw !== null) {
      try {
        const saved = JSON.parse(raw);
        if (typeof saved === "string" || saved === null) {
          courseMapOpenPart = saved;
          return courseMapOpenPart;
        }
      } catch (e) {}
    }
    const keys = courseMapPartKeys();
    let open = keys.length ? keys[0] : null;
    try {
      const old = JSON.parse(localStorage.getItem("courseMapCollapsedParts") || "null");
      if (Array.isArray(old)) {
        const collapsed = new Set(old.filter((k) => typeof k === "string"));
        const found = keys.find((k) => !collapsed.has(k));
        open = found === undefined ? null : found;
      }
    } catch (e) {}
    courseMapOpenPart = open;
    try {
      localStorage.setItem("courseMapOpenPart", JSON.stringify(open));
      localStorage.removeItem("courseMapCollapsedParts");
    } catch (e) {}
    return courseMapOpenPart;
  }
  function courseMapPartKeys() {
    return [...GRAMMAR_COURSE_MAP.map((p) => p.part), "參考工具"];
  }
  function effectiveCollapsedCourseParts(searching) {
    // 篩選/搜尋嗰陣全部展開，等有結果嘅編唔會俾手風琴收起；否則只開記住嗰一編。
    if (searching) return new Set();
    const open = readCourseMapOpenPart();
    return new Set(courseMapPartKeys().filter((k) => k !== open));
  }

  // 章節進度標記（跟書單同一寫法）：✓ 已讀 n/N 項，否則 N 項。
  function courseReadMark(b) {
    const readIds = state.readLessons && Array.isArray(state.readLessons[b.id]) ? state.readLessons[b.id] : [];
    return readIds.length > 0
      ? `<small>✓ 已讀 ${readIds.length}/${esc(b.count)} 項</small>`
      : `<small>${esc(b.count)} 項</small>`;
  }
  function courseBadge(b) {
    return bookLevels(b).length < LEVEL_ORDER.length
      ? `<span class="level-badge">${esc(b.levels || "全年級")}</span>`
      : "";
  }
  function courseRowHtml(b, numHtml) {
    return `<a class="course-row" href="#topic=${encodeURIComponent(b.id)}" data-book-id="${esc(b.id)}">${numHtml}<span>${esc(b.title)}</span>${courseBadge(b)}${courseReadMark(b)}</a>`;
  }

  // 地圖跟住篩選：只顯示而家篩出嚟嘅書單入面嘅章；一編無章顯示就成編隱藏。
  // visibleIds = 目前篩選後書單嘅 book id 集合。
  function renderCourseMap(visibleIds, searching) {
    const byId = new Map((booksCatalog || []).map((b) => [b.id, b]));
    const collapsed = effectiveCollapsedCourseParts(searching);
    const partHtml = (key, heading, chapters, isRef) => {
      const visible = chapters.filter((ch) => {
        const b = byId.get(ch.book);
        return b && visibleIds.has(b.id);
      });
      if (!visible.length) return "";
      const rows = visible
        .map((ch) => {
          const b = byId.get(ch.book);
          return courseRowHtml(b, isRef ? `<span class="course-num ref">參</span>` : `<span class="course-num">${esc(ch.num)}</span>`);
        })
        .join("");
      const isCollapsed = collapsed.has(key);
      // 編進度：已讀課數 / 該編全部課數（只計而家可見嘅章）。
      const totals = visible.reduce(
        (acc, ch) => {
          const b = byId.get(ch.book);
          acc.total += Number(b.count) || 0;
          acc.read += bookReadCount(b.id);
          return acc;
        },
        { total: 0, read: 0 }
      );
      const progress = totals.total ? ` · 已讀 ${totals.read}/${totals.total} 課` : "";
      return `
          <div class="course-part${isCollapsed ? " collapsed" : ""}">
            <button type="button" class="course-part-toggle" data-part="${esc(key)}" aria-expanded="${isCollapsed ? "false" : "true"}">${isCollapsed ? "▸" : "▾"} ${esc(heading)} <span class="count-text">（${visible.length} 章${progress}）</span></button>
            <div class="course-chapters">${rows}</div>
          </div>`;
    };
    const parts = GRAMMAR_COURSE_MAP.map((p) =>
      partHtml(p.part, `${p.part} ${p.title}`, p.chapters, false)
    ).join("");
    const refs = partHtml(
      "參考工具",
      "參考工具（句型索引，唔入必修次序）",
      GRAMMAR_COURSE_REFS.map((book) => ({ book })),
      true
    );
    if (!parts && !refs) return "";
    return `<div class="course-map">
      <h3 class="course-map-title">文法課程地圖</h3>
      <p class="course-map-desc">按文法書編排嘅學習路線，撳一章即開嗰本書；參考工具係句型索引，隨時查閱。</p>
      ${parts}${refs}
    </div>`;
  }

  function effectiveCollapsedBookGroups(groups, searching) {
    // 篩選/搜尋嗰陣全部展開，結果唔會俾手風琴收起；否則只開記住嗰一組。
    if (searching) return new Set();
    const open = readBooksOpenGroup(groups);
    return new Set(groups.filter((g) => g !== open));
  }

  const LEVEL_ORDER = ["N5", "N4", "N3", "N2", "N1"];

  // catalog `levels` is a display string: "N5", "N5–N3", "N5–N1", or "全年級"
  // (the book has no level data — kana tables, pitch, reference guides).
  // Returns the levels the book covers; 全年級 covers every level.
  function bookLevels(b) {
    const s = (b && b.levels) || "";
    if (!s || s === "全年級") return LEVEL_ORDER.slice();
    if (LEVEL_ORDER.includes(s)) return [s];
    const parts = s.split("–");
    if (parts.length === 2) {
      const a = LEVEL_ORDER.indexOf(parts[0]);
      const c = LEVEL_ORDER.indexOf(parts[1]);
      if (a >= 0 && c >= a) return LEVEL_ORDER.slice(a, c + 1);
    }
    return LEVEL_ORDER.slice();
  }

  // Sort key: start of the book's level range (N5 first). 全年級 sorts first.
  function bookLevelStart(b) {
    return LEVEL_ORDER.indexOf(bookLevels(b)[0]);
  }

  async function refreshBooks() {
    const container = document.getElementById("booksList");
    if (!container) return;
    try {
      if (!booksCatalog) booksCatalog = await fetchJSON("./topics/catalog.json");
    } catch (e) {
      container.innerHTML =
        '<div class="card" style="color:var(--text-muted);">目前離線且尚未快取教材冊目錄。請連線後開啟一次，或前往「進度與離線設定」下載教材冊資料包。</div>';
      return;
    }

    const titleEl = document.getElementById("booksPanelTitle");
    if (titleEl) titleEl.textContent = `離線教材冊（${booksCatalog.length} 冊）`;
    renderBooksCatalog(container);
  }

  function renderBooksCatalog(container) {
    const q = booksQuery.trim().toLowerCase();
    const hashtagDef = booksHashtag ? findHashtagDef(booksHashtag) : null;
    const list = (booksCatalog || []).filter(
      (b) =>
        (!q || b.title.toLowerCase().includes(q) || (b.group && b.group.toLowerCase().includes(q))) &&
        (!booksLevelFilter || bookLevels(b).includes(booksLevelFilter)) &&
        (!hashtagDef || bookMatchesHashtag(b, hashtagDef))
    );
    const titleEl = document.getElementById("booksPanelTitle");
    if (titleEl) titleEl.textContent = `離線教材冊（${list.length} 冊）`;
    const groups = [];
    const byGroup = new Map();
    list.forEach((b) => {
      const g = b.group || "其他教材";
      if (!byGroup.has(g)) {
        byGroup.set(g, []);
        groups.push(g);
      }
      byGroup.get(g).push(b);
    });
    // Within each group, sort by level-range start (N5 first); stable sort
    // keeps catalog order for books with the same start level.
    byGroup.forEach((arr) => arr.sort((x, y) => bookLevelStart(x) - bookLevelStart(y)));

    const levelBtns = ["", ...LEVEL_ORDER]
      .map(
        (lv) =>
          `<button type="button" class="seg-btn${booksLevelFilter === lv ? " active" : ""}" data-level="${lv}">${
            lv === "" ? "全部" : lv
          }</button>`
      )
      .join("");
    const searchBar = `
      <div class="search-row" style="margin-bottom:8px;">
        <div class="segmented" id="booksLevelFilter" role="group" aria-label="程度篩選">${levelBtns}</div>
      </div>
      <div class="search-row" style="margin-bottom:8px;">
        <input class="input-box" id="booksSearchInput" type="search" value="${esc(booksQuery)}" placeholder="搜尋教材冊名稱或分類（共 ${list.length} 冊）..." />
      </div>`;

    const searching = Boolean(q || booksLevelFilter || booksHashtag);
    const collapsedGroups = effectiveCollapsedBookGroups(groups, searching);
    const groupsHtml = groups.length
      ? groups
          .map((g) => {
            const isCollapsed = collapsedGroups.has(g);
            return `
          <div class="book-group${isCollapsed ? " collapsed" : ""}">
            <button type="button" class="book-group-toggle" data-group="${esc(g)}" aria-expanded="${isCollapsed ? "false" : "true"}">${isCollapsed ? "▸" : "▾"} 📚 ${esc(g)} <span class="count-text">（${byGroup.get(g).length} 冊）</span></button>
            <div class="book-links">
              ${byGroup
                .get(g)
                .map((b) => {
                  const readIds =
                    state.readLessons && Array.isArray(state.readLessons[b.id]) ? state.readLessons[b.id] : [];
                  const readMark =
                    readIds.length > 0
                      ? `<small>✓ 已讀 ${readIds.length}/${esc(b.count)} 項</small>`
                      : `<small>${esc(b.count)} 項</small>`;
                  // The badge only discriminates when the book does NOT span all
                  // levels; N5–N1 / 全年級 books show no badge.
                  const badge =
                    bookLevels(b).length < LEVEL_ORDER.length
                      ? `<span class="level-badge">${esc(b.levels || "全年級")}</span>`
                      : "";
                  return `<a class="book-link" href="#topic=${encodeURIComponent(b.id)}" data-book-id="${esc(b.id)}">${esc(b.title)}${badge}${readMark}</a>`;
                })
                .join("")}
            </div>
          </div>`;
          })
          .join("")
      : '<div class="card" style="color:var(--text-muted); text-align:center;">找不到相符的教材冊。</div>';

    const visibleIds = new Set(list.map((b) => b.id));
    container.innerHTML = renderBooksDiscovery() + renderCourseMap(visibleIds, searching) + searchBar + groupsHtml;
    container.querySelectorAll("[data-hashtag]").forEach((btn) => {
      btn.addEventListener("click", () => {
        booksHashtag = booksHashtag === btn.dataset.hashtag ? "" : btn.dataset.hashtag;
        renderBooksCatalog(container);
      });
    });
    container.querySelectorAll(".scenario-card").forEach((btn) => {
      btn.addEventListener("click", () => {
        openBookInApp(btn.dataset.topic, btn.dataset.lesson);
      });
    });
    container.querySelectorAll(".book-group-toggle").forEach((btn) => {
      btn.addEventListener("click", () => {
        const g = btn.dataset.group;
        // 手風琴：撳已開嗰組就全部收起，撳其他組就只開嗰組。
        const next = readBooksOpenGroup(groups) === g ? null : g;
        booksOpenGroup = next;
        try {
          localStorage.setItem("booksOpenGroup", JSON.stringify(next));
        } catch (e) {}
        renderBooksCatalog(container);
      });
    });
    container.querySelectorAll(".course-part-toggle").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.part;
        // 手風琴：撳已開嗰編就全部收起，撳其他編就只開嗰編。
        const next = readCourseMapOpenPart() === key ? null : key;
        courseMapOpenPart = next;
        try {
          localStorage.setItem("courseMapOpenPart", JSON.stringify(next));
        } catch (e) {}
        renderBooksCatalog(container);
      });
    });
    container.querySelectorAll("#booksLevelFilter .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        booksLevelFilter = btn.dataset.level || "";
        renderBooksCatalog(container);
      });
    });
    container.querySelectorAll("[data-book-id]").forEach((a) => {
      a.addEventListener("click", (e) => {
        e.preventDefault();
        openBookInApp(a.dataset.bookId, null);
      });
    });
    const inp = document.getElementById("booksSearchInput");
    if (inp) {
      inp.addEventListener("input", (e) => {
        const pos = e.target.selectionStart;
        booksQuery = e.target.value;
        renderBooksCatalog(container);
        const nextInp = document.getElementById("booksSearchInput");
        if (nextInp) {
          nextInp.focus();
          try { nextInp.setSelectionRange(pos, pos); } catch (err) {}
        }
      });
    }
  }

  // ---- In-app topic reader (merged from topics/reader.js) ----
  // Lessons render inside the main app (same page, same header/nav) instead of
  // navigating to topics/reader.html. The standalone reader stays untouched as
  // a fallback/shareable view. Topic JSONs are fetched via fetchJSON (cached by
  // the service worker as packs), so the reader works offline. The catalog is
  // read dynamically, so new books appear automatically.
  let bookReaderTopic = null;
  let bookReaderLessons = [];
  let bookReaderIndex = -1;
  let bookReaderQuery = "";
  let bookReaderInstalled = null;
  let bookReaderAudio = null;
  let bookReaderExamples = [];
  let bookReaderQuestions = [];
  let bookReaderOpen = false;
  // Lesson-list pagination: 50 buttons per page (big books render one page at a time).
  let bookReaderPage = 0;
  // When true, renderBookLessonList jumps to the page holding the current lesson
  // (set when a lesson is opened; pager clicks and typing leave the page alone).
  let bookReaderSnapPage = false;
  // 課堂列表下拉選單：預設收起（開書直接見課文）；撳標題列開合，撳一課自動收起。
  // 書內搜尋有字嗰陣展開顯示結果，清除搜尋後返去收起。
  let bookReaderListOpen = false;
  const BOOK_READER_PAGE_SIZE = 50;
  // 「選教材」 quick-jump sheet state (search + pagination, like the main list).
  let bookPickerQuery = "";
  let bookPickerPage = 0;

  // Lesson-note classification, driven by real data (surveyed 2026-12-08):
  // - tip: starts with 留意 / 注意 / 提示 / 小心 / 記住 (131 lessons, 20 books)
  // - formula: contains ＋, <= 120 chars, no 。 (860 lessons, 37 books)
  // There is no section titled 句子結構 / 句型 / 公式 in the data, so the
  // formula pattern is read from the notes themselves, not section titles.
  function bookReaderNoteClass(note) {
    const text = String(note == null ? "" : note);
    if (/^(留意|注意|提示|小心|記住)/.test(text)) return "br-tip";
    if (text.includes("＋") && text.length <= 120 && !text.includes("。")) return "br-formula";
    return "";
  }

  // Section-level structure cards, also data-driven:
  // - 易錯點 (36 sections, 6 books) -> warning card
  // - 同一目的，不同場合 (26 sections, 9 books) -> register-comparison card
  function bookReaderSectionClass(title) {
    if (title === "易錯點") return "br-sec-warning";
    if (title === "同一目的，不同場合") return "br-sec-compare";
    return "";
  }

  // 遮住練習：遮住例句卡嘅假名行 + 中文行，逐卡撳一下顯示；關閉即全部恢復。
  // Per-card revealed state lives on the figure (.revealed) and dies with the
  // lesson HTML on re-render, so switching lessons always starts covered.
  let bookReaderHidePractice = false;
  function setBookReaderHidePractice(on) {
    bookReaderHidePractice = Boolean(on);
    const reader = document.getElementById("bookReader");
    if (!reader) return;
    reader.classList.toggle("hide-practice", bookReaderHidePractice);
    syncLookupTargets();
    reader.querySelectorAll("figure.revealed").forEach((f) => f.classList.remove("revealed"));
  }

  // True when the Japanese text carries [reading] ruby annotations.
  function bookReaderHasRuby(input) {
    return /[^\s\[]\[[^\]]+\]/.test(String(input == null ? "" : input));
  }

  // Short preview shown under a lesson-list button, derived from existing data.
  // pitch: "箸1型·筷子 / 橋2型·橋樑 / 端0型·邊緣、末端" from section titles + notes.
  // grammar-reference: first 用法 note. polysemy: first example's Chinese meaning.
  function bookReaderLessonSubtitle(lesson) {
    const topicId = bookReaderTopic && bookReaderTopic.id;
    const sections = (lesson && lesson.sections) || [];
    if (topicId === "pitch") {
      const parts = [];
      sections.forEach((s) => {
        const m = /^([^・]+)・(.+)$/.exec(s.title || "");
        if (!m) return;
        const typeNote = (s.notes || []).find((n) => /東京式音調/.test(n));
        const typeM = typeNote ? /(\d+)\s*型/.exec(typeNote) : null;
        parts.push(`${m[1]}${typeM ? typeM[1] : "?"}型·${m[2]}`);
      });
      return parts.join(" / ");
    }
    if (topicId === "grammar-reference") {
      const usage = sections.find((s) => s.title === "用法" && (s.notes || []).length);
      const first = usage || sections.find((s) => (s.notes || []).length);
      return first ? first.notes[0] : "";
    }
    if (topicId === "polysemy") {
      for (const s of sections) {
        const ex = (s.examples || [])[0];
        if (ex && ex.zh) return ex.zh;
      }
      return "";
    }
    // Generic fallback (all other books): first lesson note, else the first
    // example's Chinese meaning, else the first section title. Verified
    // 2026-12-08: never empty across the 18,916 lessons in the catalog.
    const notes = (lesson && lesson.notes) || [];
    if (notes.length) return notes[0];
    for (const s of sections) {
      const ex = (s.examples || [])[0];
      if (ex && ex.zh) return ex.zh;
    }
    if (sections.length) return sections[0].title || "";
    return "";
  }

  // Same ruby-to-spoken conversion as the standalone reader: 課文[かぶん] -> かぶん.
  // The katakana prefix / okurigana outside the ruby scope must be kept:
  // コピー機[き] -> コピーき (not き), 受け[う] -> うけ (not う).
  function bookReaderSpoken(input) {
    return String(input == null ? "" : input).replace(RUBY_RE, (m, base, reading) => {
      const parts = splitRubyBase(base, reading);
      return parts.prefix + reading + parts.suffix;
    });
  }

  function bookReaderSpeak(text) {
    const clean = String(text == null ? "" : text).trim();
    if (!clean) return;
    if (typeof speakJP === "function") {
      speakJP(clean);
      return;
    }
    if ("speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(clean);
        u.lang = "ja-JP";
        u.rate = Number(state.speechRate) || 0.9;
        window.speechSynthesis.speak(u);
      } catch (e) {}
    }
  }

  // 對話連播＋氣泡：對話段落嘅例句以氣泡顯示（自己右、對方左），
  // 連播用 speechSynthesis 排隊逐句讀，讀緊嗰句氣泡高亮，撳多次即停。
  let bookReaderPlayingAll = false;
  function ensureDialogueStyles() {
    if (document.getElementById("brDialogueStyles")) return;
    const st = document.createElement("style");
    st.id = "brDialogueStyles";
    st.textContent = [
      "#brLesson figure.br-bubble{max-width:86%;border-radius:16px;padding:10px 14px;margin:10px 0;clear:both}",
      "#brLesson figure.br-bubble-other{float:left;background:var(--surface,#f2f2f7);border-bottom-left-radius:4px}",
      "#brLesson figure.br-bubble-me{float:right;background:var(--primary-soft,#e3f0ff);border-bottom-right-radius:4px}",
      "#brLesson figure.br-bubble .br-speaker{font-weight:700;opacity:.75}",
      "#brLesson figure.br-bubble.br-playing{outline:2px solid var(--primary,#007aff);outline-offset:2px}",
      "#brLesson .br-play-all-btn{margin:6px 0 10px}",
      "#brLesson section::after{content:'';display:block;clear:both}"
    ].join("\n");
    document.head.appendChild(st);
  }
  function stopDialoguePlayAll() {
    bookReaderPlayingAll = false;
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
    document.querySelectorAll("#brLesson figure.br-playing").forEach((f) => f.classList.remove("br-playing"));
    document.querySelectorAll(".br-play-all-btn").forEach((b) => { b.textContent = "▶ 連播成段對話"; });
  }
  function playDialogueAll(startIdx, count, btn) {
    if (bookReaderPlayingAll) { stopDialoguePlayAll(); return; }
    if (!("speechSynthesis" in window)) { bookReaderSpeak((bookReaderExamples[startIdx] || {}).reading || ""); return; }
    stopBookReaderAudio();
    ensureDialogueStyles();
    bookReaderPlayingAll = true;
    if (btn) btn.textContent = "■ 停止連播";
    const figs = document.querySelectorAll("#brLesson figure");
    let done = 0;
    for (let k = 0; k < count; k++) {
      const ex = bookReaderExamples[startIdx + k];
      if (!ex) continue;
      const text = String(ex.reading || ex.spoken || "").trim();
      if (!text) continue;
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "ja-JP";
      u.rate = Number(state.speechRate) || 0.9;
      const fig = figs[startIdx + k];
      u.onstart = () => { if (fig) fig.classList.add("br-playing"); };
      u.onend = u.onerror = () => {
        if (fig) fig.classList.remove("br-playing");
        done += 1;
        if (done >= count) stopDialoguePlayAll();
      };
      window.speechSynthesis.speak(u);
    }
  }

  function stopBookReaderAudio() {
    if (bookReaderPlayingAll) {
      bookReaderPlayingAll = false;
      document.querySelectorAll("#brLesson figure.br-playing").forEach((f) => f.classList.remove("br-playing"));
      document.querySelectorAll(".br-play-all-btn").forEach((b) => { b.textContent = "▶ 連播成段對話"; });
    }
    if (bookReaderAudio) {
      try { bookReaderAudio.pause(); } catch (e) {}
      bookReaderAudio = null;
    }
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
    // Best-effort stop of the offline OpenJTalk engine (fire-and-forget, as in the standalone reader).
    import("./speech/offline-player.js")
      .then((m) => { if (m && typeof m.stopJapanese === "function") m.stopJapanese(); })
      .catch(() => {});
  }

  // Pitch mp3 paths are stored relative to topics/ (e.g. ../speech/pitch/hashi-0.mp3);
  // resolve them against ./topics/ so they work from the main app at the site root.
  function bookReaderAudioUrl(audio) {
    try {
      return new URL(audio, new URL("./topics/", window.location.href)).href;
    } catch (e) {
      return audio;
    }
  }

  async function ensureBookInstalled() {
    if (bookReaderInstalled !== null) return bookReaderInstalled;
    try {
      const info = await fetchJSON("./topics/installed.json");
      bookReaderInstalled = Array.isArray(info.topics) ? info.topics : [];
    } catch (e) {
      bookReaderInstalled = [];
    }
    return bookReaderInstalled;
  }

  function parseBookHash() {
    const raw = (location.hash || "").replace(/^#/, "");
    const params = new URLSearchParams(raw);
    return { topic: params.get("topic"), lesson: params.get("lesson") };
  }

  function updateBookHash() {
    if (!bookReaderTopic) return;
    const lesson = bookReaderLessons[bookReaderIndex];
    const hash =
      "#topic=" + encodeURIComponent(bookReaderTopic.id) +
      (lesson && lesson.id ? "&lesson=" + encodeURIComponent(lesson.id) : "");
    try { history.replaceState(null, "", hash); } catch (e) {}
  }

  function clearBookHash() {
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
  }

  function markBookLessonRead(topicId, lessonId) {
    if (!topicId || !lessonId) return;
    if (!state.readLessons || typeof state.readLessons !== "object" || Array.isArray(state.readLessons)) state.readLessons = {};
    const arr = Array.isArray(state.readLessons[topicId]) ? state.readLessons[topicId] : (state.readLessons[topicId] = []);
    if (!arr.includes(lessonId)) {
      arr.push(lessonId);
      saveState();
    }
  }

  function bookReadCount(topicId) {
    if (!state.readLessons || !Array.isArray(state.readLessons[topicId])) return 0;
    return state.readLessons[topicId].length;
  }

  function renderBookReaderShell() {
    const el = document.getElementById("bookReader");
    if (!el || !bookReaderTopic) return;
    // The shell re-renders the toolbar, so the 遮住練習 checkbox starts
    // unchecked: keep the mode flag in sync instead of leaving a stale class.
    // 課堂列表預設收起：開書直接見課文。
    bookReaderListOpen = false;
    bookReaderHidePractice = false;
    el.classList.remove("hide-practice");
    const speeds = [0.5, 0.8, 1, 1.5];
    const rate = Math.round((Number(state.speechRate) || 0.9) * 100) / 100;
    if (!speeds.includes(rate)) speeds.push(rate);
    speeds.sort((a, b) => a - b);
    const speedOptions = speeds
      .map((s) => `<option value="${s}"${s === rate ? " selected" : ""}>${s}×</option>`)
      .join("");
    el.innerHTML = `
      <div class="br-topbar">
        <button type="button" class="btn" id="brBackBtn">← 返回教材冊</button>
        <h2 class="br-title">${esc(bookReaderTopic.title)}</h2>
        <span class="count-text" id="brReadCount"></span>
      </div>
      <div class="br-controls">
        <input class="input-box" id="brSearchInput" type="search" value="${esc(bookReaderQuery)}" placeholder="搜尋本冊課堂…" />
        <select class="input-box" id="brSpeedSelect" aria-label="朗讀速度">${speedOptions}</select>
        <label class="check-line"><input type="checkbox" id="brReadingsToggle" checked /> 顯示假名</label>
        <label class="check-line"><input type="checkbox" id="brHidePracticeToggle" /> 遮住練習</label>
        <button type="button" class="btn" id="brJumpBtn">↓ 跳至課文</button>
        <button type="button" class="btn" id="brPickerBtn">選教材</button>
      </div>
      <div class="br-lesson-dropdown" id="brLessonDropdown">
        <button type="button" class="br-lesson-toggle" id="brLessonToggle" aria-expanded="false">課堂</button>
        <div class="br-lesson-panel" id="brLessonPanel" hidden>
          <div class="br-lesson-list" id="brLessonList"></div>
        </div>
      </div>
      <div id="brLesson"></div>
      <div class="br-nav">
        <button type="button" class="btn" id="brPrevBtn">← 上一課</button>
        <button type="button" class="btn" id="brNextBtn">下一課 →</button>
      </div>
      <p class="br-status" id="brStatus"></p>
      <div class="br-picker-overlay" id="brPickerOverlay" hidden>
        <div class="br-picker-sheet" role="dialog" aria-label="選教材">
          <div class="br-picker-head">
            <h3>選教材</h3>
            <button type="button" class="btn" id="brPickerClose" aria-label="關閉">✕</button>
          </div>
          <p class="count-text" id="brPickerCount"></p>
          <input class="input-box" id="brPickerSearch" type="search" value="" placeholder="搜尋課題、句型或用法…" />
          <div class="br-picker-list" id="brPickerList"></div>
          <div class="br-pager" id="brPickerPager"></div>
        </div>
      </div>`;
    updateBookReadCount();
    updateBookPickerBtn();
    updateBookLessonToggle();
  }

  // 課堂列表下拉標題：顯示而家睇緊邊課（第 N / 共 M 課 — 課名），開合狀態跟 panel。
  function updateBookLessonToggle() {
    const dropdown = document.getElementById("brLessonDropdown");
    const btn = document.getElementById("brLessonToggle");
    const panel = document.getElementById("brLessonPanel");
    if (!btn || !bookReaderTopic) return;
    const total = bookReaderLessons.length;
    const lesson = total && bookReaderIndex >= 0 ? bookReaderLessons[bookReaderIndex] : null;
    const arrow = bookReaderListOpen ? "▾" : "▸";
    btn.textContent = lesson
      ? `${arrow} 課堂 · 第 ${bookReaderIndex + 1} / 共 ${total} 課 — ${lesson.title}`
      : total ? `${arrow} 課堂 · 共 ${total} 課` : `${arrow} 課堂`;
    btn.setAttribute("aria-expanded", bookReaderListOpen ? "true" : "false");
    if (dropdown) dropdown.classList.toggle("open", bookReaderListOpen);
    if (panel) panel.hidden = !bookReaderListOpen;
  }

  // Label of the 「選教材」 button: current position in the book.
  function updateBookPickerBtn() {
    const btn = document.getElementById("brPickerBtn");
    if (!btn || !bookReaderTopic) return;
    const total = bookReaderLessons.length;
    btn.textContent = total ? `選教材 · 第 ${bookReaderIndex + 1} / 共 ${total} 課` : "選教材";
  }

  function openBookPicker() {
    const ov = document.getElementById("brPickerOverlay");
    if (!ov || !bookReaderTopic) return;
    bookPickerQuery = "";
    bookPickerPage = bookReaderIndex >= 0 ? Math.floor(bookReaderIndex / BOOK_READER_PAGE_SIZE) : 0;
    const inp = document.getElementById("brPickerSearch");
    if (inp) inp.value = "";
    ov.hidden = false;
    renderBookPickerList();
  }

  function closeBookPicker() {
    const ov = document.getElementById("brPickerOverlay");
    if (ov) ov.hidden = true;
  }

  // Rich lesson list inside the picker sheet (same rows as the main list,
  // with its own search + pagination).
  function renderBookPickerList() {
    const listEl = document.getElementById("brPickerList");
    const pagerEl = document.getElementById("brPickerPager");
    const countEl = document.getElementById("brPickerCount");
    if (!listEl || !bookReaderTopic) return;
    const readSet = new Set(
      state.readLessons && Array.isArray(state.readLessons[bookReaderTopic.id])
        ? state.readLessons[bookReaderTopic.id]
        : []
    );
    const filtered = bookReaderFilteredLessons(bookPickerQuery);
    const pages = Math.max(1, Math.ceil(filtered.length / BOOK_READER_PAGE_SIZE));
    if (bookPickerPage >= pages) bookPickerPage = pages - 1;
    if (bookPickerPage < 0) bookPickerPage = 0;
    const start = bookPickerPage * BOOK_READER_PAGE_SIZE;
    const pageItems = filtered.slice(start, start + BOOK_READER_PAGE_SIZE);
    const frag = document.createDocumentFragment();
    pageItems.forEach(({ lesson, i, title, sub }) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "br-lesson-btn" + (i === bookReaderIndex ? " active" : "");
      btn.dataset.lessonIdx = String(i);
      const label = document.createElement("span");
      label.className = "br-lesson-label";
      const titleEl = document.createElement("span");
      titleEl.textContent = title;
      label.appendChild(titleEl);
      if (sub) {
        const subEl = document.createElement("span");
        subEl.className = "br-lesson-sub";
        subEl.textContent = sub;
        label.appendChild(subEl);
      }
      btn.appendChild(label);
      if (readSet.has(lesson.id)) {
        const mark = document.createElement("span");
        mark.className = "br-read";
        mark.textContent = "✓ 已讀";
        btn.appendChild(mark);
      }
      frag.appendChild(btn);
    });
    listEl.replaceChildren(frag);
    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "card";
      empty.style.cssText = "color:var(--text-muted); text-align:center;";
      empty.textContent = "找不到相符的課堂。";
      listEl.appendChild(empty);
    }
    if (countEl) {
      countEl.textContent =
        `共 ${filtered.length} 項` + (pages > 1 ? ` · 第 ${bookPickerPage + 1} / ${pages} 頁` : "");
    }
    if (pagerEl) {
      pagerEl.replaceChildren();
      if (pages > 1) {
        const prev = document.createElement("button");
        prev.type = "button";
        prev.className = "btn br-page-btn";
        prev.textContent = "← 上一頁";
        prev.dataset.pickerPage = String(bookPickerPage - 1);
        prev.disabled = bookPickerPage <= 0;
        pagerEl.appendChild(prev);
        const next = document.createElement("button");
        next.type = "button";
        next.className = "btn br-page-btn";
        next.textContent = "下一頁 →";
        next.dataset.pickerPage = String(bookPickerPage + 1);
        next.disabled = bookPickerPage >= pages - 1;
        pagerEl.appendChild(next);
      }
    }
  }

  function updateBookReadCount() {
    const el = document.getElementById("brReadCount");
    if (!el || !bookReaderTopic) return;
    const total = bookReaderLessons.length;
    el.textContent = total ? `已讀 ${bookReadCount(bookReaderTopic.id)}/${total} 課` : "";
  }

  // Filter first (search matches title + subtitle), then paginate the result.
  // Shared by the lesson list and the 「選教材」 quick-jump sheet.
  function bookReaderFilteredLessons(query) {
    const q = String(query || "").trim().normalize("NFKC").toLowerCase();
    const filtered = [];
    bookReaderLessons.forEach((lesson, i) => {
      const title = (lesson.level ? "#" + lesson.level + " · " : "") + lesson.title;
      const sub = bookReaderLessonSubtitle(lesson);
      const hay = (title + " " + sub).normalize("NFKC").toLowerCase();
      if (q && !hay.includes(q)) return;
      filtered.push({ lesson, i, title, sub });
    });
    return filtered;
  }

  function renderBookLessonList() {
    const listEl = document.getElementById("brLessonList");
    if (!listEl || !bookReaderTopic) return;
    const q = bookReaderQuery.trim().normalize("NFKC").toLowerCase();
    const readSet = new Set(
      state.readLessons && Array.isArray(state.readLessons[bookReaderTopic.id])
        ? state.readLessons[bookReaderTopic.id]
        : []
    );
    const filtered = bookReaderFilteredLessons(bookReaderQuery);
    const pages = Math.max(1, Math.ceil(filtered.length / BOOK_READER_PAGE_SIZE));
    if (bookReaderSnapPage && bookReaderIndex >= 0) {
      const pos = filtered.findIndex((f) => f.i === bookReaderIndex);
      if (pos >= 0) bookReaderPage = Math.floor(pos / BOOK_READER_PAGE_SIZE);
      bookReaderSnapPage = false;
    }
    if (bookReaderPage >= pages) bookReaderPage = pages - 1;
    if (bookReaderPage < 0) bookReaderPage = 0;
    const start = bookReaderPage * BOOK_READER_PAGE_SIZE;
    const pageItems = filtered.slice(start, start + BOOK_READER_PAGE_SIZE);
    const frag = document.createDocumentFragment();
    pageItems.forEach(({ lesson, i, title, sub }) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "br-lesson-btn" + (i === bookReaderIndex ? " active" : "");
      btn.dataset.lessonIdx = String(i);
      const label = document.createElement("span");
      label.className = "br-lesson-label";
      const titleEl = document.createElement("span");
      titleEl.textContent = title;
      label.appendChild(titleEl);
      if (sub) {
        const subEl = document.createElement("span");
        subEl.className = "br-lesson-sub";
        subEl.textContent = sub;
        label.appendChild(subEl);
      }
      btn.appendChild(label);
      if (readSet.has(lesson.id)) {
        const mark = document.createElement("span");
        mark.className = "br-read";
        mark.textContent = "✓ 已讀";
        btn.appendChild(mark);
      }
      frag.appendChild(btn);
    });
    listEl.replaceChildren(frag);
    // Count + pager: shown when searching or when the list spans several pages.
    if (q || pages > 1) {
      const pager = document.createElement("div");
      pager.className = "br-pager";
      const count = document.createElement("span");
      count.className = "count-text";
      count.textContent =
        `共 ${filtered.length} 項` + (pages > 1 ? ` · 第 ${bookReaderPage + 1} / ${pages} 頁` : "");
      pager.appendChild(count);
      if (pages > 1) {
        const prev = document.createElement("button");
        prev.type = "button";
        prev.className = "btn br-page-btn";
        prev.textContent = "← 上一頁";
        prev.dataset.page = String(bookReaderPage - 1);
        prev.disabled = bookReaderPage <= 0;
        pager.appendChild(prev);
        const next = document.createElement("button");
        next.type = "button";
        next.className = "btn br-page-btn";
        next.textContent = "下一頁 →";
        next.dataset.page = String(bookReaderPage + 1);
        next.disabled = bookReaderPage >= pages - 1;
        pager.appendChild(next);
      }
      listEl.appendChild(pager);
    }
    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "card";
      empty.style.cssText = "color:var(--text-muted); text-align:center;";
      empty.textContent = "找不到相符的課堂。";
      listEl.appendChild(empty);
    }
  }

  // Book examples only. Keep renderRuby's DOM intact, including line breaks and rt.
  const lookupSelector = "#brLesson figure > .jp";
  let lookupIndexPromise;
  let lookupDialog;

  function lookupKey(s) {
    return s.normalize("NFC").replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96));
  }

  function getLookupIndex() {
    if (!lookupIndexPromise) {
      lookupIndexPromise = ensureVocab("ALL").then(() => {
        const entries = new Map();
        let max = 0;
        for (const level of LEVELS) {
          for (const v of vocabByLevel[level]) {
            for (const key of new Set([v.jp, v.kana].map(s => lookupKey((s || "").trim())))) {
              if (!key) continue;
              if (!entries.has(key)) entries.set(key, []);
              entries.get(key).push(v);
              max = Math.max(max, key.length);
            }
          }
        }
        return { entries, max };
      }).catch(error => {
        lookupIndexPromise = null; // fetchJSON also evicts failed requests.
        throw error;
      });
    }
    return lookupIndexPromise;
  }

  // One ruby = one indivisible unit. Adjacent units can form a longer word.
  function lookupUnits(line, event) {
    const units = [];
    const range = document.createRange();
    let hit = -1;
    for (const node of line.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        let offset = 0;
        for (const char of node.data) {
          if (event && hit < 0) {
            range.setStart(node, offset);
            range.setEnd(node, offset + char.length);
            if (Array.from(range.getClientRects()).some(r =>
              event.clientX >= r.left && event.clientX < r.right &&
              event.clientY >= r.top && event.clientY < r.bottom)) hit = units.length;
          }
          units.push({ base: char });
          offset += char.length;
        }
      } else if (node.nodeName === "RUBY") {
        if (event && node.contains(event.target)) hit = units.length;
        units.push({ base: node.firstChild.textContent, rt: node.querySelector("rt").textContent });
      }
    }
    return { units, hit };
  }

  function lookupMatches(units, index) {
    const matches = [];
    for (let i = 0; i < units.length;) {
      let base = "", reading = "", annotated = false, best;
      for (let j = i; j < units.length; j++) {
        const unit = units[j];
        base += unit.base;
        const key = lookupKey(base);
        if (key.length > index.max) break;
        reading += unit.rt || unit.base;
        annotated = annotated || !!unit.rt;
        const candidates = index.entries.get(key);
        if (!candidates) continue;
        // Explicit ruby resolves homographs. Never silently substitute another reading.
        const rows = annotated ? candidates.filter(v => lookupKey(v.kana || "") === lookupKey(reading)) : candidates;
        if (rows.length) best = { start: i, end: j + 1, base, rows };
      }
      if (best) matches.push(best);
      i = best ? best.end : i + 1;
    }
    return matches;
  }

  function closeLookup() {
    if (!lookupDialog) return;
    lookupDialog.close();
    lookupDialog.remove();
    lookupDialog = null;
  }

  function syncLookupTargets() {
    closeLookup();
    document.querySelectorAll(lookupSelector).forEach(line => {
      if (bookReaderHidePractice) {
        line.removeAttribute("role");
        line.removeAttribute("tabindex");
        line.removeAttribute("title");
      } else {
        line.setAttribute("role", "button");
        line.tabIndex = 0;
        line.title = "撳生字查詞，或按 Enter 查看全句詞彙";
      }
    });
  }

  function renderLookupWord(v) {
    const card = document.createElement("section");
    const key = "vocab:" + v.id;
    card.innerHTML = '<strong lang="ja">' + esc(v.jp) + '</strong> <span lang="ja">' +
      esc(v.kana) + '</span><div>' + esc(v.pos || "未標詞性") + ' · ' + esc(v.level) +
      '</div><p>' + esc(v.meaning) + '</p><button type="button" class="btn">＋ 複習</button>';
    const add = card.querySelector("button");
    function markAdded() {
      add.disabled = true;
      add.textContent = "✓ 已入複習";
    }
    if (state.srs?.[key]) markAdded();
    add.onclick = () => {
      // toggleSrsEntry removes existing cards. Lookup is strictly add-only.
      if (!state.srs?.[key]) {
        toggleSrsEntry(key, {
          kind: "vocab", badge: "單字・" + v.level, q: v.jp,
          sub: v.kana + (v.romaji ? " · " + v.romaji : ""),
          a: v.meaning, speak: cleanVocabSpeak(v)
        });
      }
      markAdded();
    };
    return card;
  }

  async function openLookup(line, event) {
    const { units, hit } = lookupUnits(line, event);
    if (event && hit < 0) return;
    closeLookup();
    const dialog = document.createElement("dialog");
    lookupDialog = dialog;
    dialog.id = "brLookup";
    dialog.setAttribute("aria-label", "例句查詞");
    dialog.innerHTML = '<div><button type="button" class="btn" autofocus>關閉</button>' +
      '<strong>例句查詞</strong></div><main aria-live="polite">載入詞彙中…</main>';
    const body = dialog.querySelector("main");
    dialog.querySelector("button").onclick = closeLookup;
    dialog.onclick = e => {
      if (e.target === dialog) closeLookup();
    };
    dialog.oncancel = e => { e.preventDefault(); closeLookup(); };
    dialog.onkeydown = e => { if (e.key === "Escape") e.stopPropagation(); };
    document.body.append(dialog);
    dialog.showModal();
    let index;
    try {
      index = await getLookupIndex();
    } catch {
      body.textContent = "未能載入詞庫。請檢查連線或離線下載，關閉後再試。";
      return;
    }
    if (dialog !== lookupDialog || !line.isConnected || bookReaderHidePractice) return;
    const matches = lookupMatches(units, index);
    const ids = new Set();
    body.textContent = "";
    for (const { start, end, rows } of matches) {
      if (hit >= 0 && (hit < start || hit >= end)) continue;
      for (const v of rows) {
        if (ids.has(v.id)) continue;
        ids.add(v.id);
        body.append(renderLookupWord(v));
      }
    }
    if (!ids.size) body.textContent = "未搵到相符詞條。活用形或專名可能未收錄。";
  }

  document.getElementById("bookReader")?.addEventListener("keydown", e => {
    const line = e.target.closest(lookupSelector);
    if (!line || bookReaderHidePractice || !["Enter", " "].includes(e.key)) return;
    e.preventDefault();
    if (!e.repeat) openLookup(line);
  });

  function renderBookLessonHTML(lesson) {
    bookReaderExamples = [];
    bookReaderQuestions = lesson.questions || [];
    const installed = bookReaderInstalled || [];
    let html = `<h2 class="br-lesson-title">${esc(lesson.title)}</h2>`;
    if (lesson.level) html += `<small>#${esc(lesson.level)}</small>`;
    if ((lesson.notes || []).length) {
      html += `<section class="br-notes"><h3>要點</h3>`;
      (lesson.notes || []).forEach((note) => {
        const cls = bookReaderNoteClass(note);
        html += cls ? `<p class="${cls}">${esc(note)}</p>` : `<p>${esc(note)}</p>`;
      });
      html += `</section>`;
    }
    (lesson.sections || []).forEach((block) => {
      const secCls = bookReaderSectionClass(block.title);
      html += secCls ? `<section class="${secCls}"><h3>${esc(block.title)}</h3>` : `<section><h3>${esc(block.title)}</h3>`;
      (block.notes || []).forEach((note) => {
        const cls = bookReaderNoteClass(note);
        html += cls ? `<p class="${cls}">${esc(note)}</p>` : `<p>${esc(note)}</p>`;
      });
      if (block.table && Array.isArray(block.table.rows) && block.table.rows.length) {
        const head = block.table.head || [];
        html += `<div class="br-table-wrap"><table class="br-table">`;
        if (head.length) html += `<thead><tr>${head.map((h) => `<th>${renderRuby(h)}</th>`).join("")}</tr></thead>`;
        html += `<tbody>${block.table.rows.map((r) => `<tr>${(r || []).map((c, ci) => ci === 0 ? `<th>${renderRuby(c)}</th>` : `<td>${renderRuby(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      }
      const isDialogue = /對話/.test(block.title || "") && (block.examples || []).some((r) => r.label);
      if (isDialogue) {
        ensureDialogueStyles();
        html += `<button type="button" class="btn btn-primary br-play-all-btn" data-ex-start="${bookReaderExamples.length}" data-ex-count="${(block.examples || []).length}">▶ 連播成段對話</button>`;
      }
      (block.examples || []).forEach((row) => {
        const spoken = bookReaderSpoken(row.jp);
        const exIdx = bookReaderExamples.length;
        bookReaderExamples.push({ audio: row.audio || "", reading: row.reading || "", spoken });
        if (isDialogue && row.label) {
          const mine = /自己|我/.test(row.label);
          html += `<figure class="br-bubble ${mine ? "br-bubble-me" : "br-bubble-other"}">`;
          html += `<small class="br-speaker">${esc(row.label)}</small>`;
        } else {
          html += `<figure>`;
          if (row.label) html += `<small>${esc(row.label)}</small>`;
        }
        html += `<div class="jp" lang="ja">${renderRuby(row.jp)}</div>`;
        if (row.reading && row.reading !== row.jp) {
          // When the Japanese already shows the reading as ruby, the separate
          // kana line just repeats it: hide it by default (CSS class below) and
          // only show it when furigana is switched off. When the Japanese has no
          // ruby, the kana line is the only reading, so it stays visible.
          const kanaCls = bookReaderHasRuby(row.jp) ? "kana kana-redundant" : "kana";
          html += `<small class="${kanaCls}">${esc(row.reading)}</small>`;
        }
        if (row.zh) html += `<p>${esc(row.zh)}</p>`;
        if (row.note && /Tatoeba|CC BY/.test(row.note)) {
          html += `<details class="br-attrib"><summary>出處</summary><small>${esc(row.note)}</small></details>`;
        } else if (row.note) html += `<small>${esc(row.note)}</small>`;
        html += `<button type="button" class="btn btn-primary br-listen-btn" data-ex-idx="${exIdx}">${row.audio ? "聽音調示範" : "朗讀"}</button>`;
        html += `</figure>`;
      });
      html += `</section>`;
    });
    if (lesson.links && lesson.links.length) {
      html += `<section><h3>延伸課堂</h3>`;
      lesson.links.forEach((link) => {
        if (installed.includes(link.topic) || link.topic === bookReaderTopic.id) {
          html += `<a href="#topic=${encodeURIComponent(link.topic)}&lesson=${encodeURIComponent(link.id)}" data-link-topic="${esc(link.topic)}" data-link-lesson="${esc(link.id)}">${esc(link.label)}</a><br>`;
        } else {
          html += `<span>${esc(link.label)}（需下載相關主題）</span><br>`;
        }
      });
      html += `</section>`;
    }
    (lesson.questions || []).forEach((q, qi) => {
      html += `<section><h3>選擇答案</h3><p>${renderRuby(q.prompt)}</p><div class="quiz-options">`;
      (q.choices || []).forEach((c, i) => {
        html += `<button type="button" class="quiz-opt" data-q="${qi}" data-choice="${i}">${renderRuby(c)}</button>`;
      });
      html += `</div><p class="feedback" role="status"></p></section>`;
    });
    return html;
  }

  function playBookReaderExample(ex) {
    stopBookReaderAudio();
    if (ex.audio) {
      const audio = new Audio(bookReaderAudioUrl(ex.audio));
      audio.playbackRate = Math.min(1.5, Math.max(0.5, Number(state.speechRate) || 0.9));
      bookReaderAudio = audio;
      audio.play().catch(() => {
        const statusEl = document.getElementById("brStatus");
        if (statusEl) statusEl.textContent = "未能播放音調示範，請確認已下載本冊。";
      });
      return;
    }
    bookReaderSpeak(ex.reading || ex.spoken);
  }

  function answerBookReaderQuiz(optBtn) {
    const qi = Number(optBtn.dataset.q);
    const choice = Number(optBtn.dataset.choice);
    const q = bookReaderQuestions[qi];
    if (!q) return;
    const section = optBtn.closest("section");
    if (!section) return;
    const ok = choice === q.answer;
    if (!section.dataset.statRecorded) {
      section.dataset.statRecorded = "1";
      recordAnswerStat(((bookReaderTopic && bookReaderTopic.title) || "教材"), ok);
    }
    // 錯題本：教材課內測驗答錯自動收入 state.wrong（同小測驗錯題本共用，
    // 喺小測驗「錯題」模式重做，答啱自動移除）；答啱亦即時移除舊紀錄。
    try {
      const lesson = bookReaderLessons[bookReaderIndex];
      const wid = "book:" + (bookReaderTopic && bookReaderTopic.id) + ":" + (lesson && lesson.id) + ":" + qi;
      state.wrong = (state.wrong || []).filter((w) => w.id !== wid);
      if (!ok) {
        state.wrong.push({
          id: wid,
          typeLabel: ((bookReaderTopic && bookReaderTopic.title) || "教材") + "｜" + ((lesson && lesson.title) || ""),
          prompt: q.prompt,
          options: q.choices,
          answer: q.choices[q.answer],
          explain: q.explanation || ""
        });
        if (state.wrong.length > 300) state.wrong = state.wrong.slice(-300);
      }
      saveState();
    } catch (e) {}
    section.querySelectorAll(".quiz-opt").forEach((b) => b.classList.remove("correct", "wrong"));
    optBtn.classList.add(ok ? "correct" : "wrong");
    const result = section.querySelector(".feedback");
    if (result) {
      result.classList.toggle("correct", ok);
      result.classList.toggle("wrong", !ok);
      result.textContent = (ok ? "答啱。" : "再試一次。") + ((q.feedback && q.feedback[choice]) || q.explanation || "");
    }
  }

  function showBookLesson(i, scrollTop) {
    if (!bookReaderTopic || !bookReaderLessons.length) return;
    const idx = Math.max(0, Math.min(i, bookReaderLessons.length - 1));
    bookReaderIndex = idx;
    stopBookReaderAudio();
    const lesson = bookReaderLessons[idx];
    const lessonEl = document.getElementById("brLesson");
    if (lessonEl) lessonEl.innerHTML = renderBookLessonHTML(lesson);
    syncLookupTargets();
    const statusEl = document.getElementById("brStatus");
    if (statusEl) statusEl.textContent = "";
    const prevBtn = document.getElementById("brPrevBtn");
    const nextBtn = document.getElementById("brNextBtn");
    if (prevBtn) prevBtn.disabled = idx <= 0;
    if (nextBtn) nextBtn.disabled = idx >= bookReaderLessons.length - 1;
    if (lesson.id) markBookLessonRead(bookReaderTopic.id, lesson.id);
    // Keep the list on the page that contains the current lesson.
    bookReaderSnapPage = true;
    renderBookLessonList();
    updateBookReadCount();
    updateBookPickerBtn();
    updateBookLessonToggle();
    updateBookHash();
    if (scrollTop) {
      // Land on the lesson itself, not the top of the (possibly very long) list.
      const lessonEl2 = document.getElementById("brLesson");
      if (lessonEl2 && typeof lessonEl2.scrollIntoView === "function") {
        lessonEl2.scrollIntoView({ behavior: window.NihongoEink ? window.NihongoEink.scrollBehavior() : "smooth", block: "start" });
      } else {
        window.scrollTo({ top: 0, behavior: window.NihongoEink ? window.NihongoEink.scrollBehavior() : "smooth" });
      }
    }
  }

  async function openBookInApp(topicId, lessonId) {
    if (!topicId) return;
    try {
      if (!booksCatalog) booksCatalog = await fetchJSON("./topics/catalog.json");
    } catch (e) {
      showToast("未能讀取教材冊目錄，請連線後再試。");
      return;
    }
    const topic = (booksCatalog || []).find((t) => t.id === topicId);
    if (!topic) {
      showToast("找不到呢本教材冊。");
      return;
    }
    // Same book already open: just jump to the lesson.
    if (bookReaderTopic && bookReaderTopic.id === topicId && bookReaderLessons.length) {
      if (!lessonId) return;
      const found = bookReaderLessons.findIndex((l) => l.id === lessonId);
      showBookLesson(found >= 0 ? found : 0, true);
      return;
    }
    let lessons = [];
    let loadError = "";
    try {
      const data = await fetchJSON("./topics/" + topic.url);
      lessons = Array.isArray(data) ? data : [];
    } catch (e) {
      loadError = "呢個主題未能讀取。請返回已下載主題，或連線去全站設定重新下載。";
    }
    await ensureBookInstalled();
    bookReaderTopic = topic;
    bookReaderLessons = lessons;
    bookReaderIndex = -1;
    bookReaderQuery = "";
    bookReaderPage = 0;
    bookPickerQuery = "";
    bookPickerPage = 0;
    if (currentActiveTab !== "books") switchToTab("books", false);
    const listEl = document.getElementById("booksList");
    const readerEl = document.getElementById("bookReader");
    if (listEl) listEl.hidden = true;
    if (readerEl) readerEl.hidden = false;
    bookReaderOpen = true;
    syncQuickFilterBtn();
    renderBookReaderShell();
    if (loadError) {
      const statusEl = document.getElementById("brStatus");
      if (statusEl) statusEl.textContent = loadError;
      const prevBtn = document.getElementById("brPrevBtn");
      const nextBtn = document.getElementById("brNextBtn");
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      return;
    }
    const idx = lessonId ? bookReaderLessons.findIndex((l) => l.id === lessonId) : 0;
    showBookLesson(idx >= 0 ? idx : 0, false);
  }

  function closeBookReader(clearHash) {
    stopBookReaderAudio();
    closeLookup();
    bookReaderTopic = null;
    bookReaderLessons = [];
    bookReaderIndex = -1;
    bookReaderOpen = false;
    const listEl = document.getElementById("booksList");
    const readerEl = document.getElementById("bookReader");
    if (readerEl) {
      readerEl.hidden = true;
      readerEl.innerHTML = "";
    }
    if (listEl) {
      listEl.hidden = false;
      if (booksCatalog) renderBooksCatalog(listEl);
    }
    syncQuickFilterBtn();
    if (clearHash !== false) clearBookHash();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  // Reader events (delegated on #bookReader so re-rendered content keeps working).
  document.getElementById("bookReader")?.addEventListener("click", (e) => {
    if (e.target.closest("#brBackBtn")) {
      closeBookReader(true);
      return;
    }
    if (e.target.closest("#brPrevBtn")) {
      if (bookReaderIndex > 0) showBookLesson(bookReaderIndex - 1, true);
      return;
    }
    if (e.target.closest("#brNextBtn")) {
      if (bookReaderIndex < bookReaderLessons.length - 1) showBookLesson(bookReaderIndex + 1, true);
      return;
    }
    if (e.target.closest("#brJumpBtn")) {
      const lessonEl2 = document.getElementById("brLesson");
      if (lessonEl2 && typeof lessonEl2.scrollIntoView === "function") {
        lessonEl2.scrollIntoView({ behavior: window.NihongoEink ? window.NihongoEink.scrollBehavior() : "smooth", block: "start" });
      }
      return;
    }
    if (e.target.closest("#brPickerBtn")) {
      openBookPicker();
      return;
    }
    if (e.target.closest("#brLessonToggle")) {
      bookReaderListOpen = !bookReaderListOpen;
      if (bookReaderListOpen) renderBookLessonList();
      updateBookLessonToggle();
      return;
    }
    if (e.target.closest("#brPickerClose") || e.target.id === "brPickerOverlay") {
      closeBookPicker();
      return;
    }
    const pageBtn = e.target.closest(".br-page-btn");
    if (pageBtn && !pageBtn.disabled) {
      if (pageBtn.dataset.pickerPage !== undefined) {
        bookPickerPage = Number(pageBtn.dataset.pickerPage) || 0;
        renderBookPickerList();
      } else {
        bookReaderPage = Number(pageBtn.dataset.page) || 0;
        renderBookLessonList();
      }
      return;
    }
    const lessonBtn = e.target.closest(".br-lesson-btn");
    if (lessonBtn) {
      const inPicker = lessonBtn.closest("#brPickerOverlay");
      // 主列表撳一課即跳去嗰課並自動收起下拉；picker 嘅課唔關下拉事。
      if (!inPicker) bookReaderListOpen = false;
      showBookLesson(Number(lessonBtn.dataset.lessonIdx), true);
      if (inPicker) closeBookPicker();
      return;
    }
    const playAllBtn = e.target.closest(".br-play-all-btn");
    if (playAllBtn) {
      playDialogueAll(Number(playAllBtn.dataset.exStart) || 0, Number(playAllBtn.dataset.exCount) || 0, playAllBtn);
      return;
    }
    const listenBtn = e.target.closest(".br-listen-btn");
    if (listenBtn) {
      const ex = bookReaderExamples[Number(listenBtn.dataset.exIdx)];
      if (ex) playBookReaderExample(ex);
      return;
    }
    // 遮住練習：撳一下例句卡（朗讀掣、連結除外）逐卡顯示／再遮住假名・中文。
    const fig = e.target.closest("#brLesson figure");
    if (fig && bookReaderHidePractice && !e.target.closest("button, a")) {
      fig.classList.toggle("revealed");
      return;
    }
    const lookupLine = e.target.closest(lookupSelector);
    if (lookupLine && !bookReaderHidePractice) {
      if (!window.getSelection()?.isCollapsed) return;
      openLookup(lookupLine, e.detail ? e : null);
      return;
    }
    const quizOpt = e.target.closest(".quiz-opt");
    if (quizOpt) {
      answerBookReaderQuiz(quizOpt);
      return;
    }
    const link = e.target.closest("[data-link-topic]");
    if (link) {
      e.preventDefault();
      openBookInApp(link.dataset.linkTopic, link.dataset.linkLesson || null);
      return;
    }
  });

  document.getElementById("bookReader")?.addEventListener("input", (e) => {
    if (e.target && e.target.id === "brSearchInput") {
      bookReaderQuery = e.target.value;
      bookReaderPage = 0;
      // 搜尋嗰陣展開下拉顯示結果；清除搜尋後返去收起。
      bookReaderListOpen = bookReaderQuery.trim() !== "";
      renderBookLessonList();
      updateBookLessonToggle();
    } else if (e.target && e.target.id === "brPickerSearch") {
      bookPickerQuery = e.target.value;
      bookPickerPage = 0;
      renderBookPickerList();
    }
  });

  document.getElementById("bookReader")?.addEventListener("change", (e) => {
    if (!e.target) return;
    if (e.target.id === "brSpeedSelect") {
      state.speechRate = parseFloat(e.target.value) || 0.9;
      saveState();
    } else if (e.target.id === "brReadingsToggle") {
      document.getElementById("bookReader")?.classList.toggle("hide-readings", !e.target.checked);
    } else if (e.target.id === "brHidePracticeToggle") {
      setBookReaderHidePractice(e.target.checked);
    }
  });

  // ---- TAB 7: FLASHCARDS ----
  async function rebuildFlashcards(doShuffle = false) {
    const lvFilter = document.getElementById("fcLevelFilter");
    const onlyNewLine = document.getElementById("fcOnlyNewLine");
    const srsBar = document.getElementById("srsBar");
    const fcControls = document.getElementById("fcControls");
    const srsControls = document.getElementById("srsControls");
    const onlyNew = Boolean(document.getElementById("fcOnlyNew")?.checked);
    const isSrs = fcDeck === "srs";

    if (lvFilter) {
      lvFilter.style.display = fcDeck === "vocab" || fcDeck === "grammar" ? "flex" : "none";
    }
    if (onlyNewLine) onlyNewLine.style.display = isSrs ? "none" : "inline-flex";
    if (srsBar) srsBar.style.display = isSrs ? "flex" : "none";
    if (fcControls) fcControls.style.display = isSrs ? "none" : "flex";
    if (srsControls) srsControls.style.display = isSrs ? "flex" : "none";

    let pool = [];
    if (isSrs) {
      const info = buildSrsDailyQueue();
      pool = info.queue;
      srsSessionStats = { done: 0, remembered: 0, forgot: 0 };
      updateSrsBadges();
    } else if (fcDeck === "hiragana") {
      const mas = new Set(state.masteredHira);
      pool = ALL_KANA.filter((k) => !onlyNew || !mas.has(k.id));
    } else if (fcDeck === "katakana") {
      const mas = new Set(state.masteredKata);
      pool = ALL_KANA.filter((k) => !onlyNew || !mas.has(k.id));
    } else if (fcDeck === "vocab") {
      try { await ensureVocab(fcLevel); } catch (e) {}
      const mas = new Set(state.masteredVocab);
      pool = getCombinedVocab(fcLevel).filter((v) => !onlyNew || !mas.has(v.id));
    } else if (fcDeck === "grammar") {
      try { await ensureGrammar(fcLevel); } catch (e) {}
      const mas = new Set(state.masteredGrammar);
      pool = getCombinedGrammar(fcLevel).filter((g) => !onlyNew || !mas.has(g.id));
    }

    if (doShuffle) pool = shuffle(pool);
    fcItems = pool;
    fcIndex = 0;
    fcFlipped = false;
    renderFlashcard();
  }

  function currentFcSpeakText(item) {
    if (!item) return "";
    if (fcDeck === "srs") return (item.entry && item.entry.meta && item.entry.meta.speak) || "";
    if (fcDeck === "hiragana" || fcDeck === "katakana") return item.hira;
    if (fcDeck === "vocab") return cleanVocabSpeak(item);
    if (Array.isArray(item.ex) && item.ex.length) return stripRuby(item.ex[0][0]);
    if (item.exJp) return stripRuby(item.exJp);
    return String(item.pattern || "").replace(/[〜~～]/g, "");
  }

  function renderFlashcard() {
    const counter = document.getElementById("fcCounter");
    const badge = document.getElementById("fcBadge");
    const main = document.getElementById("fcMain");
    const sub = document.getElementById("fcSub");
    const meaning = document.getElementById("fcMeaning");
    const hint = document.getElementById("fcHint");
    const gotBtn = document.getElementById("fcGotItBtn");
    const srsShowBtn = document.getElementById("srsShowAnsBtn");
    const srsForgotBtn = document.getElementById("srsForgotBtn");
    const srsRememberBtn = document.getElementById("srsRememberBtn");
    const srsSpeakBtn = document.getElementById("srsSpeakBtn");
    if (!main) return;

    if (!fcItems.length) {
      if (counter) counter.textContent = "第 0 / 0 張";
      if (badge) badge.textContent = "完成";
      main.style.fontSize = "26px";
      if (fcDeck === "srs") {
        const hasAnySrs = Object.keys(state.srs || {}).length > 0;
        if (srsSessionStats.done > 0) {
          main.textContent = `🎉 今日複習完成！共溫習 ${srsSessionStats.done} 張`;
          if (sub) {
            sub.style.display = "block";
            sub.textContent = `✓ 記得 ${srsSessionStats.remembered} 張 · ✗ 唔記得 ${srsSessionStats.forgot} 張`;
          }
          if (meaning) {
            meaning.style.display = "block";
            meaning.textContent = "系統已按遺忘曲線排定下次到期日，聽日再繼續！";
          }
        } else {
          main.textContent = hasAnySrs ? "🎉 今日到期複習已完成！" : "📭 暫時未有複習卡";
          if (sub) sub.style.display = "none";
          if (meaning) {
            meaning.style.display = "block";
            meaning.textContent = hasAnySrs
              ? "所有排程卡片未到期，聽日再嚟或喺詞彙／文法／漢字頁加入更多卡片。"
              : "去詞彙、文法或漢字頁撳「＋ 複習」，或者做小測驗（答錯會自動加入）。";
          }
        }
        if (srsShowBtn) srsShowBtn.style.display = "none";
        if (srsForgotBtn) srsForgotBtn.style.display = "none";
        if (srsRememberBtn) srsRememberBtn.style.display = "none";
        if (srsSpeakBtn) srsSpeakBtn.disabled = true;
      } else {
        main.textContent = "🎉 此範圍已全部掌握！";
        if (sub) sub.style.display = "none";
        if (meaning) {
          meaning.style.display = "block";
          meaning.textContent = "可取消勾選「只練未掌握」或切換其他等級溫習。";
        }
      }
      if (hint) hint.textContent = "";
      if (gotBtn) gotBtn.disabled = true;
      return;
    }

    if (gotBtn) gotBtn.disabled = false;
    if (srsSpeakBtn) srsSpeakBtn.disabled = false;
    if (fcIndex >= fcItems.length) fcIndex = 0;
    const item = fcItems[fcIndex];
    if (counter) counter.textContent = `第 ${(fcIndex + 1).toLocaleString()} / ${fcItems.length.toLocaleString()} 張`;

    if (fcDeck === "srs") {
      const entry = item.entry || {};
      const m = entry.meta || {};
      const reps = entry.reps || 0;
      const nextInt = SRS_INTERVALS[Math.min(reps, SRS_INTERVALS.length - 1)];
      badge.textContent = `${m.badge || "複習"}${reps > 0 ? ` · 第${reps + 1}次` : " · 新卡"}`;
      const qText = m.q || item.srsKey;
      main.style.fontSize = qText.length > 18 ? "20px" : qText.length > 6 ? "28px" : "42px";
      main.textContent = qText;
      sub.textContent = m.sub || "";
      meaning.textContent = m.a || "";
      if (srsShowBtn) srsShowBtn.style.display = fcFlipped ? "none" : "inline-flex";
      if (srsForgotBtn) {
        srsForgotBtn.style.display = fcFlipped ? "inline-flex" : "none";
        srsForgotBtn.textContent = "✗ 唔記得（1日後）";
      }
      if (srsRememberBtn) {
        srsRememberBtn.style.display = fcFlipped ? "inline-flex" : "none";
        srsRememberBtn.textContent = `✓ 記得（${nextInt}日後）`;
      }
    } else if (fcDeck === "hiragana" || fcDeck === "katakana") {
      const ch = fcDeck === "hiragana" ? item.hira : item.kata;
      const other = fcDeck === "hiragana" ? `片假名：${item.kata}` : `平假名：${item.hira}`;
      badge.textContent = fcDeck === "hiragana" ? `平假名・${item.row}` : `片假名・${item.row}`;
      main.style.fontSize = "56px";
      main.textContent = ch;
      sub.textContent = `${item.romaji}（${other}）`;
      meaning.textContent = item.tip;
    } else if (fcDeck === "vocab") {
      badge.textContent = `單字・${item.level}`;
      main.style.fontSize = item.jp.length > 6 ? "32px" : "44px";
      main.textContent = item.jp;
      sub.textContent = `${item.kana}${item.romaji ? " · " + item.romaji : ""}`;
      meaning.textContent = item.meaning;
    } else {
      badge.textContent = `文法・${item.level}`;
      main.style.fontSize = "30px";
      main.textContent = item.pattern;
      sub.textContent = item.form ? `接續：${item.form}` : "";
      const exSample = Array.isArray(item.ex) && item.ex.length
        ? `${stripRuby(item.ex[0][0])}（${item.ex[0][1] || ""}）`
        : item.exJp
        ? `${item.exJp}（${item.exZh || ""}）`
        : "";
      meaning.textContent = item.meaning + (exSample ? ` — 例：${exSample}` : "");
    }

    sub.style.display = fcFlipped && sub.textContent ? "block" : "none";
    meaning.style.display = fcFlipped ? "block" : "none";
    hint.textContent = fcFlipped
      ? fcDeck === "srs"
        ? "請喺下方選擇「記得」或「唔記得」"
        : "再次點擊翻回正面"
      : "點擊卡片翻開答案";
  }

  document.getElementById("fcDeckSwitch")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-deck]");
    if (!btn) return;
    fcDeck = btn.dataset.deck;
    document.querySelectorAll("#fcDeckSwitch [data-deck]").forEach((b) => b.classList.toggle("active", b === btn));
    rebuildFlashcards(false);
  });
  document.getElementById("fcLevelFilter")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-fclevel]");
    if (!btn) return;
    fcLevel = btn.dataset.fclevel;
    document.querySelectorAll("#fcLevelFilter [data-fclevel]").forEach((b) => b.classList.toggle("active", b === btn));
    rebuildFlashcards(false);
  });
  document.getElementById("fcOnlyNew")?.addEventListener("change", () => rebuildFlashcards(false));
  document.getElementById("fcShuffleBtn")?.addEventListener("click", () => rebuildFlashcards(true));
  document.getElementById("flashcardBox")?.addEventListener("click", () => {
    if (!fcItems.length) return;
    fcFlipped = !fcFlipped;
    renderFlashcard();
  });
  document.getElementById("flashcardBox")?.addEventListener("keydown", (e) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      if (!fcItems.length) return;
      fcFlipped = !fcFlipped;
      renderFlashcard();
    }
  });
  document.getElementById("fcSpeakBtn")?.addEventListener("click", () => {
    if (fcItems.length) speakJP(currentFcSpeakText(fcItems[fcIndex]));
  });
  document.getElementById("srsSpeakBtn")?.addEventListener("click", () => {
    if (fcItems.length) {
      const txt = currentFcSpeakText(fcItems[fcIndex]);
      if (txt) speakJP(txt);
    }
  });
  document.getElementById("srsShowAnsBtn")?.addEventListener("click", () => {
    if (!fcItems.length || fcDeck !== "srs") return;
    fcFlipped = true;
    renderFlashcard();
  });
  function handleSrsRate(remembered) {
    if (!fcItems.length || fcDeck !== "srs") return;
    const item = fcItems[fcIndex];
    rateSrsCard(item.srsKey, remembered);
    srsSessionStats.done += 1;
    if (remembered) srsSessionStats.remembered += 1;
    else srsSessionStats.forgot += 1;
    fcItems.splice(fcIndex, 1);
    if (fcIndex >= fcItems.length) fcIndex = 0;
    fcFlipped = false;
    updateSrsBadges();
    renderFlashcard();
  }
  document.getElementById("srsForgotBtn")?.addEventListener("click", () => handleSrsRate(false));
  document.getElementById("srsRememberBtn")?.addEventListener("click", () => handleSrsRate(true));
  document.getElementById("srsNewLimitSelect")?.addEventListener("change", (e) => {
    srsNewLimit = parseInt(e.target.value, 10) || 20;
    if (fcDeck === "srs") rebuildFlashcards(false);
    else updateSrsBadges();
  });
  document.getElementById("progressSrsBtn")?.addEventListener("click", () => {
    fcDeck = "srs";
    document.querySelectorAll("#fcDeckSwitch [data-deck]").forEach((b) => b.classList.toggle("active", b.dataset.deck === "srs"));
    document.querySelector('.nav-btn[data-tab="flashcards"]')?.click();
    rebuildFlashcards(false);
  });
  document.getElementById("fcNextStillBtn")?.addEventListener("click", () => {
    if (!fcItems.length) return;
    fcIndex = (fcIndex + 1) % fcItems.length;
    fcFlipped = false;
    renderFlashcard();
  });
  document.getElementById("fcGotItBtn")?.addEventListener("click", () => {
    if (!fcItems.length) return;
    const item = fcItems[fcIndex];
    const key =
      fcDeck === "hiragana"
        ? "masteredHira"
        : fcDeck === "katakana"
        ? "masteredKata"
        : fcDeck === "vocab"
        ? "masteredVocab"
        : "masteredGrammar";
    if (!state[key].includes(item.id)) state[key].push(item.id);
    saveState();

    if (document.getElementById("fcOnlyNew")?.checked) {
      fcItems.splice(fcIndex, 1);
      if (fcIndex >= fcItems.length) fcIndex = 0;
    } else {
      fcIndex = (fcIndex + 1) % fcItems.length;
    }
    fcFlipped = false;
    renderFlashcard();
  });

  // ---- TAB 8: QUIZ ----
  const EX_TYPE_LABELS = {
    "grammar-comprehension": "文法理解",
    "vocabulary-meaning": "詞義辨析",
    "kanji-reading": "漢字讀音",
    translation: "日漢翻譯",
    "verb-conjugation": "動詞活用",
    "fill-in-the-blank": "句型填空",
    "particle-choice": "助詞選擇",
    "error-correction": "語病修正"
  };

  const QUIZ_VERB_FORMS = [
    ["masu", "ます形（禮貌現在）"],
    ["nai", "ない形（普通否定）"],
    ["te", "て形"],
    ["ta", "た形（普通過去）"],
    ["potential", "可能形"],
    ["passive", "受身形（被動）"],
    ["causative", "使役形"],
    ["volitional", "意向形"],
    ["conditionalBa", "ば形（假定）"],
    ["tai", "たい形（想做）"]
  ];

  let quizDrillType = "all";

  function blankTargetRubySafe(jpWithRuby, targetPlain) {
    if (!jpWithRuby || !targetPlain) return null;
    const str = String(jpWithRuby);
    const re = new RegExp(RUBY_RE.source, "g");
    const tokens = [];
    let last = 0;
    let m;
    while ((m = re.exec(str)) !== null) {
      if (m.index > last) {
        for (const ch of str.slice(last, m.index)) tokens.push({ raw: ch, plain: ch });
      }
      tokens.push({ raw: m[0], plain: m[1] });
      last = m.index + m[0].length;
    }
    if (last < str.length) {
      for (const ch of str.slice(last)) tokens.push({ raw: ch, plain: ch });
    }
    for (let i = 0; i < tokens.length; i++) {
      let acc = "";
      for (let j = i; j < tokens.length; j++) {
        acc += tokens[j].plain;
        if (acc === targetPlain) {
          return (
            tokens.slice(0, i).map((t) => t.raw).join("") +
            "（　）" +
            tokens.slice(j + 1).map((t) => t.raw).join("")
          );
        }
        if (acc.length >= targetPlain.length) break;
      }
    }
    return null;
  }

  const DRILL_ADJS = [
    { id: "takai", dict: "高い", rd: "たかい", type: "i", level: "N5", m: "高／貴" },
    { id: "yasui", dict: "安い", rd: "やすい", type: "i", level: "N5", m: "平" },
    { id: "oishii", dict: "美味しい", rd: "おいしい", type: "i", level: "N5", m: "好食" },
    { id: "atarashii", dict: "新しい", rd: "あたらしい", type: "i", level: "N5", m: "新" },
    { id: "isogashii", dict: "忙しい", rd: "いそがしい", type: "i", level: "N5", m: "忙" },
    { id: "ii", dict: "いい", rd: "いい", type: "i", level: "N5", m: "好（例外：よ〜）" },
    { id: "kirei", dict: "きれい", rd: "きれい", type: "na", level: "N5", m: "靚／乾淨" },
    { id: "shizuka", dict: "静か", rd: "しずか", type: "na", level: "N5", m: "靜" },
    { id: "genki", dict: "元気", rd: "げんき", type: "na", level: "N5", m: "精神" },
    { id: "suki", dict: "好き", rd: "すき", type: "na", level: "N5", m: "鍾意" },
    { id: "kirai", dict: "嫌い", rd: "きらい", type: "na", level: "N5", m: "討厭" },
    { id: "yuumei", dict: "有名", rd: "ゆうめい", type: "na", level: "N5", m: "出名" },
    { id: "kakkoii", dict: "かっこいい", rd: "かっこいい", type: "i", level: "N4", m: "型仔（例外：かっこよ〜）" },
    { id: "yasashii", dict: "優しい", rd: "やさしい", type: "i", level: "N4", m: "溫柔" },
    { id: "kibishii", dict: "厳しい", rd: "きびしい", type: "i", level: "N4", m: "嚴格" },
    { id: "mezurashii", dict: "珍しい", rd: "めずらしい", type: "i", level: "N4", m: "罕見" },
    { id: "benri", dict: "便利", rd: "べんり", type: "na", level: "N4", m: "方便" },
    { id: "kantan", dict: "簡単", rd: "かんたん", type: "na", level: "N4", m: "簡單" },
    { id: "taisetsu", dict: "大切", rd: "たいせつ", type: "na", level: "N4", m: "重要" },
    { id: "anzen", dict: "安全", rd: "あんぜん", type: "na", level: "N4", m: "安全" },
    { id: "surudoi", dict: "鋭い", rd: "するどい", type: "i", level: "N3", m: "銳利" },
    { id: "shitashii", dict: "親しい", rd: "したしい", type: "i", level: "N3", m: "親近" },
    { id: "tokui", dict: "得意", rd: "とくい", type: "na", level: "N3", m: "擅長" },
    { id: "nigate", dict: "苦手", rd: "にがて", type: "na", level: "N3", m: "唔擅長" },
    { id: "fukuzatsu", dict: "複雑", rd: "ふくざつ", type: "na", level: "N3", m: "複雜" },
    { id: "shoujiki", dict: "正直", rd: "しょうじき", type: "na", level: "N3", m: "老實" },
    { id: "teinei", dict: "丁寧", rd: "ていねい", type: "na", level: "N3", m: "有禮／細心" },
    { id: "urayamashii", dict: "羨ましい", rd: "うらやましい", type: "i", level: "N2", m: "羨慕" },
    { id: "ayashii", dict: "怪しい", rd: "あやしい", type: "i", level: "N2", m: "可疑" },
    { id: "tashika", dict: "確か", rd: "たしか", type: "na", level: "N2", m: "確實" },
    { id: "kuchioshii", dict: "悔しい", rd: "くやしい", type: "i", level: "N2", m: "唔甘心" },
    { id: "kenkyo", dict: "謙虚", rd: "けんきょ", type: "na", level: "N1", m: "謙虛" },
    { id: "kuchikatai", dict: "乏しい", rd: "とぼしい", type: "i", level: "N1", m: "缺乏" }
  ];

  const ADJ_FORMS = [
    { key: "neg", label: "否定形（〜くない／〜じゃない）" },
    { key: "past", label: "過去形（〜かった／〜だった）" },
    { key: "pastNeg", label: "過去否定（〜くなかった／〜じゃなかった）" },
    { key: "te", label: "て形（連接）" },
    { key: "ba", label: "ば形（假定）" }
  ];

  function conjAdj(a, formKey) {
    if (a.type === "i") {
      let stem;
      if (a.dict === "いい") stem = "よ";
      else if (a.dict === "かっこいい") stem = "かっこよ";
      else stem = a.dict.slice(0, -1);
      if (formKey === "neg") return stem + "くない";
      if (formKey === "past") return stem + "かった";
      if (formKey === "pastNeg") return stem + "くなかった";
      if (formKey === "te") return stem + "くて";
      if (formKey === "ba") return stem + "ければ";
    } else {
      const stem = a.dict;
      if (formKey === "neg") return stem + "じゃない";
      if (formKey === "past") return stem + "だった";
      if (formKey === "pastNeg") return stem + "じゃなかった";
      if (formKey === "te") return stem + "で";
      if (formKey === "ba") return stem + "なら";
    }
    return a.dict;
  }

  function adjDistractors(a, formKey, ans) {
    const cands = new Set();
    if (a.type === "i") {
      const rawStem = a.dict.slice(0, -1);
      if (a.dict === "いい" || a.dict === "かっこいい") {
        cands.add(rawStem + "くない");
        cands.add(rawStem + "かった");
        cands.add(rawStem + "くて");
        cands.add(rawStem + "ければ");
      }
      cands.add(a.dict + "じゃない");
      cands.add(a.dict + "だった");
      cands.add(a.dict + "で");
      for (const f of ADJ_FORMS) {
        if (f.key !== formKey) cands.add(conjAdj(a, f.key));
      }
    } else {
      cands.add(a.dict + "くない");
      cands.add(a.dict + "かった");
      cands.add(a.dict + "くて");
      cands.add(a.dict + "ければ");
      for (const f of ADJ_FORMS) {
        if (f.key !== formKey) cands.add(conjAdj(a, f.key));
      }
    }
    cands.delete(ans);
    return shuffle(Array.from(cands)).slice(0, 3);
  }

  function buildAdjDrillQuestions(level, count) {
    const pool = level === "ALL" ? DRILL_ADJS : DRILL_ADJS.filter((a) => a.level === level);
    const src = pool.length ? pool : DRILL_ADJS;
    const combos = [];
    for (const a of src) {
      for (const f of ADJ_FORMS) combos.push({ a, f });
    }
    return shuffle(combos).slice(0, count).map(({ a, f }) => {
      const ans = conjAdj(a, f.key);
      const dist = adjDistractors(a, f.key, ans);
      const isIrreg = a.dict === "いい" || a.dict === "かっこいい";
      const explain = a.type === "i"
        ? (isIrreg
            ? `「${a.dict}」屬例外い形容詞，詞幹要改為「${a.dict === "いい" ? "よ" : "かっこよ"}」再接活用，所以係「${ans}」。`
            : `「${a.dict}」係い形容詞（去い加活用尾），${f.label}為「${ans}」。`)
        : `「${a.dict}」係な形容詞（即使尾音有い亦唔係い形容詞），${f.label}為「${ans}」。`;
      return {
        id: `drill:adj:${a.id}:${f.key}`,
        typeLabel: `形容詞活用・${a.level}`,
        prompt: `「${a.dict}${a.rd !== a.dict ? `[${a.rd}]` : ""}」（${a.m}）嘅「${f.label}」係？`,
        options: shuffle([ans, ...dist]),
        answer: ans,
        explain,
        speak: ans
      };
    });
  }

  const DRILL_KEIGO = [
    { id: "iku-sonkei", level: "N4", plain: "行[い]く／来[く]る／いる", kind: "尊敬語", ans: "いらっしゃる", opp: "参る", note: "對長輩或客人講「去／嚟／喺度」用尊敬語いらっしゃる。" },
    { id: "iku-kenjo", level: "N4", plain: "行[い]く／来[く]る", kind: "謙讓語", ans: "参[まい]る", opp: "いらっしゃる", note: "講自己去或嚟時貶低自己用謙讓語参る（まいり）。" },
    { id: "iru-kenjo", level: "N4", plain: "いる", kind: "謙讓語", ans: "おる", opp: "いらっしゃる", note: "謙讓語「おる」常用於「〜ております」講自己喺度或狀態。" },
    { id: "suru-sonkei", level: "N4", plain: "する", kind: "尊敬語", ans: "なさる", opp: "いたす", note: "對方做某事用尊敬語なさる（例：どうなさいますか）。" },
    { id: "suru-kenjo", level: "N4", plain: "する", kind: "謙讓語", ans: "いたす", opp: "なさる", note: "自己做某事用謙讓語いたす（例：確認いたします）。" },
    { id: "iu-sonkei", level: "N4", plain: "言[い]う", kind: "尊敬語", ans: "おっしゃる", opp: "申す", note: "長輩或客人講嘢用尊敬語おっしゃる。" },
    { id: "iu-kenjo", level: "N4", plain: "言[い]う", kind: "謙讓語", ans: "申[もう]す", opp: "おっしゃる", note: "自稱姓名或自己講法用謙讓語申す（例：田中と申します）。" },
    { id: "miru-sonkei", level: "N4", plain: "見[み]る", kind: "尊敬語", ans: "ご覧[らん]になる", opp: "拝見する", note: "請對方睇用尊敬語ご覧になる（ごらんになる）。" },
    { id: "miru-kenjo", level: "N4", plain: "見[み]る", kind: "謙讓語", ans: "拝見[はいけん]する", opp: "ご覧になる", note: "自己睇對方嘅資料或作品用謙讓語拝見する。" },
    { id: "taberu-sonkei", level: "N4", plain: "食[た]べる／飲[の]む", kind: "尊敬語", ans: "召[め]し上[あ]がる", opp: "いただく", note: "請對方食或飲用尊敬語召し上がる（めしあがる）。" },
    { id: "taberu-kenjo", level: "N4", plain: "食[た]べる／飲[の]む", kind: "謙讓語", ans: "いただく", opp: "召し上がる", note: "自己食、飲或收受時用謙讓語いただく。" },
    { id: "shiru-sonkei", level: "N3", plain: "知[し]っている", kind: "尊敬語", ans: "ご存[ぞん]じだ", opp: "存じ上げる", note: "問對方識唔識／知唔知用「ご存じですか」。" },
    { id: "shiru-kenjo", level: "N3", plain: "知[し]っている", kind: "謙讓語", ans: "存[ぞん]じ上[あ]げる", opp: "ご存じだ", note: "認識對方或知道對方事蹟用謙讓語存じ上げる。" },
    { id: "kiku-kenjo", level: "N3", plain: "聞[き]く／尋[たず]ねる", kind: "謙讓語", ans: "伺[うかが]う", opp: "お聞きになる", note: "向人請教、打聽或拜訪用謙讓語伺う（うかがう）。" },
    { id: "ageru-kenjo", level: "N3", plain: "あげる", kind: "謙讓語", ans: "差[さ]し上[あ]げる", opp: "くださる", note: "自己送嘢畀上級或客人用謙讓語差し上げる。" },
    { id: "kureru-sonkei", level: "N4", plain: "くれる", kind: "尊敬語", ans: "くださる", opp: "差し上げる", note: "長輩或客人畀自己嘢或幫忙做某事用尊敬語くださる。" },
    { id: "yomu-kenjo", level: "N2", plain: "読[よ]む", kind: "謙讓語", ans: "拝読[はいどく]する", opp: "お読みになる", note: "拜讀對方嘅信件或著作用謙讓語拝読する。" },
    { id: "au-kenjo", level: "N3", plain: "会[あ]う", kind: "謙讓語", ans: "お目[め]にかかる", opp: "お会いになる", note: "自己見長輩或客人用謙讓語「お目にかかる」。" },
    { id: "neru-sonkei", level: "N3", plain: "寝[ね]る", kind: "尊敬語", ans: "お休[やす]みになる", opp: "休ませていただく", note: "對對方講瞓覺或休息用尊敬語「お休みになる」。" },
    { id: "kiru-sonkei", level: "N2", plain: "着[き]る", kind: "尊敬語", ans: "お召[め]しになる", opp: "着用する", note: "指尊長著衫用尊敬語「お召しになる」。" },
    { id: "morau-kenjo", level: "N2", plain: "もらう", kind: "謙讓語", ans: "頂戴[ちょうだい]する", opp: "お受け取りになる", note: "收受尊長給予之物用較書面嘅謙讓語「頂戴する」。" },
    { id: "kiku-sonkei", level: "N2", plain: "聞[き]く（音樂／演講）", kind: "謙讓語", ans: "拝聴[はいちょう]する", opp: "お聞きになる", note: "恭敬聆聽對方發言或演奏用謙讓語「拝聴する」。" },
    { id: "shinu-sonkei", level: "N2", plain: "死[し]ぬ", kind: "尊敬語", ans: "お亡[な]くなりになる", opp: "他界する", note: "委婉敬稱他人離世用「お亡くなりになる」。" },
    { id: "uketsukeru-kenjo", level: "N1", plain: "受[う]け取[と]る／聞[き]く", kind: "謙讓語", ans: "拝受[はいじゅ]する", opp: "お受け取りになる", note: "書面正式接收尊長信件或物件用謙讓語「拝受する」。" }
  ];

  function buildKeigoDrillQuestions(level, count) {
    const pool = level === "ALL" ? DRILL_KEIGO : DRILL_KEIGO.filter((k) => k.level === level);
    const src = pool.length ? pool : DRILL_KEIGO;
    const allForms = DRILL_KEIGO.map((k) => stripRuby(k.ans));
    return shuffle(src).slice(0, count).map((k) => {
      const ansPlain = stripRuby(k.ans);
      const dist = [k.opp];
      for (const f of shuffle(allForms)) {
        if (f !== ansPlain && !dist.includes(f)) {
          dist.push(f);
          if (dist.length === 3) break;
        }
      }
      return {
        id: `drill:keigo:${k.id}`,
        typeLabel: `敬語轉換・${k.level}`,
        prompt: `「${k.plain}」嘅「${k.kind}」係邊個？`,
        options: shuffle([k.ans, ...dist]),
        answer: k.ans,
        explain: k.note,
        speak: ansPlain
      };
    });
  }

  const DRILL_PARTICLES = [
    { id: "p-n5-1", level: "N5", prompt: "私[わたし]（　）学生[がくせい]です。", ans: "は", c: ["は", "を", "へ", "で"], speak: "わたしはがくせいです", explain: "「は」標示句子主題「至於我呢，係學生」。" },
    { id: "p-n5-2", level: "N5", prompt: "毎朝[まいあさ]パン（　）食[た]べます。", ans: "を", c: ["を", "に", "へ", "から"], speak: "まいあさぱんをたべます", explain: "「を」標示他動詞「食べる」嘅直接對象。" },
    { id: "p-n5-3", level: "N5", prompt: "図書館[としょかん]（　）本[ほん]を読[よ]みます。", ans: "で", c: ["で", "を", "へ", "が"], speak: "としょかんでほんをよみます", explain: "「で」標示進行動作（讀書）嘅場所。" },
    { id: "p-n5-4", level: "N5", prompt: "机[つくえ]の上[うえ]にペン（　）あります。", ans: "が", c: ["が", "を", "で", "へ"], speak: "つくえのうえにぺんがあります", explain: "存在句「〜に〜がある」用「が」標示存在主體。" },
    { id: "p-n5-5", level: "N5", prompt: "七時[しちじ]（　）起[お]きます。", ans: "に", c: ["に", "を", "で", "へ"], speak: "しちじにおきます", explain: "具體時間點「七時」後面接「に」。" },
    { id: "p-n5-6", level: "N5", prompt: "来週[らいしゅう]京都[きょうと]（　）行[い]きます。", ans: "へ", c: ["へ", "を", "で", "から"], speak: "らいしゅうきょうとへいきます", explain: "「へ」標示移動動詞「行く」嘅方向／目的地。" },
    { id: "p-n5-7", level: "N5", prompt: "友達[ともだち]（　）映画[えいが]を見[み]ました。", ans: "と", c: ["と", "を", "へ", "に"], speak: "ともだちとえいがをみました", explain: "「と」標示一齊做動作嘅同伴。" },
    { id: "p-n5-8", level: "N5", prompt: "九時[くじ]（　）五時[ごじ]まで働[はたら]きます。", ans: "から", c: ["から", "を", "へ", "に"], speak: "くじからごじまではたらきます", explain: "「〜から〜まで」表示時間起點到終點。" },
    { id: "p-n4-1", level: "N4", prompt: "バス（　）空港[くうこう]へ行[い]きます。", ans: "で", c: ["で", "を", "が", "へ"], speak: "ばすでくうこうへいきます", explain: "「で」標示交通工具／手段。" },
    { id: "p-n4-2", level: "N4", prompt: "電車[でんしゃ]（　）乗[の]ります。", ans: "に", c: ["に", "を", "で", "から"], speak: "でんしゃにのります", explain: "動詞「乗る」固定配助詞「に」標示乘搭對象。" },
    { id: "p-n4-3", level: "N4", prompt: "駅[えき]（　）降[お]ります。", ans: "で", c: ["で", "を", "へ", "と"], speak: "えきでおります", explain: "「（交通工具）を降りる」但落車地點／車站用「駅で降りる」。" },
    { id: "p-n4-4", level: "N4", prompt: "日本語[にほんご]（　）話[はな]せます。", ans: "が", c: ["が", "を", "に", "へ"], speak: "にほんごがはなせます", explain: "可能形「話せる」常用「が」標示能力對象。" },
    { id: "p-n4-5", level: "N4", prompt: "壁[かべ]にポスター（　）貼[は]ってあります。", ans: "が", c: ["が", "を", "で", "へ"], speak: "かべにぽすたーがはってあります", explain: "「〜てある」表示人為動作後留下嘅狀態，對象用「が」。" },
    { id: "p-n4-6", level: "N4", prompt: "雨[あめ]（　）中止[ちゅうし]になりました。", ans: "で", c: ["で", "を", "へ", "と"], speak: "あめでちゅうしになりました", explain: "「で」可標示導致結果（中止）嘅原因。" },
    { id: "p-n4-7", level: "N4", prompt: "終電[しゅうでん]（　）間[ま]に合[あ]いました。", ans: "に", c: ["に", "を", "で", "から"], speak: "しゅうでんにまにあいました", explain: "「〜に間に合う」固定配「に」表示趕得切嘅對象。" },
    { id: "p-n4-8", level: "N4", prompt: "家[いえ]から駅[えき]（　）歩[ある]いて十分[じゅっぷん]です。", ans: "まで", c: ["まで", "を", "が", "と"], speak: "いえからえきまであるいてじゅっぷんです", explain: "「から〜まで」表示空間起點到終點。" },
    { id: "p-n3-1", level: "N3", prompt: "先生[せんせい]（　）褒[ほ]められました。", ans: "に", c: ["に", "を", "で", "へ"], speak: "せんせいにほめられました", explain: "被動句用「に」標示動作施事者。" },
    { id: "p-n3-2", level: "N3", prompt: "母[はは]に手伝[てつだ]い（　）頼[たの]まれました。", ans: "を", c: ["を", "で", "へ", "から"], speak: "ははにてつだいをたのみました", explain: "「頼まれる」嘅請求內容「手伝い」用「を」標示。" },
    { id: "p-n3-3", level: "N3", prompt: "この曲[きょく]は若者[わかもの]（　）人気[にんき]があります。", ans: "に", c: ["に", "を", "へ", "から"], speak: "このきょくはわかものににんきがあります", explain: "「〜に人気がある」用「に」標示受邊個群體歡迎。" },
    { id: "p-n3-4", level: "N3", prompt: "地震[じしん]（　）電車[でんしゃ]が止[と]まりました。", ans: "で", c: ["で", "を", "に", "へ"], speak: "じしんででんしゃがとまりました", explain: "「で」標示自然災害或事故作為停駛原因。" },
    { id: "p-n3-5", level: "N3", prompt: "彼[かれ]の意見[いけん]（　）賛成[さんせい]です。", ans: "に", c: ["に", "を", "で", "から"], speak: "かれのいけんにさんせいです", explain: "「賛成する／賛成だ」固定配「に」表示贊成嘅對象。" },
    { id: "p-n3-6", level: "N3", prompt: "牛乳[ぎゅうにゅう]（　）チーズを作[つく]ります。", ans: "から", c: ["から", "を", "に", "へ"], speak: "ぎゅうにゅうからちーずをつくります", explain: "質變原料（睇唔出原本形態）常用「から」。" },
    { id: "p-n3-7", level: "N3", prompt: "木[き]（　）机[つくえ]を作[つく]りました。", ans: "で", c: ["で", "を", "に", "へ"], speak: "きでつくえをつくりました", explain: "物理材料（睇得出原本材質）用「で」。" },
    { id: "p-n3-8", level: "N3", prompt: "事故[じこ]（　）道[みち]が混[こ]んでいます。", ans: "で", c: ["で", "を", "へ", "まで"], speak: "じこでみちがこんでいます", explain: "「で」標示造成塞車嘅原因。" },
    { id: "p-n2-1", level: "N2", prompt: "計画[けいかく]（　）見直[みなお]す必要[ひつよう]があります。", ans: "を", c: ["を", "に", "で", "へ"], speak: "けいかくをみなおすひつようがあります", explain: "他動詞「見直す」嘅對象用「を」。" },
    { id: "p-n2-2", level: "N2", prompt: "結果[けっか]（　）満足[まんぞく]しています。", ans: "に", c: ["に", "を", "で", "へ"], speak: "けっかにまんぞくしています", explain: "「〜に満足する」固定配「に」標示感到滿意嘅對象。" },
    { id: "p-n2-3", level: "N2", prompt: "努力[どりょく]（　）実[みの]りました。", ans: "が", c: ["が", "を", "に", "へ"], speak: "どりょくがみのりました", explain: "自動詞「実る」（開花結果）嘅主語用「が」。" },
    { id: "p-n2-4", level: "N2", prompt: "詳細[しょうさい]はメール（　）お知[し]らせします。", ans: "で", c: ["で", "を", "が", "へ"], speak: "しょうさいはめーるでおしらせします", explain: "「で」標示通知嘅媒介／工具（電郵）。" },
    { id: "p-n2-5", level: "N2", prompt: "昨日[きのう]のこと（　）思[おも]い出[だ]しました。", ans: "を", c: ["を", "に", "で", "へ"], speak: "きのうのことをおもいだしました", explain: "「思い出す」係他動詞，諗起嘅內容用「を」。" },
    { id: "p-n2-6", level: "N2", prompt: "彼[かれ]とは十年[じゅうねん]前[まえ]（　）知[し]り合[あ]いです。", ans: "から", c: ["から", "を", "へ", "まで"], speak: "かれとはじゅうねんまえからしりあいです", explain: "「から」標示狀態持續至今嘅起點。" },
    { id: "p-n2-7", level: "N2", prompt: "全員[ぜんいん]（　）協力[きょうりょく]し合[あ]いました。", ans: "で", c: ["で", "を", "へ", "から"], speak: "ぜんいんできょうりょくしあいました", explain: "「全員で」用「で」標示共同行動嘅範圍／人數。" },
    { id: "p-n2-8", level: "N2", prompt: "夕方[ゆうがた]（　）雨[あめ]が降[ふ]り続[つづ]きました。", ans: "まで", c: ["まで", "を", "に", "へ"], speak: "ゆうがたまであめがふりつづきました", explain: "「まで」標示持續動作「降る」嘅終點。" },
    { id: "p-n1-1", level: "N1", prompt: "真相[しんそう]（　）明[あき]らかになりました。", ans: "が", c: ["が", "を", "で", "へ"], speak: "しんそうがあきらかになりました", explain: "自動詞表現「明らかになる」嘅主語用「が」。" },
    { id: "p-n1-2", level: "N1", prompt: "予算[よさん]（　）見直[みなお]しを図[はか]ります。", ans: "の", c: ["の", "を", "で", "へ"], speak: "よさんのみなおしをはかります", explain: "名詞「予算」與名詞「見直し」之間用「の」連接。" },
    { id: "p-n1-3", level: "N1", prompt: "住民[じゅうみん]の要望[ようぼう]（　）応[こた]えます。", ans: "に", c: ["に", "を", "で", "から"], speak: "じゅうみんのようぼうにこたえます", explain: "「〜に応える」固定配「に」表示回應要求／期待。" },
    { id: "p-n1-4", level: "N1", prompt: "長[なが]い議論[ぎろん]（　）結論[けつろん]に至[いた]りました。", ans: "で", c: ["で", "を", "へ", "と"], speak: "ながいぎろんでけつろんにいたりました", explain: "「で」標示經過討論後達成結論嘅途徑／過程。" },
    { id: "p-n1-5", level: "N1", prompt: "彼[かれ]の功績[こうせき]（　）たたえます。", ans: "を", c: ["を", "に", "で", "へ"], speak: "かれのこうせきをたたえます", explain: "他動詞「称える（たたえる）」嘅讚頌對象用「を」。" },
    { id: "p-n1-6", level: "N1", prompt: "深夜[しんや]（　）及[およ]ぶ会議[かいぎ]が続[つづ]きました。", ans: "に", c: ["に", "を", "で", "から"], speak: "しんやにおよぶかいぎがつづきました", explain: "「〜に及ぶ」固定配「に」表示波及／延續到深夜。" },
    { id: "p-n1-7", level: "N1", prompt: "この地方[ちほう]（　）伝[つた]わる祭[まつ]りです。", ans: "に", c: ["に", "を", "へ", "から"], speak: "このちほうにつたわるまつりです", explain: "「〜に伝わる」用「に」標示流傳存在嘅地域。" },
    { id: "p-n1-8", level: "N1", prompt: "最後[さいご]（　）諦[あきら]めずにやり抜[ぬ]きました。", ans: "まで", c: ["まで", "を", "で", "へ"], speak: "さいごまであきらめずにやりぬきました", explain: "「最後まで」固定配「まで」表示堅持到最後一刻。" }
  ];

  function buildParticleDrillQuestions(level, count) {
    const pool = level === "ALL" ? DRILL_PARTICLES : DRILL_PARTICLES.filter((p) => p.level === level);
    const src = pool.length ? pool : DRILL_PARTICLES;
    return shuffle(src).slice(0, count).map((p) => ({
      id: `drill:particle:${p.id}`,
      typeLabel: `助詞挖空・${p.level}`,
      prompt: `揀最合適嘅助詞：\n${p.prompt}`,
      options: shuffle(p.c),
      answer: p.ans,
      explain: p.explain,
      speak: p.speak
    }));
  }

  function buildClozeDrillQuestions(level, count) {
    const vPool = getCombinedVocab(level);
    const gPool = getCombinedGrammar(level);
    const items = [];

    for (const v of shuffle(vPool)) {
      if (items.length >= count * 3) break;
      const target = (v.jp || "").trim();
      if (target.length < 2 || !Array.isArray(v.ex) || !v.ex.length) continue;
      for (const pair of v.ex) {
        if (!pair || !pair[0]) continue;
        const blanked = blankTargetRubySafe(pair[0], target);
        if (!blanked) continue;
        const samePos = vPool.filter((x) => x.id !== v.id && x.jp && x.jp !== target && (!v.pos || x.pos === v.pos));
        const sameLvl = vPool.filter((x) => x.id !== v.id && x.jp && x.jp !== target);
        const dist = [];
        for (const cand of shuffle(samePos.length >= 6 ? samePos : sameLvl)) {
          if (!dist.includes(cand.jp)) {
            dist.push(cand.jp);
            if (dist.length === 3) break;
          }
        }
        if (dist.length < 3) continue;
        items.push({
          id: `drill:cloze:${v.id}`,
          typeLabel: `例句挖空・${v.level}`,
          prompt: `揀最合適嘅詞語填入空位：\n${blanked}${pair[1] ? `\n（${pair[1]}）` : ""}`,
          options: shuffle([target, ...dist]),
          answer: target,
          explain: `${v.jp}（${v.kana}）：${v.meaning}`,
          speak: stripRuby(pair[0])
        });
        break;
      }
    }

    for (const g of shuffle(gPool)) {
      if (items.length >= count * 4) break;
      const rawPat = String(g.pattern || "").split(/[\/／]/)[0].replace(/[〜~～・\s]/g, "").trim();
      if (rawPat.length < 2 || !Array.isArray(g.ex) || !g.ex.length) continue;
      for (const pair of g.ex) {
        if (!pair || !pair[0]) continue;
        const blanked = blankTargetRubySafe(pair[0], rawPat);
        if (!blanked) continue;
        const dist = [];
        for (const cand of shuffle(gPool)) {
          const cPat = String(cand.pattern || "").split(/[\/／]/)[0].replace(/[〜~～・\s]/g, "").trim();
          if (cand.id !== g.id && cPat.length >= 2 && cPat !== rawPat && !dist.includes(cPat)) {
            dist.push(cPat);
            if (dist.length === 3) break;
          }
        }
        if (dist.length < 3) continue;
        items.push({
          id: `drill:cloze:${g.id}`,
          typeLabel: `例句挖空・${g.level}`,
          prompt: `揀最合適嘅句型填入空位：\n${blanked}${pair[1] ? `\n（${pair[1]}）` : ""}`,
          options: shuffle([rawPat, ...dist]),
          answer: rawPat,
          explain: `${g.pattern}：${g.meaning}`,
          speak: stripRuby(pair[0])
        });
        break;
      }
    }

    return shuffle(items).slice(0, count);
  }

  window.__nihongoDrill = {
    blankTargetRubySafe,
    buildAdjDrillQuestions,
    buildKeigoDrillQuestions,
    buildParticleDrillQuestions,
    buildClozeDrillQuestions
  };

  // ---- INDEPENDENT JLPT MOCK EXAM CONTROLLER ----
  const MOCK_LEVELS = ["n5", "n4", "n3", "n2", "n1"];
  const MOCK_LEVEL_META = {
    n5: "40 分鐘限時 · 30 題（文字語彙 15／文法 10／讀解 5，無聽解）· 錯題自動入錯題本與 SRS",
    n4: "45 分鐘限時 · 35 題（文字語彙 15／文法 10／讀解 10，無聽解）· 錯題自動入錯題本與 SRS",
    n3: "50 分鐘限時 · 40 題（文字語彙 18／文法 12／讀解 10，無聽解）· 錯題自動入錯題本與 SRS",
    n2: "60 分鐘限時 · 45 題（文字語彙 20／文法 15／讀解 10，無聽解）· 錯題自動入錯題本與 SRS",
    n1: "60 分鐘限時 · 45 題（文字語彙 20／文法 15／讀解 10，無聽解）· 錯題自動入錯題本與 SRS"
  };
  function mockNormLevel(lv) {
    const s = String(lv || "").toLowerCase();
    return MOCK_LEVELS.includes(s) ? s : "n1";
  }
  function mockStorageKey(lv) {
    return `nihongo:mock:${mockNormLevel(lv)}:01:v1`;
  }
  function mockPaperUrl(lv) {
    return `./data/jlpt-mock/${mockNormLevel(lv)}-01.json`;
  }
  let mockActiveLevel = "n1";
  let mockLoadSeq = 0;
  const mockPaperCache = {};
  let mockPaper = null;
  let mockDraft = null;
  let mockTimerId = null;
  let mockWarn5Done = false;
  let mockWarn1Done = false;
  let mockShowConfirm = false;
  let mockDrawerOpen = false;
  let mockShowPassageOnMobile = false;
  let mockStorageWarned = false;

  function mockNewAttemptId() {
    return "att-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  }

  function mockReadDraft(lv = mockActiveLevel) {
    try {
      const raw = localStorage.getItem(mockStorageKey(lv));
      if (!raw) return null;
      const d = JSON.parse(raw);
      return d && typeof d === "object" ? d : null;
    } catch (e) {
      return null;
    }
  }

  function mockWriteDraft(draft, lv = mockActiveLevel) {
    try {
      localStorage.setItem(mockStorageKey(lv), JSON.stringify(draft));
      return true;
    } catch (e) {
      if (!mockStorageWarned) {
        mockStorageWarned = true;
        showToast("瀏覽器儲存空間受限，作答暫留於目前畫面（重整後無法續考）。");
      }
      return false;
    }
  }

  function mockFormatDisplay(msRemaining) {
    // E-ink: minute granularity only, so the screen repaints once a minute.
    // Internal ticking/timeout/pause logic is untouched and stays exact.
    if (window.NihongoEink && window.NihongoEink.isOn()) {
      return "剩 " + Math.max(1, Math.ceil(Math.max(0, msRemaining) / 60000)) + " 分鐘";
    }
    return mockFormatMMSS(msRemaining);
  }
  function mockFormatMMSS(msRemaining) {
    const secs = Math.ceil(Math.max(0, msRemaining) / 1000);
    const mm = String(Math.floor(secs / 60)).padStart(2, "0");
    const ss = String(secs % 60).padStart(2, "0");
    return `${mm}:${ss}`;
  }

  function mockStopTimer() {
    if (mockTimerId) {
      clearInterval(mockTimerId);
      mockTimerId = null;
    }
  }

  function mockSettleAndSubmit(reason) {
    if (!mockPaper || !mockDraft) return;
    mockStopTimer();
    mockShowConfirm = false;
    const lockedAnswers = Object.assign({}, mockDraft.answers || {});
    state.mockSettled = state.mockSettled || {};
    if (state.mockSettled[mockPaper.id] !== mockDraft.attemptId) {
      const byId = new Map((mockPaper.passages || []).map((p) => [p.id, p]));
      for (const q of mockPaper.questions || []) {
        const idx = lockedAnswers[q.id];
        const ok = Number.isInteger(idx) && idx >= 0 && idx < 4 && q.options[idx] === q.answer;
        recordAnswerStat(q.typeLabel, ok);
        if (ok) continue;
        const p = byId.get(q.passageId);
        const prompt = [q.instruction, ...(p ? [p.title, ...p.paragraphs] : []), q.prompt]
          .map((s) => stripRuby(s))
          .join("\n");
        const w = {
          id: q.id,
          level: mockPaper.level,
          typeLabel: q.typeLabel,
          tags: q.tags,
          prompt,
          options: q.options.map((s) => stripRuby(s)),
          answer: stripRuby(q.answer),
          explain: q.explain,
          speak: ""
        };
        state.wrong = (state.wrong || []).filter((x) => x.id !== w.id);
        state.wrong.push(w);
      }
      state.wrong = (state.wrong || []).slice(-300);
      state.mockSettled[mockPaper.id] = mockDraft.attemptId;
      syncWrongToSrs();
      saveState();
      updateSrsBadges();
      renderProgress();
    }
    mockDraft.status = "submitted";
    mockDraft.submittedAt = Date.now();
    mockWriteDraft(mockDraft, mockActiveLevel);
    if (reason === "timeout") showToast("作答時間已到，系統已自動交卷。");
    renderMockExam();
  }

  function mockTick() {
    if (!mockPaper || !mockDraft || mockDraft.status !== "in_progress") return;
    const rem = mockDraft.deadlineAt - Date.now();
    if (rem <= 0) {
      mockSettleAndSubmit("timeout");
      return;
    }
    if (!mockWarn5Done && rem <= 5 * 60 * 1000) {
      mockWarn5Done = true;
      showToast("模擬試卷餘下不足 5 分鐘！");
    }
    if (!mockWarn1Done && rem <= 60 * 1000) {
      mockWarn1Done = true;
      showToast("最後 1 分鐘！系統將於夠鐘時自動交卷。");
    }
    const tEl = document.getElementById("mockTimerText");
    if (tEl) {
      const txt = mockFormatDisplay(rem);
      if (tEl.textContent !== txt) tEl.textContent = txt;
      tEl.classList.toggle("warn", rem <= 5 * 60 * 1000);
    }
  }

  function mockStartTimer() {
    mockStopTimer();
    mockTick();
    mockTimerId = setInterval(mockTick, 1000);
  }

  function mockSaveAndClearInMemory() {
    if (mockDraft && mockDraft.status === "in_progress") {
      // 切卷／離開時暫停計時：記低剩餘時間，返嚟續考先再倒數。
      mockDraft.remainingMs = Math.max(0, (mockDraft.deadlineAt || Date.now()) - Date.now());
      mockDraft.paused = true;
      mockWriteDraft(mockDraft, mockActiveLevel);
    }
    mockStopTimer();
    mockPaper = null;
    mockDraft = null;
    mockWarn5Done = false;
    mockWarn1Done = false;
    mockShowConfirm = false;
    mockDrawerOpen = false;
    mockShowPassageOnMobile = false;
  }

  function mockSyncEntryDesc() {
    const sel = document.getElementById("mockLevelSelect");
    const desc = document.getElementById("mockExamEntryDesc");
    if (!sel || !desc) return;
    const lv = mockNormLevel(sel.value);
    desc.textContent = MOCK_LEVEL_META[lv] || MOCK_LEVEL_META.n1;
  }

  function mockBeginAttempt() {
    const now = Date.now();
    mockWarn5Done = false;
    mockWarn1Done = false;
    mockShowConfirm = false;
    mockDrawerOpen = false;
    mockShowPassageOnMobile = false;
    mockDraft = {
      attemptId: mockNewAttemptId(),
      paperId: mockPaper.id,
      revision: mockPaper.revision,
      startedAt: now,
      deadlineAt: now + (mockPaper.durationSeconds || 3600) * 1000,
      currentNo: 1,
      answers: {},
      flags: [],
      status: "in_progress"
    };
    mockWriteDraft(mockDraft, mockActiveLevel);
    mockStartTimer();
    renderMockExam();
  }

  function closeMockExam() {
    mockLoadSeq += 1;
    mockSaveAndClearInMemory();
    const box = document.getElementById("mockExam");
    const wrap = document.querySelector("#tab-quiz .quiz-wrap");
    const entry = document.getElementById("mockExamEntryBar");
    if (box) {
      box.style.display = "none";
      box.innerHTML = "";
    }
    if (wrap) wrap.style.display = "";
    if (entry) entry.style.display = "flex";
  }

  async function openMockExam(requestedLevel) {
    const sel = document.getElementById("mockLevelSelect");
    const targetLv = mockNormLevel(requestedLevel || sel?.value || mockActiveLevel);
    mockSaveAndClearInMemory();
    mockActiveLevel = targetLv;
    if (sel) sel.value = targetLv;
    mockSyncEntryDesc();

    const box = document.getElementById("mockExam");
    const wrap = document.querySelector("#tab-quiz .quiz-wrap");
    const entry = document.getElementById("mockExamEntryBar");
    if (!box) return;
    if (wrap) wrap.style.display = "none";
    if (entry) entry.style.display = "none";
    box.style.display = "block";
    box.innerHTML = `<div class="card">載入 JLPT ${esc(targetLv.toUpperCase())} 模擬試卷中…</div>`;

    const seq = ++mockLoadSeq;
    let paper = mockPaperCache[targetLv] || null;
    try {
      if (!paper) {
        paper = await fetchJSON(mockPaperUrl(targetLv));
      }
    } catch (e) {
      if (seq !== mockLoadSeq) return;
      box.innerHTML = '<div class="card"><p>未能載入試卷，請檢查網路或離線快取。</p><button type="button" class="btn" id="mockBackBtn">返回小測驗</button></div>';
      document.getElementById("mockBackBtn")?.addEventListener("click", closeMockExam);
      return;
    }
    if (seq !== mockLoadSeq) return;
    if (!paper || paper.id !== `mock:${targetLv}:01` || !Number.isInteger(paper.revision)) {
      box.innerHTML = '<div class="card"><p>試卷資料格式異常，請稍後再試。</p><button type="button" class="btn" id="mockBackBtn">返回小測驗</button></div>';
      document.getElementById("mockBackBtn")?.addEventListener("click", closeMockExam);
      return;
    }
    mockPaperCache[targetLv] = paper;
    mockPaper = paper;

    const saved = mockReadDraft(targetLv);
    const samePaper = !saved?.paperId || saved.paperId === mockPaper.id;
    if (saved && samePaper && saved.revision === mockPaper.revision && saved.status === "in_progress") {
      mockDraft = saved;
      if (mockDraft.paused) {
        mockDraft.deadlineAt = Date.now() + Math.max(0, mockDraft.remainingMs || 0);
        mockDraft.paused = false;
        mockWriteDraft(mockDraft, targetLv);
      }
      if (mockDraft.deadlineAt <= Date.now()) {
        mockSettleAndSubmit("timeout");
        return;
      }
      mockStartTimer();
      renderMockExam();
      return;
    }
    if (saved && samePaper && saved.revision === mockPaper.revision && saved.status === "submitted") {
      mockDraft = saved;
      renderMockExam();
      return;
    }
    mockDraft = null;
    renderMockExam();
  }

  function renderMockExam() {
    const box = document.getElementById("mockExam");
    if (!box || !mockPaper) return;
    box.textContent = "";

    if (!mockDraft) {
      const saved = mockReadDraft(mockActiveLevel);
      const mismatchNote = saved && saved.revision !== mockPaper.revision
        ? '<p style="color:var(--primary); font-weight:700;">偵測到試卷已更新版本（v' + esc(mockPaper.revision) + '），舊作答紀錄不再適用，請重新開考。</p>'
        : "";
      const mins = Math.round((mockPaper.durationSeconds || 3600) / 60);
      const totalQ = (mockPaper.questions || []).length;
      const secSummary = (mockPaper.sections || []).map((s) => `${s.name} ${s.count}`).join("／");
      const card = document.createElement("div");
      card.className = "card";
      card.innerHTML = `
        <h2 style="margin:0 0 8px;">${esc(mockPaper.title)}</h2>
        ${mismatchNote}
        <ul style="margin:0 0 14px; padding-left:20px; line-height:1.7;">
          <li>限時：${mins} 分鐘（${totalQ} 題：${esc(secSummary)}，不設聽解）</li>
          <li>計時開始後就算切換分頁或暫時離開仍會繼續倒數，夠鐘自動交卷</li>
          <li>考試途中隱藏振假名、朗讀、拆句查詞及解析；交卷後統一顯示成績、解析與依據段落</li>
        </ul>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary" id="mockStartBtn">開始計時作答</button>
          <button type="button" class="btn" id="mockExitBtn">返回小測驗</button>
        </div>`;
      box.append(card);
      document.getElementById("mockStartBtn")?.addEventListener("click", mockBeginAttempt);
      document.getElementById("mockExitBtn")?.addEventListener("click", closeMockExam);
      return;
    }

    const qs = mockPaper.questions || [];
    const passagesById = new Map((mockPaper.passages || []).map((p) => [p.id, p]));

    if (mockDraft.status === "submitted") {
      const ansMap = mockDraft.answers || {};
      const secStats = {};
      const weakTags = {};
      let totalOk = 0, totalWrong = 0, totalBlank = 0;

      for (const sec of mockPaper.sections || []) {
        secStats[sec.name] = { ok: 0, wrong: 0, blank: 0, total: sec.count };
      }
      for (const q of qs) {
        const idx = ansMap[q.id];
        const has = Number.isInteger(idx) && idx >= 0 && idx < 4;
        const ok = has && q.options[idx] === q.answer;
        const st = secStats[q.section] || (secStats[q.section] = { ok: 0, wrong: 0, blank: 0, total: 0 });
        if (ok) {
          totalOk += 1;
          st.ok += 1;
        } else {
          if (has) { totalWrong += 1; st.wrong += 1; }
          else { totalBlank += 1; st.blank += 1; }
          const tag = (q.tags && q.tags[1]) || q.section;
          weakTags[tag] = (weakTags[tag] || 0) + 1;
        }
      }
      const pct = Math.round((totalOk / qs.length) * 100);
      const secHtml = Object.entries(secStats).map(([name, s]) =>
        `<div style="padding:8px 12px; border:1px solid var(--border); border-radius:10px;">
          <strong>${esc(name)}</strong>：${s.ok} / ${s.total} 題對（錯 ${s.wrong} · 未答 ${s.blank}）
        </div>`
      ).join("");
      const weakEntries = Object.entries(weakTags).sort((a, b) => b[1] - a[1]);
      const weakHtml = weakEntries.length
        ? `<div style="margin-top:10px; font-size:13px;"><strong>弱項考點統計：</strong>${weakEntries.map(([t, c]) => `${esc(t)}（${c}題）`).join("、")}</div>`
        : '<div style="margin-top:10px; font-size:13px; color:var(--success); font-weight:700;">全卷滿分！冇弱項考點。</div>';

      const headerCard = document.createElement("div");
      headerCard.className = "card";
      headerCard.style.marginBottom = "14px";
      headerCard.innerHTML = `
        <h2 style="margin:0 0 6px;">${esc(mockPaper.level)} 模擬試卷成績：${totalOk} / ${qs.length}（${pct}%）</h2>
        <p style="margin:0 0 10px; font-size:13px; color:var(--text-muted);">正確 ${totalOk} · 錯答 ${totalWrong} · 未答 ${totalBlank}（錯題及未答已收錄至錯題本與 SRS）</p>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:8px;">${secHtml}</div>
        ${weakHtml}
        <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:14px;">
          <button type="button" class="btn btn-primary" id="mockRetakeBtn">重考本卷</button>
          <button type="button" class="btn" id="mockBackQuizBtn">返回小測驗</button>
        </div>`;
      box.append(headerCard);

      const reviewWrap = document.createElement("div");
      for (const q of qs) {
        const idx = ansMap[q.id];
        const has = Number.isInteger(idx) && idx >= 0 && idx < 4;
        const chosen = has ? q.options[idx] : "（未答）";
        const ok = has && q.options[idx] === q.answer;
        const p = q.passageId ? passagesById.get(q.passageId) : null;
        const evSet = new Set(q.evidence || []);
        const pHtml = p
          ? `<details style="margin:8px 0;"><summary style="cursor:pointer; font-weight:600;">查看原文及依據段落（${renderRuby(p.title)}）</summary><div class="mock-passage" style="margin-top:8px;">${p.paragraphs.map((para, pi) => `<p class="${evSet.has(pi + 1) ? "mock-evidence" : ""}">${renderRuby(para)}</p>`).join("")}</div></details>`
          : "";
        const item = document.createElement("div");
        item.className = "card";
        item.style.marginBottom = "10px";
        item.innerHTML = `
          <div style="display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap; font-size:13px;">
            <strong>第 ${q.no} 題 · ${esc(q.section)}（${esc((q.tags && q.tags[1]) || q.format)}）</strong>
            <span style="font-weight:700; color:${ok ? "var(--success)" : "var(--primary)"};">${ok ? "✓ 答啱" : has ? "✗ 答錯" : "✗ 未答"}</span>
          </div>
          <div class="mock-prompt">${renderRuby(q.prompt)}</div>
          ${pHtml}
          <div style="font-size:14px; margin:6px 0;">你的選擇：${has ? renderRuby(chosen) : "（未答）"} ｜ 正解：<strong style="color:var(--success);">${renderRuby(q.answer)}</strong></div>
          <div style="font-size:13px; color:var(--text-muted);">${esc(q.explain)}</div>`;
        reviewWrap.append(item);
      }
      box.append(reviewWrap);
      document.getElementById("mockRetakeBtn")?.addEventListener("click", mockBeginAttempt);
      document.getElementById("mockBackQuizBtn")?.addEventListener("click", closeMockExam);
      return;
    }

    const curNo = Math.min(qs.length, Math.max(1, Number(mockDraft.currentNo) || 1));
    const q = qs[curNo - 1];
    const ansMap = mockDraft.answers || {};
    const flagSet = new Set(mockDraft.flags || []);
    const answeredCount = Object.keys(ansMap).filter((k) => Number.isInteger(ansMap[k])).length;

    const topbar = document.createElement("div");
    topbar.className = "mock-topbar";
    const leftInfo = document.createElement("div");
    leftInfo.style.cssText = "display:flex; align-items:center; gap:10px; flex-wrap:wrap;";
    const timerSpan = document.createElement("span");
    timerSpan.id = "mockTimerText";
    timerSpan.className = "mock-timer";
    const rem = mockDraft.deadlineAt - Date.now();
    timerSpan.textContent = mockFormatDisplay(rem);
    if (rem <= 5 * 60 * 1000) timerSpan.classList.add("warn");
    const lvBadge = document.createElement("span");
    lvBadge.className = "tag";
    lvBadge.textContent = mockPaper.level || mockActiveLevel.toUpperCase();
    const progSpan = document.createElement("span");
    progSpan.style.fontSize = "13px";
    progSpan.textContent = `第 ${curNo} / ${qs.length} 題 · 已答 ${answeredCount} / ${qs.length}`;
    leftInfo.append(lvBadge, timerSpan, progSpan);

    const rightBtns = document.createElement("div");
    rightBtns.style.cssText = "display:flex; gap:6px; flex-wrap:wrap;";
    const drawerBtn = document.createElement("button");
    drawerBtn.type = "button";
    drawerBtn.className = "btn";
    drawerBtn.textContent = mockDrawerOpen ? "收起題號" : "題號導航";
    drawerBtn.onclick = () => { mockDrawerOpen = !mockDrawerOpen; renderMockExam(); };
    const submitOpenBtn = document.createElement("button");
    submitOpenBtn.type = "button";
    submitOpenBtn.className = "btn btn-primary";
    submitOpenBtn.textContent = "交卷";
    submitOpenBtn.onclick = () => { mockShowConfirm = true; renderMockExam(); };
    const leaveBtn = document.createElement("button");
    leaveBtn.type = "button";
    leaveBtn.className = "btn";
    leaveBtn.textContent = "暫離";
    leaveBtn.onclick = closeMockExam;
    rightBtns.append(drawerBtn, submitOpenBtn, leaveBtn);
    topbar.append(leftInfo, rightBtns);
    box.append(topbar);

    const drawer = document.createElement("div");
    drawer.className = `card mock-drawer${mockDrawerOpen ? " open" : ""}`;
    let offset = 0;
    for (const sec of mockPaper.sections || []) {
      const secTitle = document.createElement("div");
      secTitle.style.cssText = "font-size:13px; font-weight:700; margin-top:6px;";
      secTitle.textContent = `${sec.name}（${sec.count} 題）`;
      const grid = document.createElement("div");
      grid.className = "mock-nav-grid";
      for (let i = 0; i < sec.count; i++) {
        const itemQ = qs[offset + i];
        if (!itemQ) continue;
        const b = document.createElement("button");
        b.type = "button";
        b.className = "mock-nav-btn";
        const isAns = Number.isInteger(ansMap[itemQ.id]);
        const isFlag = flagSet.has(itemQ.id);
        if (isAns) b.classList.add("answered");
        if (isFlag) b.classList.add("flagged");
        if (itemQ.no === curNo) b.classList.add("current");
        b.textContent = (isFlag ? "★" : "") + itemQ.no;
        b.onclick = () => {
          mockDraft.currentNo = itemQ.no;
          mockShowConfirm = false;
          mockWriteDraft(mockDraft);
          renderMockExam();
        };
        grid.append(b);
      }
      offset += sec.count;
      drawer.append(secTitle, grid);
    }
    box.append(drawer);

    if (mockShowConfirm) {
      const unans = qs.filter((x) => !Number.isInteger(ansMap[x.id]));
      const flagged = qs.filter((x) => flagSet.has(x.id));
      const conf = document.createElement("div");
      conf.className = "card";
      conf.style.cssText = "margin-bottom:12px; border:2px solid var(--primary);";
      const h = document.createElement("h3");
      h.style.margin = "0 0 8px";
      h.textContent = "確定要交卷？";
      const p1 = document.createElement("p");
      p1.style.margin = "0 0 8px";
      p1.textContent = unans.length
        ? `尚有 ${unans.length} 題未作答（未答計零分並收入錯題本）：第 ${unans.map((x) => x.no).join("、")} 題`
        : `所有 ${qs.length} 題均已作答！`;
      conf.append(h, p1);
      if (flagged.length) {
        const p2 = document.createElement("p");
        p2.style.margin = "0 0 10px";
        p2.textContent = `已標記待覆檢：第 ${flagged.map((x) => x.no).join("、")} 題`;
        conf.append(p2);
      }
      const btnRow = document.createElement("div");
      btnRow.style.cssText = "display:flex; gap:8px; flex-wrap:wrap;";
      const okBtn = document.createElement("button");
      okBtn.type = "button";
      okBtn.className = "btn btn-primary";
      okBtn.textContent = "確認交卷";
      okBtn.onclick = () => mockSettleAndSubmit("manual");
      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn";
      cancelBtn.textContent = "返去繼續作答";
      cancelBtn.onclick = () => { mockShowConfirm = false; renderMockExam(); };
      btnRow.append(okBtn, cancelBtn);
      if (unans.length) {
        const jumpBtn = document.createElement("button");
        jumpBtn.type = "button";
        jumpBtn.className = "btn";
        jumpBtn.textContent = `跳去第 ${unans[0].no} 題`;
        jumpBtn.onclick = () => {
          mockDraft.currentNo = unans[0].no;
          mockShowConfirm = false;
          mockWriteDraft(mockDraft);
          renderMockExam();
        };
        btnRow.append(jumpBtn);
      }
      conf.append(btnRow);
      box.append(conf);
    }

    const qCard = document.createElement("div");
    qCard.className = "card";
    const metaLine = document.createElement("div");
    metaLine.style.cssText = "font-size:13px; color:var(--text-muted); font-weight:700; margin-bottom:6px;";
    metaLine.textContent = `${q.section} · 第 ${q.no} 題${flagSet.has(q.id) ? "（已標記）" : ""}`;
    const instLine = document.createElement("div");
    instLine.style.cssText = "font-size:14px; color:var(--text-muted);";
    instLine.textContent = q.instruction || "";
    qCard.append(metaLine, instLine);

    if (q.passageId && passagesById.has(q.passageId)) {
      const p = passagesById.get(q.passageId);
      const toggleP = document.createElement("button");
      toggleP.type = "button";
      toggleP.className = "btn";
      toggleP.style.margin = "8px 0";
      toggleP.textContent = mockShowPassageOnMobile ? "收起原文／返題目" : `睇原文（${stripRuby(p.title)}）`;
      toggleP.onclick = () => {
        const y = window.scrollY;
        mockShowPassageOnMobile = !mockShowPassageOnMobile;
        renderMockExam();
        window.scrollTo(0, y);
      };
      qCard.append(toggleP);
      if (mockShowPassageOnMobile || window.innerWidth >= 768) {
        const pBox = document.createElement("div");
        pBox.className = "mock-passage";
        const pTitle = document.createElement("div");
        pTitle.style.cssText = "font-weight:700; margin-bottom:8px;";
        pTitle.textContent = stripRuby(p.title);
        pBox.append(pTitle);
        for (const para of p.paragraphs || []) {
          const pel = document.createElement("p");
          pel.textContent = stripRuby(para);
          pBox.append(pel);
        }
        qCard.append(pBox);
      }
    }

    const promptDiv = document.createElement("div");
    promptDiv.className = "mock-prompt";
    promptDiv.textContent = stripRuby(q.prompt);
    qCard.append(promptDiv);

    const optsDiv = document.createElement("div");
    optsDiv.className = "mock-opts";
    const selectedIdx = ansMap[q.id];
    (q.options || []).forEach((opt, oi) => {
      const ob = document.createElement("button");
      ob.type = "button";
      ob.className = "mock-opt" + (selectedIdx === oi ? " selected" : "");
      ob.textContent = `${oi + 1}. ${stripRuby(opt)}`;
      ob.onclick = () => {
        if (!mockDraft || mockDraft.status !== "in_progress") return;
        if (mockDraft.deadlineAt <= Date.now()) { mockSettleAndSubmit("timeout"); return; }
        mockDraft.answers[q.id] = oi;
        mockWriteDraft(mockDraft);
        renderMockExam();
      };
      optsDiv.append(ob);
    });
    qCard.append(optsDiv);

    const footer = document.createElement("div");
    footer.className = "mock-footer";
    const navGroup = document.createElement("div");
    navGroup.style.cssText = "display:flex; gap:8px; flex-wrap:wrap;";
    const prevB = document.createElement("button");
    prevB.type = "button";
    prevB.className = "btn";
    prevB.textContent = "← 上一題";
    prevB.disabled = curNo <= 1;
    prevB.onclick = () => { mockDraft.currentNo = curNo - 1; mockWriteDraft(mockDraft); renderMockExam(); };
    const nextB = document.createElement("button");
    nextB.type = "button";
    nextB.className = "btn btn-primary";
    nextB.textContent = "下一題 →";
    nextB.disabled = curNo >= qs.length;
    nextB.onclick = () => { mockDraft.currentNo = curNo + 1; mockWriteDraft(mockDraft); renderMockExam(); };
    navGroup.append(prevB, nextB);

    const actGroup = document.createElement("div");
    actGroup.style.cssText = "display:flex; gap:8px; flex-wrap:wrap;";
    const flagB = document.createElement("button");
    flagB.type = "button";
    flagB.className = "btn";
    flagB.textContent = flagSet.has(q.id) ? "取消標記" : "標記題目";
    flagB.onclick = () => {
      if (flagSet.has(q.id)) flagSet.delete(q.id);
      else flagSet.add(q.id);
      mockDraft.flags = Array.from(flagSet);
      mockWriteDraft(mockDraft);
      renderMockExam();
    };
    const clearB = document.createElement("button");
    clearB.type = "button";
    clearB.className = "btn";
    clearB.textContent = "清除答案";
    clearB.disabled = !Number.isInteger(selectedIdx);
    clearB.onclick = () => {
      delete mockDraft.answers[q.id];
      mockWriteDraft(mockDraft);
      renderMockExam();
    };
    actGroup.append(flagB, clearB);
    footer.append(navGroup, actGroup);
    qCard.append(footer);
    box.append(qCard);
  }

  document.getElementById("mockLevelSelect")?.addEventListener("change", mockSyncEntryDesc);
  mockSyncEntryDesc();
  document.getElementById("openMockN1Btn")?.addEventListener("click", () => {
    const sel = document.getElementById("mockLevelSelect");
    openMockExam(sel ? sel.value : mockActiveLevel);
  });
  window.addEventListener("pagehide", () => { if (mockDraft && mockDraft.status === "in_progress") mockWriteDraft(mockDraft, mockActiveLevel); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && mockDraft && mockDraft.status === "in_progress") mockWriteDraft(mockDraft, mockActiveLevel);
    else if (document.visibilityState === "visible" && mockDraft && mockDraft.status === "in_progress") mockTick();
  });
  window.addEventListener("storage", (e) => {
    if (e.key === mockStorageKey(mockActiveLevel) && mockDraft) {
      const latest = mockReadDraft(mockActiveLevel);
      if (latest && latest.revision === mockPaper?.revision) {
        mockDraft = latest;
        if (mockDraft.status === "submitted") mockStopTimer();
        renderMockExam();
      }
    }
  });

  async function startQuiz() {
    const lvBar = document.getElementById("quizLevelFilter");
    if (lvBar) {
      lvBar.style.display = quizMode === "vocab" || quizMode === "ex" || quizMode === "verb" || quizMode === "drill" ? "flex" : "none";
    }
    const drillBar = document.getElementById("quizDrillFilter");
    if (drillBar) {
      drillBar.style.display = quizMode === "drill" ? "flex" : "none";
    }

    quizIdx = 0;
    quizScore = 0;
    quizLocked = false;
    document.getElementById("quizSummary").style.display = "none";
    document.getElementById("quizOptions").style.display = "";
    document.querySelector(".quiz-prompt").style.display = "";
    document.getElementById("quizFeedback").innerHTML = "";
    document.getElementById("quizExplain").textContent = "";

    let qs = [];
    if (quizMode === "hiragana" || quizMode === "katakana") {
      const picks = shuffle(ALL_KANA).slice(0, 10);
      qs = picks.map((k) => {
        const ch = quizMode === "hiragana" ? k.hira : k.kata;
        const distractors = shuffle(ALL_KANA.filter((x) => x.id !== k.id))
          .slice(0, 3)
          .map((x) => `${x.romaji}（${quizMode === "hiragana" ? x.kata : x.hira}）`);
        const ans = `${k.romaji}（${quizMode === "hiragana" ? k.kata : k.hira}）`;
        return {
          id: `kana:${quizMode}:${k.id}`,
          typeLabel: quizMode === "hiragana" ? "平假名讀音與對照" : "片假名讀音與對照",
          prompt: ch,
          isBigChar: true,
          speak: k.hira,
          options: shuffle([ans, ...distractors]),
          answer: ans,
          explain: `${k.hira} / ${k.kata} 讀作 ${k.romaji}（${k.tip}）`
        };
      });
    } else if (quizMode === "vocab") {
      try { await ensureVocab(quizLevel); } catch (e) {}
      const pool = getCombinedVocab(quizLevel).filter((v) => v.meaning);
      const picks = shuffle(pool).slice(0, 10);
      qs = picks.map((v) => {
        const distractors = [];
        for (const cand of shuffle(pool)) {
          if (cand.id !== v.id && cand.meaning !== v.meaning && !distractors.includes(cand.meaning)) {
            distractors.push(cand.meaning);
            if (distractors.length === 3) break;
          }
        }
        return {
          id: `vocab:${v.id}`,
          typeLabel: `單字測驗・${v.level}`,
          prompt: `${v.jp}${v.kana && v.kana !== v.jp ? `[${v.kana}]` : ""}`,
          isBigChar: v.jp.length <= 6,
          speak: cleanVocabSpeak(v),
          options: shuffle([v.meaning, ...distractors]),
          answer: v.meaning,
          explain: `${v.jp}（${v.kana}）：${v.meaning}`
        };
      });
    } else if (quizMode === "ex") {
      try {
        await ensureExercises(quizLevel);
      } catch (e) {
        showToast("未能載入練習題庫，請確認網路或快取。");
      }
      const pool =
        quizLevel === "ALL"
          ? LEVELS.flatMap((L) => exByLevel[L] || [])
          : exByLevel[quizLevel] || [];
      qs = shuffle(pool)
        .slice(0, 10)
        .map((ex) => ({
          id: `ex:${ex.id}`,
          typeLabel: `${EX_TYPE_LABELS[ex.t] || "綜合練習"}・${ex.level}`,
          prompt: ex.q,
          isBigChar: false,
          speak: stripRuby(ex.q).replace(/___+/g, "、"),
          options: shuffle(ex.c),
          answer: ex.a,
          explain: ex.x || ""
        }));
    } else if (quizMode === "verb") {
      try {
        if (!verbsData) verbsData = await fetchJSON("./data/verbs.json");
      } catch (e) {}
      const pool = (verbsData || []).filter((v) => quizLevel === "ALL" || v.level === quizLevel);
      const picks = shuffle(pool).slice(0, 10);
      qs = picks
        .map((v) => {
          const avail = QUIZ_VERB_FORMS.filter(([fk]) => v.forms && v.forms[fk]);
          if (avail.length < 4) return null;
          const [targetKey, targetLabel] = avail[Math.floor(Math.random() * avail.length)];
          const ans = v.forms[targetKey];
          const others = shuffle(
            Object.values(v.forms).filter((val) => val && val !== ans)
          ).slice(0, 3);
          return {
            id: `verb:${v.id}:${targetKey}`,
            typeLabel: `動詞變化・${v.level}`,
            prompt: `「${v.dict}[${v.reading}]」的「${targetLabel}」是？`,
            isBigChar: false,
            speak: ans,
            options: shuffle([ans, ...others]),
            answer: ans,
            explain: `${v.dict}（${v.m ? v.m.split("；")[0] : v.reading}）→ ${targetLabel}：${ans}`
          };
        })
        .filter(Boolean);
    } else if (quizMode === "drill") {
      if (quizDrillType === "all" || quizDrillType === "cloze") {
        try { await ensureVocab(quizLevel); } catch (e) {}
        try { await ensureGrammar(quizLevel); } catch (e) {}
      }
      if (quizDrillType === "cloze") qs = buildClozeDrillQuestions(quizLevel, 10);
      else if (quizDrillType === "adj") qs = buildAdjDrillQuestions(quizLevel, 10);
      else if (quizDrillType === "keigo") qs = buildKeigoDrillQuestions(quizLevel, 10);
      else if (quizDrillType === "particle") qs = buildParticleDrillQuestions(quizLevel, 10);
      else {
        const clozeQs = buildClozeDrillQuestions(quizLevel, 3);
        const adjQs = buildAdjDrillQuestions(quizLevel, 3);
        const keigoQs = buildKeigoDrillQuestions(quizLevel, 2);
        const partQs = buildParticleDrillQuestions(quizLevel, 2);
        qs = shuffle([...clozeQs, ...adjQs, ...keigoQs, ...partQs]).slice(0, 10);
      }
    } else if (quizMode === "wrong") {
      qs = shuffle(state.wrong || []).slice(0, 10);
    }

    quizQuestions = qs;
    renderQuizQuestion();
  }

  function renderQuizQuestion() {
    const stepEl = document.getElementById("quizStep");
    const scoreEl = document.getElementById("quizScoreText");
    const typeEl = document.getElementById("quizType");
    const charEl = document.getElementById("quizPromptChar");
    const optsEl = document.getElementById("quizOptions");
    const expEl = document.getElementById("quizExplain");
    const fbEl = document.getElementById("quizFeedback");
    const sumEl = document.getElementById("quizSummary");
    const speakBtn = document.getElementById("quizSpeakBtn");

    if (!quizQuestions.length) {
      stepEl.textContent = "錯題本";
      scoreEl.textContent = "";
      document.querySelector(".quiz-prompt").style.display = "none";
      optsEl.style.display = "none";
      expEl.textContent = "";
      fbEl.innerHTML = "";
      sumEl.style.display = "block";
      document.getElementById("quizFinalTitle").textContent =
        quizMode === "wrong" ? "🎉 錯題本目前是空的！" : "暫無可用題目";
      document.getElementById("quizFinalDesc").textContent =
        quizMode === "wrong"
          ? "喺其他測驗答錯嘅題目會自動收錄喺度，答啱後會自動移除。"
          : "請切換其他等級或模式再試。";
      return;
    }

    if (quizIdx >= quizQuestions.length) {
      stepEl.textContent = `已完成 ${quizQuestions.length} / ${quizQuestions.length}`;
      scoreEl.textContent = `最終得分：${quizScore}`;
      document.querySelector(".quiz-prompt").style.display = "none";
      optsEl.style.display = "none";
      expEl.textContent = "";
      fbEl.innerHTML = "";
      sumEl.style.display = "block";
      document.getElementById("quizFinalTitle").textContent = `測驗完成！得分 ${quizScore} / ${quizQuestions.length}`;
      document.getElementById("quizFinalDesc").textContent =
        quizScore === quizQuestions.length
          ? "太厲害了，全對滿分！繼續保持！"
          : "答錯嘅題目已自動加入「錯題本」，隨時可以針對性重溫。";
      state.quizCount = (Number(state.quizCount) || 0) + 1;
      if (quizQuestions.length === 10 && quizScore > (Number(state.bestQuiz) || 0)) {
        state.bestQuiz = quizScore;
      }
      saveState();
      return;
    }

    const q = quizQuestions[quizIdx];
    quizLocked = false;
    stepEl.textContent = `題目 ${quizIdx + 1} / ${quizQuestions.length}`;
    scoreEl.textContent = `得分：${quizScore}`;
    typeEl.textContent = q.typeLabel || "";
    charEl.style.fontSize = q.isBigChar ? "46px" : "22px";
    charEl.innerHTML = renderRuby(q.prompt);
    if (speakBtn) speakBtn.style.display = q.speak ? "inline-flex" : "none";

    optsEl.innerHTML = (q.options || [])
      .map(
        (opt, i) =>
          `<button type="button" class="quiz-opt" data-opt-idx="${i}">${renderRuby(opt)}</button>`
      )
      .join("");
    expEl.textContent = "";
    fbEl.innerHTML = "";
  }

  document.getElementById("quizOptions")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".quiz-opt");
    if (!btn || quizLocked) return;
    quizLocked = true;

    const q = quizQuestions[quizIdx];
    const chosen = q.options[Number(btn.dataset.optIdx)];
    const isCorrect = chosen === q.answer;
    recordAnswerStat(q.typeLabel, isCorrect);

    document.querySelectorAll("#quizOptions .quiz-opt").forEach((b) => {
      const val = q.options[Number(b.dataset.optIdx)];
      b.disabled = true;
      if (val === q.answer) b.classList.add("correct");
      else if (b === btn && !isCorrect) b.classList.add("wrong");
    });

    const expEl = document.getElementById("quizExplain");
    const fbEl = document.getElementById("quizFeedback");
    if (q.explain) expEl.textContent = q.explain;

    if (isCorrect) {
      quizScore += 1;
      document.getElementById("quizScoreText").textContent = `得分：${quizScore}`;
      // Kana quiz: a correct answer marks the kana as mastered, in the same
      // set the kana chart, flashcards and progress read (masteredHira /
      // masteredKata). Kana question ids are `kana:<hiragana|katakana>:<kanaId>`.
      // Previously a correct kana answer only raised the score, so the green
      // frame never appeared from quiz play alone.
      if (q.id && String(q.id).indexOf("kana:") === 0) {
        const parts = String(q.id).split(":");
        const kanaKey = parts[1] === "katakana" ? "masteredKata" : "masteredHira";
        const kanaId = parts[2];
        if (kanaId && !state[kanaKey].includes(kanaId)) state[kanaKey].push(kanaId);
        saveState();
      }
      if (quizMode === "wrong") {
        state.wrong = (state.wrong || []).filter((w) => w.id !== q.id);
        saveState();
      }
    } else {
      state.wrong = (state.wrong || []).filter((w) => w.id !== q.id);
      state.wrong.push(q);
      if (state.wrong.length > 300) state.wrong = state.wrong.slice(-300);
      syncWrongToSrs();
      saveState();
      updateSrsBadges();
    }

    const nextLabel = quizIdx + 1 >= quizQuestions.length ? "查看成績 →" : "下一題 →";
    fbEl.innerHTML =
      `<span style="color:${isCorrect ? "var(--success)" : "var(--primary)"}; margin-right:12px;">` +
      `${isCorrect ? "✓ 答啱了！" : `✗ 正確答案：${esc(stripRuby(q.answer))}`}</span>` +
      `<button type="button" class="btn btn-primary" id="quizNextBtn" style="min-height:34px; padding:4px 14px; font-size:13px;">${nextLabel}</button>`;

    document.getElementById("quizNextBtn")?.addEventListener("click", () => {
      quizIdx += 1;
      renderQuizQuestion();
    });
  });

  document.getElementById("quizSpeakBtn")?.addEventListener("click", () => {
    const q = quizQuestions[quizIdx];
    if (q && q.speak) speakJP(q.speak);
  });
  document.getElementById("quizRestartBtn")?.addEventListener("click", () => startQuiz());
  document.getElementById("quizModeSwitch")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-qmode]");
    if (!btn) return;
    quizMode = btn.dataset.qmode;
    document.querySelectorAll("#quizModeSwitch [data-qmode]").forEach((b) => b.classList.toggle("active", b === btn));
    startQuiz();
  });
  document.getElementById("quizLevelFilter")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-qlevel]");
    if (!btn) return;
    quizLevel = btn.dataset.qlevel;
    document.querySelectorAll("#quizLevelFilter [data-qlevel]").forEach((b) => b.classList.toggle("active", b === btn));
    startQuiz();
  });
  document.getElementById("quizDrillFilter")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-qdrill]");
    if (!btn) return;
    quizDrillType = btn.dataset.qdrill;
    document.querySelectorAll("#quizDrillFilter [data-qdrill]").forEach((b) => b.classList.toggle("active", b === btn));
    startQuiz();
  });

  // ---- TAB 9: PROGRESS, PACKS, BACKUP & SERVICE WORKER ----
  const builtinVocabLevelMap = new Map(VOCAB_DATA.map((v) => [v.id, v.level]));
  const builtinGrammarLevelMap = new Map(GRAMMAR_DATA.map((g) => [g.id, g.level]));
  const builtinVocabCounts = {};
  const builtinGrammarCounts = {};
  LEVELS.forEach((lv) => {
    builtinVocabCounts[lv] = VOCAB_DATA.filter((v) => v.level === lv).length;
    builtinGrammarCounts[lv] = GRAMMAR_DATA.filter((g) => g.level === lv).length;
  });

  function itemLevel(id, builtinMap) {
    if (builtinMap.has(id)) return builtinMap.get(id);
    const colon = String(id).indexOf(":");
    if (colon > 0) return String(id).slice(0, colon);
    return "";
  }

  function renderProgress() {
    const hiraCount = state.masteredHira.length;
    const kataCount = state.masteredKata.length;
    const vocabMasCount = state.masteredVocab.length;
    const gramMasCount = state.masteredGrammar.length;

    let totalVocab = VOCAB_DATA.length;
    let totalGrammar = GRAMMAR_DATA.length;
    if (dataManifest && dataManifest.levels) {
      LEVELS.forEach((lv) => {
        totalVocab += (dataManifest.levels[lv] && dataManifest.levels[lv].vocab) || 0;
        totalGrammar += (dataManifest.levels[lv] && dataManifest.levels[lv].grammar) || 0;
      });
    } else {
      LEVELS.forEach((lv) => {
        if (vocabByLevel[lv]) totalVocab += vocabByLevel[lv].length;
        if (grammarByLevel[lv]) totalGrammar += grammarByLevel[lv].length;
      });
    }

    const setBar = (valId, barId, done, total) => {
      const vEl = document.getElementById(valId);
      const bEl = document.getElementById(barId);
      if (vEl) vEl.textContent = `${done.toLocaleString()} / ${total.toLocaleString()}`;
      if (bEl) bEl.style.width = `${total > 0 ? Math.min(100, (done / total) * 100).toFixed(1) : 0}%`;
    };

    setBar("statHira", "barHira", hiraCount, 107);
    setBar("statKata", "barKata", kataCount, 107);
    setBar("statVocab", "barVocab", vocabMasCount, totalVocab);
    setBar("statGrammar", "barGrammar", gramMasCount, totalGrammar);

    const bestEl = document.getElementById("statBestQuiz");
    const qCntEl = document.getElementById("statQuizCount");
    if (bestEl) bestEl.textContent = `${state.bestQuiz || 0} / 10`;
    if (qCntEl) qCntEl.textContent = `已完成測驗：${state.quizCount || 0} 次`;

    const wrongBadge = document.getElementById("wrongBadge");
    if (wrongBadge) wrongBadge.textContent = String((state.wrong || []).length);
    updateSrsBadges();
    renderWeakMap();

    // Weighted overall progress across Kana (25%), Vocab (45%), Grammar (30%)
    const kanaRatio = (hiraCount + kataCount) / 92;
    const vocabRatio = totalVocab ? Math.min(1, vocabMasCount / totalVocab) : 0;
    const gramRatio = totalGrammar ? Math.min(1, gramMasCount / totalGrammar) : 0;
    const overallPct = Math.round((kanaRatio * 0.25 + vocabRatio * 0.45 + gramRatio * 0.3) * 100);
    const pill = document.getElementById("overallProgressPill");
    if (pill) pill.textContent = `總進度 ${overallPct}%`;

    const jlptBox = document.getElementById("jlptLevelProgress");
    if (jlptBox) {
      const vDoneByLv = { N5: 0, N4: 0, N3: 0, N2: 0, N1: 0 };
      const gDoneByLv = { N5: 0, N4: 0, N3: 0, N2: 0, N1: 0 };
      state.masteredVocab.forEach((id) => {
        const lv = itemLevel(id, builtinVocabLevelMap);
        if (vDoneByLv[lv] != null) vDoneByLv[lv] += 1;
      });
      state.masteredGrammar.forEach((id) => {
        const lv = itemLevel(id, builtinGrammarLevelMap);
        if (gDoneByLv[lv] != null) gDoneByLv[lv] += 1;
      });

      jlptBox.innerHTML = LEVELS.map((lv) => {
        const vTot =
          builtinVocabCounts[lv] +
          ((dataManifest && dataManifest.levels && dataManifest.levels[lv] && dataManifest.levels[lv].vocab) ||
            (vocabByLevel[lv] ? vocabByLevel[lv].length : 0));
        const gTot =
          builtinGrammarCounts[lv] +
          ((dataManifest && dataManifest.levels && dataManifest.levels[lv] && dataManifest.levels[lv].grammar) ||
            (grammarByLevel[lv] ? grammarByLevel[lv].length : 0));
        const tot = vTot + gTot;
        const done = vDoneByLv[lv] + gDoneByLv[lv];
        const pct = tot > 0 ? Math.min(100, Math.round((done / tot) * 100)) : 0;
        return `
          <div class="jlpt-mini-box">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
              <span class="jlpt-badge jlpt-${lv}">${lv}</span>
              <strong style="font-size:13px;">${pct}%</strong>
            </div>
            <div style="font-size:12px; color:var(--text-muted); margin-bottom:6px;">
              單字 ${vDoneByLv[lv].toLocaleString()}/${vTot.toLocaleString()} · 文法 ${gDoneByLv[lv]}/${gTot}
            </div>
            <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
          </div>`;
      }).join("");
    }

    const bStat = document.getElementById("backupStatusSummary");
    if (bStat) {
      let lastAt = "";
      try { lastAt = localStorage.getItem("nihongo:lastBackupAt") || ""; } catch (e) {}
      const lastTxt = lastAt ? lastAt.replace("T", " ").slice(0, 16) : "尚未匯出";
      const srsCnt = Object.keys(state.srs || {}).length;
      const favCnt = (state.favorites || []).length;
      const readCnt = Object.keys(state.readingDone || {}).length;
      bStat.innerHTML =
        `上次備份：<strong>${esc(lastTxt)}</strong><br>` +
        `目前資料：平假名 ${hiraCount} · 片假名 ${kataCount} · 單字 ${vocabMasCount} · 文法 ${gramMasCount} · 漢字 ${(state.masteredKanji || []).length} · 錯題 ${(state.wrong || []).length} · SRS ${srsCnt} · 收藏 ${favCnt} · 讀解 ${readCnt}`;
    }
  }
  window.renderProgress = renderProgress;

  // ---- Offline Packs Manager ----
  const CORE_BASE_FILES = [
    "./data/manifest.json",
    "./data/categories.json",
    "./data/kanji.json",
    "./data/kanjivg.json",
    "./data/verbs.json",
    "./data/verb-examples.json",
    "./data/kana-words.json",
    "./data/pitch.json",
    "./data/grammar_deep.json",
    "./data/reading.json"
  ];
  const levelDataFiles = (lv) => {
    const l = lv.toLowerCase();
    return [
      `./data/vocab_${l}.json`,
      `./data/grammar_${l}.json`,
      `./data/exercises_${l}.json`,
      `./data/jlpt-mock/${l}-01.json`
    ];
  };
  const CORE_DATA_FILES = [
    ...CORE_BASE_FILES,
    ...LEVELS.flatMap(levelDataFiles)
  ];

  async function topicGroupUrls(groupNames) {
    const catalog = await fetchJSON("./topics/catalog.json");
    const allow = new Set(groupNames);
    const urls = ["./topics/catalog.json", "./topics/files.json"];
    for (const item of catalog) {
      if (allow.has(item.group) && item.url) {
        const u = item.url.replace(/^\.?\/+/, ""); urls.push("./" + (u.startsWith("topics/") ? u : "topics/" + u));
      }
    }
    return [...new Set(urls)];
  }

  const PACK_DEFS = [
    {
      id: "core-base",
      group: "核心與分級資料",
      title: "基礎核心（漢字・筆順・動詞・重音・深化）",
      desc: "分類、漢字、KanjiVG 筆順、動詞變化、高低重音及深化專題",
      cacheName: "nihongo-data-" + APP_VER,
      removable: true,
      getUrls: async () => CORE_BASE_FILES
    },
    ...LEVELS.map((lv) => ({
      id: `level-${lv.toLowerCase()}`,
      group: "核心與分級資料",
      title: `${lv} 分級離線包`,
      desc: `包含 ${lv} 詞彙、文法、練習題與 ${lv} 模擬試卷 01`,
      cacheName: "nihongo-data-" + APP_VER,
      removable: true,
      getUrls: async () => levelDataFiles(lv)
    })),
    {
      id: "core-data",
      group: "核心與分級資料",
      title: "全部核心資料（一鍵下載）",
      desc: "涵蓋基礎核心及 N5–N1 全部詞彙、文法、練習題與模擬試卷",
      cacheName: "nihongo-data-" + APP_VER,
      removable: false,
      getUrls: async () => CORE_DATA_FILES
    },
    {
      id: "topics-grammar",
      group: "延伸教材冊（分段下載）",
      title: "文法與組句・詞語比較專題冊",
      desc: "文法詳解、助詞、動詞變化、敬語及近義詞比較表（45 冊）",
      cacheName: "nihongo-packs-v1",
      removable: true,
      getUrls: async () => topicGroupUrls(["文法與組句", "詞語比較"])
    },
    {
      id: "topics-daily",
      group: "延伸教材冊（分段下載）",
      title: "生活口語・應用・日本生活課堂",
      desc: "生活會話、旅行點餐、閱讀與練習及文化課堂（36 冊）",
      cacheName: "nihongo-packs-v1",
      removable: true,
      getUrls: async () => topicGroupUrls(["生活口語", "生活應用", "日本生活課堂", "閱讀與練習"])
    },
    {
      id: "topics-vocab",
      group: "延伸教材冊（分段下載）",
      title: "分類生字・五十音・發音與書寫",
      desc: "主題分類詞彙、五十音綜合詞彙及發音書寫專題（45 冊）",
      cacheName: "nihongo-packs-v1",
      removable: true,
      getUrls: async () => topicGroupUrls(["分類生字", "五十音綜合詞彙", "發音與書寫"])
    },
    {
      id: "topics",
      group: "延伸教材冊（分段下載）",
      title: "全部延伸教材冊（一鍵下載）",
      desc: "約 37.4 MB · 全部 127 冊專題冊及目錄索引（保留 reader 快取）",
      cacheName: "nihongo-packs-v1",
      prefix: "/topics/",
      removable: true,
      getUrls: async () => {
        const files = await fetchJSON("./topics/files.json");
        return ["./topics/files.json", ...files.map((f) => "./topics/" + f)];
      }
    },
    {
      id: "speech",
      group: "離線語音",
      title: "離線日語語音包（Open JTalk 合成引擎）",
      desc: "約 24.2 MB · 無系統日文語音或完全離線時仍可自然朗讀日語及音調示範",
      cacheName: "nihongo-packs-v1",
      prefix: "/speech/",
      removable: true,
      getUrls: async () => {
        const files = await fetchJSON("./speech/files.json");
        return ["./speech/files.json", ...files.map((f) => "./speech/" + f)];
      }
    }
  ];

  const packBusy = {};
  const packAbort = {};

  async function updateStorageEstimate() {
    const infoEl = document.getElementById("storageInfo");
    if (!infoEl) return;
    if (navigator.storage && typeof navigator.storage.estimate === "function") {
      try {
        const est = await navigator.storage.estimate();
        const usedMB = ((est.usage || 0) / 1024 / 1024).toFixed(1);
        const quotaMB = ((est.quota || 0) / 1024 / 1024).toFixed(0);
        infoEl.textContent = `目前已使用本機儲存空間：約 ${usedMB} MB` + (est.quota ? `（瀏覽器可用上限：${Number(quotaMB).toLocaleString()} MB）` : "");
      } catch (e) {
        infoEl.textContent = "";
      }
    }
  }

  async function countCachedUrls(cacheName, urls) {
    if (!("caches" in window)) return 0;
    try {
      const cache = await caches.open(cacheName);
      let hit = 0;
      for (const u of urls) {
        const m = await cache.match(u);
        if (m) hit += 1;
      }
      return hit;
    } catch (e) {
      return 0;
    }
  }

  async function renderPacks() {
    const box = document.getElementById("packList");
    if (!box) return;
    const verEl = document.getElementById("appVersion");
    if (verEl) verEl.textContent = `應用程式版本：${APP_VERSION}（${APP_VER}）· 學習資料保存在這部裝置。`;

    if (!("caches" in window)) {
      box.innerHTML = '<div style="font-size:13px; color:var(--text-muted);">目前以本機 file:// 或無 Cache API 環境開啟；部署至 HTTPS 或 localhost 後即可管理離線資料包快取。</div>';
      return;
    }

    const rendered = await Promise.all(
      PACK_DEFS.map(async (pk) => {
        let urls = [];
        try {
          urls = await pk.getUrls();
        } catch (e) {}
        const cached = urls.length ? await countCachedUrls(pk.cacheName, urls) : 0;
        const done = urls.length > 0 && cached >= urls.length;
        const pct = urls.length ? Math.round((cached / urls.length) * 100) : 0;
        const statusText = urls.length
          ? done
            ? `✓ 已完整快取（${cached}/${urls.length} 檔案）`
            : cached > 0
            ? `已快取部分（${cached}/${urls.length} 檔案 · ${pct}%）`
            : "尚未下載"
          : "連線後可檢查檔案清單";

        return {
          group: pk.group || "其他",
          html: `
            <div class="pack-item" data-pack-row="${pk.id}">
              <div style="flex:1; min-width:0;">
                <div class="t">${esc(pk.title)}</div>
                <div class="d">${esc(pk.desc)}</div>
                <div class="d" id="packStatus-${pk.id}" style="margin-top:2px; color:${done ? "var(--success)" : "var(--text-muted)"}; font-weight:600;">${esc(statusText)}</div>
                <div class="progress-track" style="margin-top:6px; max-width:280px;"><div class="progress-fill" id="packBar-${pk.id}" style="width:${pct}%"></div></div>
              </div>
              <div class="pack-actions">
                <button type="button" class="btn ${done ? "" : "btn-primary"}" data-pack-dl="${pk.id}" style="min-height:36px; padding:6px 12px; font-size:13px;">
                  ${done ? "↻ 重新驗證" : "⬇ 下載"}
                </button>
                ${
                  pk.removable && cached > 0
                    ? `<button type="button" class="btn" data-pack-rm="${pk.id}" style="min-height:36px; padding:6px 12px; font-size:13px; color:#dc2626;">清除</button>`
                    : ""
                }
              </div>
            </div>`
        };
      })
    );

    let lastGroup = "";
    const groupedHtml = [];
    for (const r of rendered) {
      if (r.group !== lastGroup) {
        lastGroup = r.group;
        groupedHtml.push(`<div style="font-size:12px; font-weight:800; color:var(--primary); margin:12px 0 4px; letter-spacing:.03em;">${esc(r.group)}</div>`);
      }
      groupedHtml.push(r.html);
    }

    box.innerHTML = groupedHtml.join("");
    updateStorageEstimate();
  }

  document.getElementById("packList")?.addEventListener("click", async (e) => {
    const dlBtn = e.target.closest("[data-pack-dl]");
    const rmBtn = e.target.closest("[data-pack-rm]");
    const cancelBtn = e.target.closest("[data-pack-cancel]");

    if (cancelBtn) {
      const id = cancelBtn.dataset.packCancel;
      packAbort[id] = true;
      cancelBtn.disabled = true;
      return;
    }

    if (dlBtn) {
      const id = dlBtn.dataset.packDl;
      if (packBusy[id]) return;
      const pk = PACK_DEFS.find((x) => x.id === id);
      if (!pk) return;
      packBusy[id] = true;
      packAbort[id] = false;
      dlBtn.disabled = true;
      const actions = dlBtn.parentElement;
      const cancelEl = document.createElement("button");
      cancelEl.type = "button";
      cancelEl.className = "btn";
      cancelEl.dataset.packCancel = id;
      cancelEl.style.cssText = "min-height:36px; padding:6px 10px; font-size:12px;";
      cancelEl.textContent = "取消";
      actions?.appendChild(cancelEl);

      const stEl = document.getElementById(`packStatus-${id}`);
      const barEl = document.getElementById(`packBar-${id}`);
      let failed = 0;
      try {
        const urls = await pk.getUrls();
        const cache = await caches.open(pk.cacheName);
        let done = 0;
        const CONCURRENCY = 4;
        let cursor = 0;
        async function worker() {
          while (cursor < urls.length && !packAbort[id]) {
            const u = urls[cursor++];
            try {
              const existing = await cache.match(u);
              if (!existing) {
                const res = await fetch(u, { cache: "no-cache" });
                if (!res.ok) throw new Error("HTTP " + res.status);
                await cache.put(u, res);
              }
            } catch (err) {
              failed += 1;
            }
            done += 1;
            const pct = urls.length ? Math.round((done / urls.length) * 100) : 0;
            if (stEl) stEl.textContent = `下載快取中… ${done} / ${urls.length}` + (failed ? `（失敗 ${failed}）` : "");
            if (barEl) barEl.style.width = `${pct}%`;
          }
        }
        await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
        if (packAbort[id]) {
          showToast(`已取消「${pk.title}」下載，已快取嘅檔案會保留（可隨時續傳）。`);
        } else if (failed > 0) {
          showToast(`「${pk.title}」有 ${failed} 個檔案下載失敗，請再按下載重試。`);
        } else {
          showToast(`「${pk.title}」已準備好離線使用！`);
        }
      } catch (err) {
        showToast("下載中途發生錯誤，請確認網路連線後重試。");
      } finally {
        packBusy[id] = false;
        packAbort[id] = false;
        renderPacks();
      }
      return;
    }

    if (rmBtn) {
      const id = rmBtn.dataset.packRm;
      const pk = PACK_DEFS.find((x) => x.id === id);
      if (!pk || !pk.removable) return;
      try {
        const cache = await caches.open(pk.cacheName);
        if (pk.prefix && pk.id === "speech") {
          const keys = await cache.keys();
          await Promise.all(
            keys
              .filter((req) => new URL(req.url).pathname.includes(pk.prefix))
              .map((req) => cache.delete(req))
          );
        } else {
          const urls = await pk.getUrls();
          await Promise.all(
            urls
              .filter((u) => !/\/(catalog|files|installed)\.json$/.test(u))
              .map((u) => cache.delete(u))
          );
        }
        showToast("已清除該分段離線包快取。");
      } catch (err) {
        showToast("清除快取時發生錯誤。");
      }
      renderPacks();
    }
  });

  // ---- Personal Notes, Export, Import & Reset ----
  const notesEl = document.getElementById("personalNotes");
  if (notesEl) {
    notesEl.value = state.notes || "";
    notesEl.addEventListener(
      "input",
      debounce(() => {
        state.notes = notesEl.value;
        saveState();
      }, 300)
    );
  }

  const EXTRA_STORAGE_ALLOW = new Set(["nihongo:pitchMode", "nihongo:einkMode", "booksOpenGroup", "courseMapOpenPart"]);
  const RECOGNIZED_STATE_KEYS = [
    "masteredHira", "masteredKata", "masteredVocab", "masteredGrammar",
    "masteredKanji", "wrong", "srs", "bestQuiz", "quizCount", "notes",
    "speechRate", "speechVoice", "speechEngine", "readLessons", "answerStats",
    "mockSettled", "favorites", "readingDone", "_backupMeta"
  ];
  function isAllowedExtraKey(k) {
    return EXTRA_STORAGE_ALLOW.has(k) || /^nihongo:mock:(n[1-5]):01:v1$/.test(k);
  }
  function collectExtraStorage() {
    const out = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && isAllowedExtraKey(k)) {
          const val = localStorage.getItem(k);
          if (val != null) out[k] = val;
        }
      }
    } catch (e) {}
    return out;
  }
  function validateBackupPayload(parsed) {
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, reason: "備份檔案必須係 JSON 物件。" };
    }
    const ARRAY_KEYS = ["masteredHira","masteredKata","masteredVocab","masteredGrammar","masteredKanji","wrong","readLessons","favorites","readingDone"];
    const OBJECT_KEYS = ["srs","answerStats","mockSettled"];
    const NUMBER_KEYS = ["bestQuiz","quizCount","speechRate"];
    const STRING_KEYS = ["notes","speechVoice","speechEngine"];
    let validFields = 0;
    for (const k of ARRAY_KEYS) if (k in parsed) { if (!Array.isArray(parsed[k])) return { ok: false, reason: `欄位 ${k} 型別錯誤，唔係陣列。` }; validFields++; }
    for (const k of OBJECT_KEYS) if (k in parsed) { if (!parsed[k] || typeof parsed[k] !== "object" || Array.isArray(parsed[k])) return { ok: false, reason: `欄位 ${k} 型別錯誤。` }; validFields++; }
    for (const k of NUMBER_KEYS) if (k in parsed) { if (typeof parsed[k] !== "number" || !Number.isFinite(parsed[k])) return { ok: false, reason: `欄位 ${k} 型別錯誤。` }; validFields++; }
    for (const k of STRING_KEYS) if (k in parsed) { if (typeof parsed[k] !== "string") return { ok: false, reason: `欄位 ${k} 型別錯誤。` }; validFields++; }
    if (!validFields) {
      return { ok: false, reason: "檔案內搵唔到任何有效嘅學習進度欄位（只有備份標記唔算）。" };
    }
    return { ok: true };
  }

  document.getElementById("exportDataBtn")?.addEventListener("click", () => {
    const exportedAt = new Date().toISOString();
    const payload = {
      ...state,
      _backupMeta: { schema: 2, appVer: APP_VER, exportedAt },
      _extraStorage: collectExtraStorage()
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    const dt = exportedAt.slice(0, 10);
    a.href = URL.createObjectURL(blob);
    a.download = `nihongo-progress-${dt}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    try { localStorage.setItem("nihongo:lastBackupAt", exportedAt); } catch (e) {}
    renderProgress();
    showToast("已匯出完整進度備份檔案！");
  });

  const importInput = document.getElementById("importFileInput");
  document.getElementById("importTriggerBtn")?.addEventListener("click", () => importInput?.click());
  importInput?.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ""));
        const check = validateBackupPayload(parsed);
        if (!check.ok) {
          showToast(check.reason || "備份檔案格式不正確，無法匯入。");
          importInput.value = "";
          return;
        }
        const curCount = (state.masteredVocab || []).length + (state.masteredGrammar || []).length + (state.masteredKanji || []).length;
        const newCount = (Array.isArray(parsed.masteredVocab) ? parsed.masteredVocab.length : 0) + (Array.isArray(parsed.masteredGrammar) ? parsed.masteredGrammar.length : 0) + (Array.isArray(parsed.masteredKanji) ? parsed.masteredKanji.length : 0);
        if (!window.confirm(`匯入會覆蓋現有進度（現有已掌握 ${curCount} 項，備份 ${newCount} 項）。確定繼續？`)) { importInput.value = ""; return; }
        const prevState = state;
        const prevExtra = collectExtraStorage();
        state = window.normalizeState(parsed);
        if (parsed._extraStorage && typeof parsed._extraStorage === "object" && !Array.isArray(parsed._extraStorage)) {
          for (const [k, v] of Object.entries(parsed._extraStorage)) {
            if (isAllowedExtraKey(k) && typeof v === "string") {
              try { localStorage.setItem(k, v); } catch (_) {}
            }
          }
          try {
            if (window.NihongoEink && "nihongo:einkMode" in parsed._extraStorage) window.NihongoEink.set(localStorage.getItem("nihongo:einkMode") === "1");
            const pm = localStorage.getItem("nihongo:pitchMode");
            if (pm && ["line", "number", "color", "off"].includes(pm)) {
              pitchMode = pm;
              if (pitchModeSelect) pitchModeSelect.value = pm;
            }
          } catch (_) {}
        }
        // Full restore: drop mock drafts not present in the backup
        try {
          const keep = new Set(Object.keys((parsed._extraStorage && typeof parsed._extraStorage === "object") ? parsed._extraStorage : {}));
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const k = localStorage.key(i);
            if (k && /^nihongo:mock:(n[1-5]):01:v1$/.test(k) && !keep.has(k)) localStorage.removeItem(k);
          }
        } catch (_) {}
        if (notesEl) notesEl.value = state.notes || "";
        syncVoiceUI();
        if (engineSelect) engineSelect.value = state.speechEngine || "system";
        if (saveState() === false) {
          state = prevState;
          try { for (const [k, v] of Object.entries(prevExtra)) localStorage.setItem(k, v); } catch (_) {}
          saveState();
          showToast("寫入失敗（可能儲存空間不足），已還原原有進度。");
          importInput.value = "";
          return;
        }
        syncWrongToSrs();
        updateSrsBadges();
        renderKanaGrid();
        refreshVocab(false);
        refreshGrammar(false);
        if (kanjiData) refreshKanji();
        if (typeof refreshBooks === "function") refreshBooks();
        rebuildFlashcards(false);
        renderProgress();
        showToast("成功匯入學習進度！");
      } catch (err) {
        showToast("備份檔案格式不正確，無法匯入。");
      }
      importInput.value = "";
    };
    reader.readAsText(file);
  });

  const resetModal = document.getElementById("resetModal");
  document.getElementById("resetOpenModalBtn")?.addEventListener("click", () => resetModal?.classList.add("open"));
  document.getElementById("resetCancelBtn")?.addEventListener("click", () => resetModal?.classList.remove("open"));
  document.getElementById("resetConfirmBtn")?.addEventListener("click", () => {
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && /^nihongo:mock:(n[1-5]):01:v1$/.test(k)) localStorage.removeItem(k);
      }
    } catch (_) {}
    state = window.normalizeState(null);
    if (notesEl) notesEl.value = "";
    saveState();
    syncWrongToSrs();
    updateSrsBadges();
    renderKanaGrid();
    refreshVocab(true);
    refreshGrammar(true);
    if (kanjiData) refreshKanji();
    if (typeof refreshBooks === "function") refreshBooks();
    rebuildFlashcards(false);
    resetModal?.classList.remove("open");
    showToast("已重設所有學習進度。");
  });

  // ---- Global Search, Favorites & Anki TSV Export ----
  function tsvCell(s) {
    return String(s == null ? "" : s).replace(/\t/g, " ").replace(/\r?\n/g, "<br>").trim();
  }
  function exportAnkiTsv(items, filename) {
    if (!items || !items.length) {
      showToast("未有可匯出嘅項目。");
      return;
    }
    const lines = [
      "#separator:tab",
      "#html:true",
      "#tags column:5",
      ...items.map((it) =>
        [tsvCell(it.front), tsvCell(it.reading), tsvCell(it.meaning), tsvCell(it.example), tsvCell(it.tags || "nihongo")].join("\t")
      )
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/tab-separated-values;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename || `nihongo-anki-${todayStr()}.tsv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    showToast(`已匯出 ${items.length} 張 Anki 卡片 (.tsv)！`);
  }

  let gsScope = "all";
  let gsLastResults = [];
  let gsLoading = false;
  let gsLoadPromise = null;
  let gsSeq = 0;
  let readingDataCache = null;

  function openGlobalSearch() {
    const modal = document.getElementById("globalSearchModal");
    if (!modal) return;
    modal.classList.add("open");
    const inp = document.getElementById("gsInput");
    setTimeout(() => inp?.focus(), 60);
    runGlobalSearch();
  }
  function closeGlobalSearch() {
    document.getElementById("globalSearchModal")?.classList.remove("open");
  }
  function toggleFavKey(key) {
    state.favorites = Array.isArray(state.favorites) ? state.favorites : [];
    const idx = state.favorites.indexOf(key);
    const added = idx < 0;
    if (added) state.favorites.push(key);
    else state.favorites.splice(idx, 1);
    saveState();
    return added;
  }

  async function ensureAllForGlobalSearch() {
    if (gsLoadPromise) return gsLoadPromise;
    gsLoading = true;
    gsLoadPromise = Promise.allSettled([
      ensureVocab("ALL"),
      ensureGrammar("ALL"),
      verbsData ? Promise.resolve() : fetchJSON("./data/verbs.json").then((d) => { verbsData = d; }),
      kanjiData ? Promise.resolve() : fetchJSON("./data/kanji.json").then((d) => { kanjiData = d; }),
      readingDataCache ? Promise.resolve() : fetchJSON("./data/reading.json").then((d) => { readingDataCache = d; })
    ]).finally(() => { gsLoading = false; gsLoadPromise = null; });
    return gsLoadPromise;
  }

  async function runGlobalSearch() {
    const box = document.getElementById("gsResults");
    const st = document.getElementById("gsStatus");
    const inp = document.getElementById("gsInput");
    if (!box || !inp) return;
    const rawQ = inp.value.trim();
    const q = rawQ.toLowerCase().replace(/^#/, "");
    const favSet = new Set(state.favorites || []);

    if (!q && gsScope !== "fav") {
      gsLastResults = [];
      if (st) st.textContent = "輸入關鍵字即時搜尋中文意思、romaji、假名、漢字、英文或例句內容（亦可按 / 快速開啟）。";
      box.innerHTML = "";
      return;
    }

    if (st) st.textContent = "搜尋資料載入中…";
    const mySeq = ++gsSeq;
    await ensureAllForGlobalSearch();
    if (mySeq !== gsSeq) return;

    const hits = [];
    const MAX_PER = gsScope === "all" ? 30 : 120;

    // Vocab
    if (gsScope === "all" || gsScope === "vocab" || gsScope === "fav") {
      let c = 0;
      for (const v of getCombinedVocab("ALL")) {
        const fKey = `vocab:${v.id}`;
        if (gsScope === "fav" && !favSet.has(fKey)) continue;
        if (q) {
          const exHit = Array.isArray(v.ex) && v.ex.some((ex) => {
            const jp = ex && ex[0] ? stripRuby(ex[0]).toLowerCase() : "";
            const zh = ex && ex[1] ? String(ex[1]).toLowerCase() : "";
            return jp.includes(q) || zh.includes(q);
          });
          const ok =
            (v.jp && v.jp.toLowerCase().includes(q)) ||
            (v.kana && v.kana.toLowerCase().includes(q)) ||
            (v.romaji && v.romaji.toLowerCase().includes(q)) ||
            (v.meaning && v.meaning.toLowerCase().includes(q)) ||
            (v.en && v.en.toLowerCase().includes(q)) ||
            (Array.isArray(v.tags) && v.tags.some((t) => t.toLowerCase().includes(q))) ||
            exHit;
          if (!ok) continue;
        }
        hits.push({
          kind: "vocab", fKey, badge: `詞彙・${v.level}`, tab: "vocab", level: v.level,
          title: v.jp || "", sub: [v.kana, v.romaji].filter(Boolean).join(" · "),
          meaning: [v.meaning, v.en].filter(Boolean).join(" — "),
          ex: Array.isArray(v.ex) && v.ex[0] ? `${stripRuby(v.ex[0][0] || "")}${v.ex[0][1] ? " / " + v.ex[0][1] : ""}` : "",
          anki: {
            front: v.jp || "",
            reading: [v.kana, v.romaji].filter(Boolean).join(" · "),
            meaning: [v.meaning, v.en].filter(Boolean).join("<br>"),
            example: Array.isArray(v.ex) && v.ex[0] ? `${renderRuby(v.ex[0][0] || "")}${v.ex[0][1] ? "<br>" + esc(v.ex[0][1]) : ""}` : "",
            tags: `nihongo vocab ${v.level ? "JLPT_" + v.level : ""}`
          }
        });
        c++;
        if (c >= MAX_PER) break;
      }
    }

    // Grammar
    if (gsScope === "all" || gsScope === "grammar" || gsScope === "fav") {
      let c = 0;
      for (const g of getCombinedGrammar("ALL")) {
        const fKey = `grammar:${g.id}`;
        if (gsScope === "fav" && !favSet.has(fKey)) continue;
        if (q) {
          const exArr = Array.isArray(g.ex) ? g.ex : [];
          const exHit = exArr.some((ex) => {
            if (!ex) return false;
            const jp = stripRuby(ex.jp || ex[0] || "").toLowerCase();
            const zh = String(ex.zh || ex[1] || "").toLowerCase();
            const rm = String(ex.romaji || "").toLowerCase();
            return jp.includes(q) || zh.includes(q) || rm.includes(q);
          });
          const ok =
            (g.pattern && g.pattern.toLowerCase().includes(q)) ||
            (g.meaning && g.meaning.toLowerCase().includes(q)) ||
            (g.form && g.form.toLowerCase().includes(q)) ||
            (g.exJp && g.exJp.toLowerCase().includes(q)) ||
            (g.exRomaji && g.exRomaji.toLowerCase().includes(q)) ||
            (g.exZh && g.exZh.toLowerCase().includes(q)) ||
            exHit;
          if (!ok) continue;
        }
        const firstEx = Array.isArray(g.ex) && g.ex[0] ? g.ex[0] : null;
        hits.push({
          kind: "grammar", fKey, badge: `文法・${g.level}`, tab: "grammar", level: g.level,
          title: g.pattern || "", sub: g.form || "", meaning: g.meaning || "",
          ex: firstEx ? `${stripRuby(firstEx.jp || firstEx[0] || "")}${firstEx.zh || firstEx[1] ? " / " + (firstEx.zh || firstEx[1]) : ""}` : (g.exJp || ""),
          anki: {
            front: g.pattern || "",
            reading: g.form || "",
            meaning: g.meaning || "",
            example: firstEx ? `${renderRuby(firstEx.jp || firstEx[0] || "")}<br>${esc(firstEx.zh || firstEx[1] || "")}` : esc(g.exJp || ""),
            tags: `nihongo grammar ${g.level ? "JLPT_" + g.level : ""}`
          }
        });
        c++;
        if (c >= MAX_PER) break;
      }
    }

    // Verbs
    if ((gsScope === "all" || gsScope === "verb" || gsScope === "fav") && Array.isArray(typeof verbsData !== "undefined" ? verbsData : null)) {
      let c = 0;
      for (const v of verbsData) {
        const fKey = `verb:${v.dict || v.reading}`;
        if (gsScope === "fav" && !favSet.has(fKey)) continue;
        if (q) {
          const ok =
            (v.dict && v.dict.toLowerCase().includes(q)) ||
            (v.reading && v.reading.toLowerCase().includes(q)) ||
            (v.m && v.m.toLowerCase().includes(q)) ||
            (v.en && v.en.toLowerCase().includes(q));
          if (!ok) continue;
        }
        hits.push({
          kind: "verb", fKey, badge: `動詞・${v.level || ""}`, tab: "verbs", level: v.level || "",
          title: v.dict || "", sub: v.reading || "", meaning: v.m || v.en || "", ex: "",
          anki: {
            front: v.dict || "",
            reading: v.reading || "",
            meaning: v.m || v.en || "",
            example: "",
            tags: `nihongo verb ${v.level ? "JLPT_" + v.level : ""}`
          }
        });
        c++;
        if (c >= MAX_PER) break;
      }
    }

    // Kanji
    if ((gsScope === "all" || gsScope === "kanji" || gsScope === "fav") && Array.isArray(kanjiData)) {
      let c = 0;
      for (const k of kanjiData) {
        const fKey = `kanji:${k.c}`;
        if (gsScope === "fav" && !favSet.has(fKey)) continue;
        if (q) {
          const ok =
            (k.c && k.c.includes(q)) ||
            (k.m && k.m.toLowerCase().includes(q)) ||
            (Array.isArray(k.on) ? k.on.some((x) => String(x).toLowerCase().includes(q)) : (k.on && String(k.on).toLowerCase().includes(q))) ||
            (Array.isArray(k.kun) ? k.kun.some((x) => String(x).toLowerCase().includes(q)) : (k.kun && String(k.kun).toLowerCase().includes(q))) ||
            (k.r && k.r.toLowerCase().includes(q));
          if (!ok) continue;
        }
        hits.push({
          kind: "kanji", fKey, badge: `漢字・${k.lvl || k.level || ""}`, tab: "kanji", level: k.lvl || k.level || "",
          title: k.c || "", sub: [k.on ? `音:${Array.isArray(k.on) ? k.on.join("・") : k.on}` : "", k.kun ? `訓:${Array.isArray(k.kun) ? k.kun.join("・") : k.kun}` : ""].filter(Boolean).join(" "),
          meaning: k.m || "", ex: "",
          anki: {
            front: k.c || "",
            reading: [k.on ? `音:${Array.isArray(k.on) ? k.on.join("・") : k.on}` : "", k.kun ? `訓:${Array.isArray(k.kun) ? k.kun.join("・") : k.kun}` : ""].filter(Boolean).join(" "),
            meaning: k.m || "",
            example: "",
            tags: `nihongo kanji ${(k.lvl || k.level) ? "JLPT_" + (k.lvl || k.level) : ""}`
          }
        });
        c++;
        if (c >= MAX_PER) break;
      }
    }

    // Reading passages (Batch 4)
    if ((gsScope === "all" || gsScope === "reading" || gsScope === "fav") && Array.isArray(readingDataCache)) {
      for (const p of readingDataCache) {
        const fKey = `reading:${p.id}`;
        if (gsScope === "fav" && !favSet.has(fKey)) continue;
        if (q) {
          const txt = [p.title, ...(p.paragraphs || []).map((x) => stripRuby(x.jp) + " " + (x.zh || ""))].join(" ").toLowerCase();
          if (!txt.includes(q)) continue;
        }
        hits.push({
          kind: "reading", fKey, badge: `讀解・${p.level}`, tab: "reading", level: p.level,
          title: stripRuby(p.title || ""), sub: p.genre || "", meaning: `${(p.questions || []).length} 題理解練習`, ex: "",
          anki: { front: stripRuby(p.title || ""), reading: p.level || "", meaning: p.genre || "", example: "", tags: `nihongo reading JLPT_${p.level}` }
        });
      }
    }

    gsLastResults = hits;
    if (st) st.textContent = hits.length ? `搵到 ${hits.length} 項結果${hits.length >= MAX_PER ? "（已截斷顯示前段）" : ""}。` : "搵唔到相符內容，試下換個關鍵字。";
    box.innerHTML = hits.map((h) => {
      const isFav = favSet.has(h.fKey);
      return `
        <div style="border:1px solid var(--border); border-radius:10px; padding:10px 12px; background:var(--surface);">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
            <div style="min-width:0;">
              <span class="jlpt-badge jlpt-${esc(h.level || "N5")}" style="font-size:11px; margin-right:6px;">${esc(h.badge)}</span>
              <strong style="font-family:var(--font-jp); font-size:15px;">${esc(h.title)}</strong>
              ${h.sub ? `<span style="font-size:12px; color:var(--text-muted); margin-left:6px;">${esc(h.sub)}</span>` : ""}
            </div>
            <div style="display:flex; gap:6px; flex-shrink:0;">
              <button type="button" class="icon-btn ${isFav ? "learned" : ""}" data-gs-fav="${esc(h.fKey)}" style="min-height:28px; padding:2px 8px; font-size:12px;">${isFav ? "★" : "☆"}</button>
              <button type="button" class="icon-btn" data-gs-jump="${esc(h.tab)}" data-gs-q="${esc(rawQ)}" data-gs-fav="${esc(h.fKey)}" style="min-height:28px; padding:2px 8px; font-size:12px;">前往</button>
            </div>
          </div>
          ${h.meaning ? `<div style="font-size:13px; margin-top:4px;">${esc(h.meaning)}</div>` : ""}
          ${h.ex ? `<div style="font-size:12px; color:var(--text-muted); margin-top:4px;">${esc(h.ex)}</div>` : ""}
        </div>`;
    }).join("");
  }

  document.getElementById("openGlobalSearchBtn")?.addEventListener("click", openGlobalSearch);
  document.getElementById("gsCloseBtn")?.addEventListener("click", closeGlobalSearch);
  document.getElementById("globalSearchModal")?.addEventListener("click", (e) => {
    if (e.target.id === "globalSearchModal") closeGlobalSearch();
  });
  document.getElementById("gsInput")?.addEventListener("input", debounce(() => runGlobalSearch(), 180));
  document.getElementById("gsScopes")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-gscope]");
    if (!btn) return;
    gsScope = btn.dataset.gscope;
    document.querySelectorAll("#gsScopes [data-gscope]").forEach((b) => b.classList.toggle("active", b === btn));
    runGlobalSearch();
  });
  document.getElementById("gsAnkiBtn")?.addEventListener("click", () => {
    exportAnkiTsv(gsLastResults.map((h) => h.anki), `nihongo-anki-${gsScope}-${todayStr()}.tsv`);
  });
  document.getElementById("gsResults")?.addEventListener("click", (e) => {
    const fb = e.target.closest("[data-gs-fav]");
    if (fb) {
      const added = toggleFavKey(fb.dataset.gsFav);
      fb.classList.toggle("learned", added);
      fb.textContent = added ? "★" : "☆";
      showToast(added ? "已加入收藏！" : "已取消收藏");
      if (gsScope === "fav" && !added) runGlobalSearch();
      return;
    }
    const jb = e.target.closest("[data-gs-jump]");
    if (jb) {
      const tab = jb.dataset.gsJump;
      const q = jb.dataset.gsQ || "";
      closeGlobalSearch();
      const navBtn = document.querySelector(`#navTabs .nav-btn[data-tab="${tab}"]`);
      navBtn?.click();
      if (tab === "reading") {
        const rid = (jb.dataset.gsFav || "").replace(/^reading:/, "");
        if (rid) { readingActiveId = rid; readingAnswers = {}; readingSubmitted = false; renderReadingTab(); }
      } else if (tab === "vocab" && q) {
        document.querySelector('#vocabLevels [data-level="ALL"]')?.click();
        const si = document.getElementById("vocabSearch");
        if (si) si.value = q;
        vocabQuery = q;
        refreshVocab(true);
      } else if (tab === "grammar" && q) {
        document.querySelector('#grammarLevels [data-glevel="ALL"]')?.click();
        const si = document.getElementById("grammarSearch");
        if (si) si.value = q;
        grammarQuery = q;
        refreshGrammar(true);
      }
    }
  });
  document.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) || "";
    if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(tag) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      openGlobalSearch();
    } else if (e.key === "Escape") {
      closeGlobalSearch();
    }
  });

  // ---- TAB: READING COMPREHENSION ----
  let readingLevel = "ALL";
  let readingActiveId = null;
  let readingShowRuby = true;
  let readingShowZh = false;
  let readingSubmitted = false;
  let readingAnswers = {};
  let readingHighlightPara = null;

  async function ensureReadingData() {
    if (Array.isArray(readingDataCache)) return readingDataCache;
    try {
      const data = await fetchJSON("./data/reading.json");
      readingDataCache = Array.isArray(data) ? data : [];
    } catch (e) {
      readingDataCache = null;
      return [];
    }
    return readingDataCache;
  }

  function readingTextHtml(txt) {
    return readingShowRuby ? renderRuby(txt) : esc(stripRuby(txt));
  }

  async function renderReadingTab() {
    const listEl = document.getElementById("readingList");
    const viewerEl = document.getElementById("readingViewer");
    if (!listEl || !viewerEl) return;
    const data = await ensureReadingData();
    if (!data.length) {
      listEl.innerHTML = '<div class="card" style="color:var(--text-muted);">離線狀態下未能讀取讀解資料，請連線後重新整理。</div>';
      viewerEl.style.display = "none";
      return;
    }

    if (readingActiveId) {
      const p = data.find((x) => x.id === readingActiveId);
      if (p) {
        listEl.style.display = "none";
        viewerEl.style.display = "block";
        const fullSpeak = (p.paragraphs || []).map((x) => stripRuby(x.jp)).join(" ");
        const parasHtml = (p.paragraphs || []).map((para, idx) => {
          const hl = readingSubmitted && readingHighlightPara === idx;
          return `
            <div style="padding:12px 14px; border-radius:10px; margin-bottom:10px; border:1px solid ${hl ? "var(--primary)" : "var(--border)"}; background:${hl ? "var(--primary-soft)" : "var(--surface)"};">
              <div style="font-size:11px; color:var(--text-muted); margin-bottom:4px; font-weight:700;">第 ${idx + 1} 段${hl ? " · 依據段落" : ""}</div>
              <div style="font-family:var(--font-jp); font-size:16px; line-height:2.05;">${readingTextHtml(para.jp)}</div>
              ${readingShowZh || readingSubmitted ? `<div style="margin-top:8px; padding-top:8px; border-top:1px dashed var(--border); font-size:13.5px; color:var(--text-muted); line-height:1.6;">${esc(para.zh)}</div>` : ""}
            </div>`;
        }).join("");

        let score = 0;
        const qsHtml = (p.questions || []).map((q, qi) => {
          const chosen = readingAnswers[qi];
          const isOk = chosen === q.answer;
          if (readingSubmitted && isOk) score += 1;
          const optsHtml = (q.options || []).map((opt) => {
            const selected = chosen === opt;
            let st = "border:1px solid var(--border); background:var(--surface);";
            if (readingSubmitted) {
              if (opt === q.answer) st = "border:1.5px solid var(--success); background:rgba(22,163,74,.1);";
              else if (selected) st = "border:1.5px solid #dc2626; background:rgba(220,38,38,.08);";
            } else if (selected) {
              st = "border:1.5px solid var(--primary); background:var(--primary-soft);";
            }
            return `<button type="button" data-rq="${qi}" data-ropt="${esc(opt)}" style="text-align:left; padding:10px 12px; border-radius:10px; font-family:var(--font-jp); font-size:14.5px; cursor:pointer; color:var(--text); ${st}" ${readingSubmitted ? "disabled" : ""}>${readingTextHtml(opt)}</button>`;
          }).join("");

          return `
            <div class="card" style="margin-bottom:12px;">
              <div style="font-size:12px; font-weight:700; color:var(--primary); margin-bottom:4px;">第 ${qi + 1} 題</div>
              <div style="font-family:var(--font-jp); font-size:15px; line-height:1.9; margin-bottom:10px;">${readingTextHtml(q.q)}</div>
              <div style="display:grid; grid-template-columns:1fr; gap:8px;">${optsHtml}</div>
              ${readingSubmitted ? `
                <div style="margin-top:10px; padding:10px 12px; border-radius:10px; background:var(--surface-2); font-size:13px; line-height:1.65;">
                  <strong style="color:${isOk ? "var(--success)" : "#dc2626"};">${isOk ? "✓ 正確" : "✗ 答錯"}</strong>
                  · 正解：<span style="font-family:var(--font-jp); font-weight:700;">${readingTextHtml(q.answer)}</span>
                  <div style="margin-top:4px; color:var(--text-muted);">${readingTextHtml(q.explain)}</div>
                  <button type="button" class="icon-btn" data-r-hl="${q.evidencePara}" style="margin-top:6px; font-size:12px; min-height:28px; padding:2px 8px;">高亮依據：第 ${(q.evidencePara || 0) + 1} 段</button>
                </div>` : ""}
            </div>`;
        }).join("");

        viewerEl.innerHTML = `
          <div class="card" style="margin-bottom:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
              <button type="button" class="btn" id="readingBackBtn" style="min-height:34px; padding:4px 12px; font-size:13px;">← 返回列表</button>
              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="icon-btn" id="readingRubyToggle">${readingShowRuby ? "假名：開" : "假名：關"}</button>
                <button type="button" class="icon-btn" id="readingZhToggle">${readingShowZh || readingSubmitted ? "譯文：開" : "譯文：關"}</button>
                <button type="button" class="icon-btn" data-speak="${esc(fullSpeak)}">🔊 朗讀全文</button>
              </div>
            </div>
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:12px;">
              <span class="jlpt-badge jlpt-${esc(p.level)}">${esc(p.level)}</span>
              <span style="font-size:12px; color:var(--text-muted);">${esc(p.genre || "")}</span>
              <h3 style="margin:0; font-family:var(--font-jp); font-size:18px;">${readingTextHtml(p.title)}</h3>
            </div>
            ${parasHtml}
          </div>
          <div>${qsHtml}</div>
          <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin-top:8px;">
            ${!readingSubmitted
              ? `<button type="button" class="btn btn-primary" id="readingSubmitBtn">提交答案並核對</button>`
              : `<strong style="font-size:15px;">得分：${score} / ${(p.questions || []).length}</strong>
                 <button type="button" class="btn" id="readingRetryBtn">↻ 再做一次</button>`}
          </div>`;
        return;
      }
    }

    listEl.style.display = "grid";
    viewerEl.style.display = "none";
    const filtered = readingLevel === "ALL" ? data : data.filter((x) => x.level === readingLevel);
    listEl.innerHTML = filtered.map((p) => {
      const done = state.readingDone && state.readingDone[p.id];
      return `
        <article class="card" style="display:flex; flex-direction:column; gap:8px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="jlpt-badge jlpt-${esc(p.level)}">${esc(p.level)}</span>
            <span style="font-size:12px; color:${done ? "var(--success)" : "var(--text-muted)"}; font-weight:600;">
              ${done ? `✓ ${done.score}/${done.total}` : `${(p.questions || []).length} 題`}
            </span>
          </div>
          <h3 style="margin:0; font-family:var(--font-jp); font-size:16px;">${renderRuby(p.title)}</h3>
          <div style="font-size:12.5px; color:var(--text-muted);">${esc(p.genre || "")} · ${(p.paragraphs || []).length} 段</div>
          <button type="button" class="btn btn-primary" data-ropen="${esc(p.id)}" style="margin-top:auto; min-height:36px; font-size:13px;">開始閱讀</button>
        </article>`;
    }).join("");
  }

  document.getElementById("readingLevels")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-rlevel]");
    if (!btn) return;
    readingLevel = btn.dataset.rlevel;
    readingActiveId = null;
    document.querySelectorAll("#readingLevels [data-rlevel]").forEach((b) => b.classList.toggle("active", b === btn));
    renderReadingTab();
  });
  document.getElementById("readingList")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-ropen]");
    if (!btn) return;
    readingActiveId = btn.dataset.ropen;
    if (Array.isArray(readingDataCache)) {
      const rp = readingDataCache.find((x) => x.id === readingActiveId);
      if (rp) (rp.questions || []).forEach((qq) => { qq.options = shuffle([...(qq.options || [])]); });
    }
    readingAnswers = {};
    readingSubmitted = false;
    readingShowZh = false;
    readingHighlightPara = null;
    renderReadingTab();
    window.scrollTo({ top: 0, behavior: window.NihongoEink ? window.NihongoEink.scrollBehavior() : "smooth" });
  });
  document.getElementById("readingViewer")?.addEventListener("click", async (e) => {
    if (e.target.closest("#readingBackBtn")) {
      readingActiveId = null;
      renderReadingTab();
      return;
    }
    if (e.target.closest("#readingRubyToggle")) {
      readingShowRuby = !readingShowRuby;
      renderReadingTab();
      return;
    }
    if (e.target.closest("#readingZhToggle")) {
      readingShowZh = !readingShowZh;
      renderReadingTab();
      return;
    }
    const hlBtn = e.target.closest("[data-r-hl]");
    if (hlBtn) {
      readingHighlightPara = Number(hlBtn.dataset.rHl);
      renderReadingTab();
      return;
    }
    const optBtn = e.target.closest("[data-rq]");
    if (optBtn && !readingSubmitted) {
      readingAnswers[Number(optBtn.dataset.rq)] = optBtn.dataset.ropt;
      renderReadingTab();
      return;
    }
    if (e.target.closest("#readingRetryBtn")) {
      readingAnswers = {};
      readingSubmitted = false;
      readingHighlightPara = null;
      renderReadingTab();
      return;
    }
    if (e.target.closest("#readingSubmitBtn")) {
      const data = await ensureReadingData();
      const p = data.find((x) => x.id === readingActiveId);
      if (!p) return;
      const qs = p.questions || [];
      let score = 0;
      state.wrong = Array.isArray(state.wrong) ? state.wrong : [];
      qs.forEach((q, qi) => {
        const chosen = readingAnswers[qi];
        if (chosen === q.answer) {
          score += 1;
        } else {
          const wid = `reading:${p.level.toLowerCase()}:${p.id}:q${qi + 1}`;
          if (!state.wrong.some((w) => w && w.id === wid)) {
            state.wrong.push({
              id: wid,
              typeLabel: `長文讀解・${p.level}`,
              prompt: stripRuby(q.q),
              answer: stripRuby(q.answer),
              explain: stripRuby(q.explain || "")
            });
          }
        }
      });
      state.readingDone = state.readingDone || {};
      state.readingDone[p.id] = { score, total: qs.length, date: todayStr() };
      readingSubmitted = true;
      readingHighlightPara = qs[0] ? qs[0].evidencePara : 0;
      saveState();
      syncWrongToSrs();
      updateSrsBadges();
      renderReadingTab();
      showToast(`讀解完成！得分 ${score} / ${qs.length}`);
    }
  });

  // ---- Lazy Tab Activation ----
  const tabLoaded = {};
  function handleTabActivated(tab) {
    if (tab === "vocab" && !tabLoaded.vocab) {
      tabLoaded.vocab = true;
      refreshVocab(true);
    } else if (tab === "grammar" && !tabLoaded.grammar) {
      tabLoaded.grammar = true;
      refreshGrammar(true);
    } else if (tab === "verbs" && !tabLoaded.verbs) {
      tabLoaded.verbs = true;
      refreshVerbs();
    } else if (tab === "kanji" && !tabLoaded.kanji) {
      tabLoaded.kanji = true;
      refreshKanji();
    } else if (tab === "workshop") {
      renderWorkshop();
    } else if (tab === "reading") {
      renderReadingTab();
    } else if (tab === "books" && !tabLoaded.books) {
      tabLoaded.books = true;
      refreshBooks();
    } else if (tab === "flashcards" && !tabLoaded.flashcards) {
      tabLoaded.flashcards = true;
      rebuildFlashcards(false);
    } else if (tab === "quiz" && !tabLoaded.quiz) {
      tabLoaded.quiz = true;
      startQuiz();
    } else if (tab === "levels") {
      if (typeof renderLevelsPage === "function") renderLevelsPage();
    } else if (tab === "progress") {
      renderProgress();
      renderPacks();
    } else if (tab === "kana") {
      // Re-render so the green frame / ✓ reflects kana mastered in the
      // flashcard or quiz tab since this grid was last drawn.
      if (typeof renderKanaGrid === "function") renderKanaGrid();
    }
  }

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-practice]");
    if (btn) switchToTab(btn.dataset.practice, true);
  });

  document.getElementById("navTabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".nav-btn");
    if (btn && btn.dataset.tab) switchToTab(btn.dataset.tab, false);
  });

  // ---- Mobile A + C Controls (Bottom Tab Bar, More Sheet, Auto-hide Header, FAB, Sticky Split) ----
  const TAB_SEARCH_MAP = {
    vocab: "vocabSearch",
    grammar: "grammarSearch",
    verbs: "verbSearch",
    kanji: "kanjiSearch",
    books: "booksSearchInput"
  };
  let currentActiveTab = "kana";
  const moreSheet = document.getElementById("mobileMoreSheet");
  const fabWrap = document.getElementById("mobileFabWrap");
  const quickFilterBtn = document.getElementById("mobileQuickFilterBtn");

  function syncQuickFilterBtn() {
    if (!quickFilterBtn) return;
    quickFilterBtn.style.display = TAB_SEARCH_MAP[currentActiveTab] && !bookReaderOpen ? "inline-flex" : "none";
  }

  function switchToTab(tab, scrollTop = true) {
    if (!tab) return;
    currentActiveTab = tab;
    if (typeof window.activateTabVisual === "function") window.activateTabVisual(tab);
    handleTabActivated(tab);
    moreSheet?.classList.remove("open");
    syncQuickFilterBtn();
    document.querySelector(".app-header")?.classList.remove("header-hidden");
    if (scrollTop) window.scrollTo({ top: 0, behavior: "instant" });
  }

  document.getElementById("mobileBottomBar")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-mtab]");
    if (btn) {
      switchToTab(btn.dataset.mtab, true);
      return;
    }
    if (e.target.closest("#mobileMoreBtn")) {
      moreSheet?.classList.add("open");
    }
  });

  document.getElementById("mobileMoreGrid")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-mtab]");
    if (btn) switchToTab(btn.dataset.mtab, true);
  });
  document.getElementById("mobileMoreCloseBtn")?.addEventListener("click", () => {
    moreSheet?.classList.remove("open");
  });

  // Sticky split collapse/expand delegation (Kanji & Verbs)
  document.addEventListener("click", (e) => {
    const toggleBtn = e.target.closest("[data-split-toggle]");
    if (toggleBtn) {
      const target = document.getElementById(toggleBtn.dataset.splitToggle);
      if (target) target.classList.toggle("collapsed", toggleBtn.dataset.expand !== "1");
      return;
    }
    const jumpBtn = e.target.closest("[data-jump-search]");
    if (jumpBtn) {
      const targetId = jumpBtn.dataset.jumpSearch;
      window.scrollTo({ top: 0, behavior: window.NihongoEink ? window.NihongoEink.scrollBehavior() : "smooth" });
      setTimeout(() => document.getElementById(targetId)?.focus(), 250);
    }
  });

  document.getElementById("vocabStripShuffleBtn")?.addEventListener("click", () => {
    document.getElementById("vocabShuffleBtn")?.click();
  });

  document.getElementById("mobileTopBtn")?.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: window.NihongoEink ? window.NihongoEink.scrollBehavior() : "smooth" });
  });

  quickFilterBtn?.addEventListener("click", () => {
    const targetId = TAB_SEARCH_MAP[currentActiveTab];
    window.scrollTo({ top: 0, behavior: window.NihongoEink ? window.NihongoEink.scrollBehavior() : "smooth" });
    if (targetId) setTimeout(() => document.getElementById(targetId)?.focus(), 260);
  });

  // Auto-hide header & show FAB on scroll
  let lastScrollY = window.scrollY || 0;
  let scrollTicking = false;
  const appHeader = document.querySelector(".app-header");
  window.addEventListener(
    "scroll",
    () => {
      if (scrollTicking) return;
      scrollTicking = true;
      requestAnimationFrame(() => {
        const y = window.scrollY || 0;
        const dy = y - lastScrollY;
        if (appHeader && window.innerWidth <= 819) {
          if (y < 40) appHeader.classList.remove("header-hidden");
          else if (dy > 8 && y > 72) appHeader.classList.add("header-hidden");
          else if (dy < -6) appHeader.classList.remove("header-hidden");
        }
        if (fabWrap) fabWrap.classList.toggle("show", y > 240);
        lastScrollY = y;
        scrollTicking = false;
      });
    },
    { passive: true }
  );
  syncQuickFilterBtn();

  // ---- Service Worker Registration & Update Bar ----
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (refreshing) return;
      refreshing = true;
      location.reload();
    });

    const showUpdatePrompt = (worker) => {
      const bar = document.getElementById("updateBar");
      const btn = document.getElementById("updateBtn");
      if (!bar || !btn) return;
      bar.style.display = "flex";
      btn.onclick = () => worker.postMessage({ type: "SKIP_WAITING" });
    };

    navigator.serviceWorker
      .register("./sw.js")
      .then((reg) => {
        reg.update().catch(() => {});
        if (reg.waiting) showUpdatePrompt(reg.waiting);
        reg.addEventListener("updatefound", () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener("statechange", () => {
            if (nw.state === "installed" && navigator.serviceWorker.controller) {
              showUpdatePrompt(nw);
            }
          });
        });
      })
      .catch(() => {});
  }

  // ---- In-app reader deep links: #topic=<id>&lesson=<lessonId> ----
  // Lets a shared link open the right book/lesson inside the main app.
  // Navigation inside the app uses history.replaceState (no extra history
  // entries), so this listener mainly handles external links and back/forward.
  window.addEventListener("hashchange", () => {
    const h = parseBookHash();
    if (h.topic) openBookInApp(h.topic, h.lesson);
    else if (bookReaderOpen) closeBookReader(false);
  });


  // ---- Level drawer: pick a level, everything for that level in one menu ----
  const LEVEL_COUNTS = { N5: [2000, 80, 1968], N4: [2001, 110, 2885], N3: [3550, 145, 853], N2: [6050, 193, 915], N1: [8050, 152, 671] };
  let drawerLevel = "N5";
  const drawerEl = document.getElementById("levelDrawer");
  const drawerBackdrop = document.getElementById("levelDrawerBackdrop");
  function closeLevelDrawer() { drawerEl?.classList.remove("open"); if (drawerBackdrop) drawerBackdrop.hidden = true; }
  async function renderLevelDrawer(lvBoxId = "levelDrawerLevels", bodyId = "levelDrawerBody") {
    const lvBox = document.getElementById(lvBoxId);
    const body = document.getElementById(bodyId);
    if (!lvBox || !body) return;
    lvBox.innerHTML = LEVELS.map((lv) => `<button type="button" data-dlevel="${lv}" class="${lv === drawerLevel ? "active" : ""}">${lv}</button>`).join("");
    const [nv, ng, ne] = LEVEL_COUNTS[drawerLevel];
    body.innerHTML = `<h4>${drawerLevel} 全部內容</h4>` +
      `<button type="button" class="level-drawer-item" data-dact="vocab"><strong>詞彙</strong> <small>${nv.toLocaleString()} 個詞</small></button>` +
      `<button type="button" class="level-drawer-item" data-dact="grammar"><strong>文法</strong> <small>${ng} 個文法點</small></button>` +
      `<button type="button" class="level-drawer-item" data-dact="quiz"><strong>練習與模擬試</strong> <small>${ne.toLocaleString()} 題練習＋JLPT ${drawerLevel} 模擬試</small></button>` +
      `<h4>文法詳解 ${drawerLevel} 全部課文</h4><div id="${bodyId}-lessons"><small>載入中…</small></div>` +
      `<h4>${drawerLevel} 教材冊</h4><div id="${bodyId}-books"><small>載入中…</small></div>`;
    try {
      const book = await fetchJSON(`./topics/grammar-detail-${drawerLevel.toLowerCase()}.json`);
      const lessons = (book && book.lessons) || [];
      const box = document.getElementById(bodyId + "-lessons");
      if (box) box.innerHTML = lessons.map((l, i) => `<button type="button" class="level-drawer-lesson" data-dlesson="${esc(l.id)}">${String(i + 1).padStart(2, "0")}　${esc(l.title)}</button>`).join("");
    } catch (e) {}
    try {
      const cat = await fetchJSON("./topics/catalog.json");
      const books = (cat || []).filter((b) => (b.levels || "").includes(drawerLevel));
      const box = document.getElementById(bodyId + "-books");
      if (box) box.innerHTML = books.map((b) => `<button type="button" class="level-drawer-item" data-dbook="${esc(b.id)}">${esc(b.title)} <small>${esc(b.levels || "")} · ${b.count || ""} 課</small></button>`).join("") || "<small>冇</small>";
    } catch (e) {}
  }
  function renderLevelsPage() { renderLevelDrawer("levelsPageLevels", "levelsPageBody"); }
  document.getElementById("levelsPageLevels")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-dlevel]"); if (!b) return; drawerLevel = b.dataset.dlevel; renderLevelsPage();
  });
  document.getElementById("levelsPageBody")?.addEventListener("click", (e) => {
    const lesson = e.target.closest("[data-dlesson]");
    if (lesson) { openBookInApp(`grammar-detail-${drawerLevel.toLowerCase()}`, lesson.dataset.dlesson); return; }
    const book = e.target.closest("[data-dbook]");
    if (book) { openBookInApp(book.dataset.dbook, null); return; }
    const act = e.target.closest("[data-dact]");
    if (!act) return;
    if (act.dataset.dact === "vocab") { switchToTab("vocab", true); document.querySelector(`#vocabLevels [data-level="${drawerLevel}"]`)?.click(); }
    else if (act.dataset.dact === "grammar") { switchToTab("grammar", true); document.querySelector(`#grammarLevels [data-glevel="${drawerLevel}"]`)?.click(); }
    else if (act.dataset.dact === "quiz") { switchToTab("quiz", true); }
  });
  document.getElementById("openLevelDrawerBtn")?.addEventListener("click", () => {
    drawerEl?.classList.add("open"); if (drawerBackdrop) drawerBackdrop.hidden = false; renderLevelDrawer();
  });
  document.getElementById("closeLevelDrawerBtn")?.addEventListener("click", closeLevelDrawer);
  drawerBackdrop?.addEventListener("click", closeLevelDrawer);
  document.getElementById("levelDrawerLevels")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-dlevel]"); if (!b) return; drawerLevel = b.dataset.dlevel; renderLevelDrawer();
  });
  document.getElementById("levelDrawerBody")?.addEventListener("click", (e) => {
    const lesson = e.target.closest("[data-dlesson]");
    if (lesson) { closeLevelDrawer(); openBookInApp(`grammar-detail-${drawerLevel.toLowerCase()}`, lesson.dataset.dlesson); return; }
    const book = e.target.closest("[data-dbook]");
    if (book) { closeLevelDrawer(); openBookInApp(book.dataset.dbook, null); return; }
    const act = e.target.closest("[data-dact]");
    if (!act) return;
    closeLevelDrawer();
    if (act.dataset.dact === "vocab") {
      switchToTab("vocab", true);
      document.querySelector(`#vocabLevels [data-level="${drawerLevel}"]`)?.click();
    } else if (act.dataset.dact === "grammar") {
      switchToTab("grammar", true);
      document.querySelector(`#grammarLevels [data-glevel="${drawerLevel}"]`)?.click();
    } else if (act.dataset.dact === "quiz") {
      switchToTab("quiz", true);
    }
  });

  // ---- 練習工房：句子重組 / 填充 / JLPT短測 / 時鐘 / 數字生成器 ----
  const WS = { mode: "reorder", level: "N5", data: null, q: null, picked: [], score: 0, total: 0,
    short: null, clockH: 9, clockM: 30, numStr: "", packs: {} };
  const WS_HOUR_KANA = {1:"いちじ",2:"にじ",3:"さんじ",4:"よじ",5:"ごじ",6:"ろくじ",7:"しちじ",8:"はちじ",9:"くじ",10:"じゅうじ",11:"じゅういちじ",12:"じゅうにじ"};
  const WS_MIN1 = {1:"いっぷん",2:"にふん",3:"さんぷん",4:"よんぷん",5:"ごふん",6:"ろっぷん",7:"ななふん",8:"はっぷん",9:"きゅうふん"};
  function wsMinKana(m){ if(!m) return ""; if(m<10) return WS_MIN1[m];
    const t=Math.floor(m/10)*10,o=m%10;
    const tens={10:"じゅっ",20:"にじゅっ",30:"さんじゅっ",40:"よんじゅっ",50:"ごじゅっ"}[t];
    return o===0? tens+"ぷん" : wsNumKana(t)+WS_MIN1[o]; }
  const WS_ONES=["","いち","に","さん","よん","ご","ろく","なな","はち","きゅう"];
  function wsUnder10000(x){ let s=""; const th=Math.floor(x/1000),h=Math.floor(x%1000/100),t=Math.floor(x%100/10),o=x%10;
    if(th) s+=({1:"せん",3:"さんぜん",8:"はっせん"})[th]||WS_ONES[th]+"せん";
    if(h) s+=({1:"ひゃく",3:"さんびゃく",6:"ろっぴゃく",8:"はっぴゃく"})[h]||WS_ONES[h]+"ひゃく";
    if(t) s+= t===1?"じゅう":WS_ONES[t]+"じゅう";
    if(o) s+=WS_ONES[o]; return s; }
  function wsNumKana(n){ if(n===0) return "れい";
    const oku=Math.floor(n/1e8),man=Math.floor(n%1e8/1e4),rest=n%1e4; let s="";
    if(oku) s+=wsUnder10000(oku)+"おく";
    if(man) s+=wsUnder10000(man)+"まん";
    if(rest) s+=wsUnder10000(rest); return s; }
  function wsNumParts(n){ if(n===0) return ["part-num-0"];
    const parts=[]; const groups=[[Math.floor(n/1e8),"part-oku"],[Math.floor(n%1e8/1e4),"part-man"],[n%1e4,null]];
    for(const [g,unit] of groups){ if(!g) continue;
      const th=Math.floor(g/1000)*1000,h=Math.floor(g%1000/100)*100,t=Math.floor(g%100/10)*10,o=g%10;
      [th,h,t,o].forEach(v=>{ if(v) parts.push("part-num-"+v); });
      if(unit) parts.push(unit); }
    return parts; }
  async function wsPack(name){ if(!WS.packs[name]){ try{ WS.packs[name]=await fetchJSON("./audio/"+name); }catch(e){ WS.packs[name]={}; } } return WS.packs[name]; }
  let wsAudio=null;
  async function wsPlayKeys(packName,keys,fallbackText){
    const pack=await wsPack(packName); const clips=keys.filter(k=>pack[k]);
    if(!clips.length){ if(fallbackText&&typeof speakJP==="function") speakJP(fallbackText); return; }
    let i=0; const next=()=>{ if(i>=clips.length) return;
      wsAudio=new Audio("data:audio/mpeg;base64,"+pack[clips[i++]]);
      wsAudio.onended=next; wsAudio.onerror=next; wsAudio.play().catch(()=>{}); };
    if(wsAudio){ try{wsAudio.pause();}catch(e){} } next(); }
  function wsWrong(id,label,prompt,answer,explain){
    const w={id,level:WS.level,typeLabel:label,prompt,options:[answer],answer,explain,speak:""};
    state.wrong=(state.wrong||[]).filter(x=>x.id!==id); state.wrong.push(w);
    state.wrong=state.wrong.slice(-300); syncWrongToSrs(); saveState(); updateSrsBadges(); }
  async function wsEnsureData(){ if(!WS.data) WS.data=await fetchJSON("./data/practice.json"); }
  function wsBody(){ return document.getElementById("wsBody"); }
  async function renderWorkshop(){
    document.getElementById("wsLevelRow").style.display = (WS.mode==="clock"||WS.mode==="number")?"none":"flex";
    if(WS.mode==="reorder") return wsRenderReorder();
    if(WS.mode==="fill") return wsRenderFill();
    if(WS.mode==="short") return wsRenderShortStart();
    if(WS.mode==="clock") return wsRenderClock();
    if(WS.mode==="number") return wsRenderNumber();
  }
  async function wsRenderReorder(){
    await wsEnsureData(); const pool=WS.data[WS.level].reorder;
    const q=pool[Math.floor(Math.random()*pool.length)]; WS.q=q; WS.picked=[];
    const shuffled=shuffle(q.chunks.map((c,i)=>({c,i})));
    if(shuffled.every((x,i)=>x.i===i)) shuffled.reverse();
    wsBody().innerHTML=`<p style="color:var(--text-muted)">撳詞塊排返正確語序（${WS.level}，共 ${pool.length} 題隨機）。翻譯：${esc(q.zh)}</p>
      <div id="wsPicked" class="ws-row" style="min-height:52px;border:1px dashed var(--border);border-radius:10px;padding:8px"></div>
      <div class="ws-row">${shuffled.map(x=>`<button type="button" class="ws-chunk" data-wschunk="${x.i}">${esc(x.c)}</button>`).join("")}</div>
      <div class="ws-row"><button type="button" class="ws-btn" id="wsUndo">↩ 退一格</button>
      <button type="button" class="ws-btn primary" id="wsCheck">檢查</button>
      <button type="button" class="ws-btn" id="wsNext">下一題</button></div><div class="ws-fb" id="wsFb"></div>`;
    wsBody().querySelectorAll("[data-wschunk]").forEach(b=>b.onclick=()=>{ WS.picked.push(+b.dataset.wschunk); b.disabled=true; wsDrawPicked(); });
    document.getElementById("wsUndo").onclick=()=>{ const i=WS.picked.pop();
      wsBody().querySelectorAll("[data-wschunk]").forEach(b=>{ if(+b.dataset.wschunk===i) b.disabled=false; }); wsDrawPicked(); };
    document.getElementById("wsNext").onclick=wsRenderReorder;
    document.getElementById("wsCheck").onclick=()=>{
      const ok=WS.picked.length===q.chunks.length && WS.picked.every((v,i)=>v===i);
      const sentence=q.chunks.join("");
      document.getElementById("wsFb").innerHTML=(ok?"✓ 答啱！":"✗ 正確語序："+esc(sentence))+
        `<br>${esc(q.note)} <button type="button" class="ws-btn" id="wsSpeak">🔊 讀一次</button>`;
      const sp=document.getElementById("wsSpeak"); if(sp) sp.onclick=()=>speakJP(sentence);
      if(!ok) wsWrong("ws-reorder:"+WS.level+":"+sentence,"句子重組",q.zh+"（詞塊："+shuffle(q.chunks.slice()).join("／")+"）",sentence,q.note);
    };
  }
  function wsDrawPicked(){ document.getElementById("wsPicked").innerHTML=
    WS.picked.map(i=>`<span class="ws-chunk">${esc(WS.q.chunks[i])}</span>`).join("")||'<span style="color:var(--text-muted)">（未揀）</span>'; }
  async function wsRenderFill(){
    await wsEnsureData(); const pool=WS.data[WS.level].fill;
    const q=pool[Math.floor(Math.random()*pool.length)]; WS.q=q;
    const opts=shuffle(q.options.slice());
    wsBody().innerHTML=`<p style="color:var(--text-muted)">揀啱嘅字填入空格（${WS.level}，共 ${pool.length} 題隨機）。</p>
      <div class="ws-big" style="font-size:24px">${esc(q.sentence)}</div>
      ${opts.map(o=>`<button type="button" class="ws-opt" data-wsopt="${esc(o)}">${esc(o)}</button>`).join("")}
      <div class="ws-row"><button type="button" class="ws-btn" id="wsNext">下一題</button></div><div class="ws-fb" id="wsFb"></div>`;
    document.getElementById("wsNext").onclick=wsRenderFill;
    wsBody().querySelectorAll("[data-wsopt]").forEach(b=>b.onclick=()=>{
      const ok=b.dataset.wsopt===q.answer;
      document.getElementById("wsFb").innerHTML=(ok?"✓ 答啱！":"✗ 正確答案："+esc(q.answer))+
        `<br>${esc(q.sentence.replace("___",q.answer))}（${esc(q.zh)}）<br>${esc(q.note)}`;
      if(!ok) wsWrong("ws-fill:"+WS.level+":"+q.sentence,"填充",q.sentence,q.answer,q.note);
    });
  }
  function wsRenderShortStart(){
    wsBody().innerHTML=`<p style="color:var(--text-muted)">JLPT ${WS.level} 短測：10 題、10 分鐘，由現有練習題庫抽題。交卷後錯題入錯題簿。</p>
      <div class="ws-row"><button type="button" class="ws-btn primary" id="wsShortStart">開始短測</button></div>`;
    document.getElementById("wsShortStart").onclick=wsStartShort;
  }
  async function wsStartShort(){
    await ensureExercises(WS.level);
    const pool=(exByLevel[WS.level]||[]).filter(e=>e.q&&Array.isArray(e.c)&&e.c.includes(e.a));
    const qs=shuffle(pool.slice()).slice(0,10);
    WS.short={qs,idx:0,answers:[],deadline:Date.now()+10*60*1000,timer:null};
    wsShortQuestion();
    WS.short.timer=setInterval(()=>{ const el=document.getElementById("wsTimer"); if(!el){clearInterval(WS.short.timer);return;}
      const left=Math.max(0,WS.short.deadline-Date.now());
      el.textContent="⏱ "+Math.floor(left/60000)+":"+String(Math.floor(left%60000/1000)).padStart(2,"0");
      if(left<=0) wsFinishShort(); },500);
  }
  function wsShortQuestion(){
    const s=WS.short,q=s.qs[s.idx]; const opts=shuffle(q.c.slice());
    wsBody().innerHTML=`<p style="color:var(--text-muted)">第 ${s.idx+1} / ${s.qs.length} 題　<span id="wsTimer">⏱ 10:00</span></p>
      <div class="ws-big" style="font-size:22px">${esc(stripRuby(q.q))}</div>
      ${opts.map(o=>`<button type="button" class="ws-opt" data-wsshort="${esc(o)}">${esc(stripRuby(o))}</button>`).join("")}`;
    wsBody().querySelectorAll("[data-wsshort]").forEach(b=>b.onclick=()=>{
      s.answers.push(b.dataset.wsshort); s.idx++;
      if(s.idx>=s.qs.length) wsFinishShort(); else wsShortQuestion(); });
  }
  function wsFinishShort(){
    const s=WS.short; if(!s) return; clearInterval(s.timer);
    let score=0; const rows=s.qs.map((q,i)=>{ const ok=s.answers[i]===q.a; if(ok)score++;
      else wsWrong("ws-short:"+q.id,"JLPT短測 "+WS.level,stripRuby(q.q),stripRuby(q.a),q.x||"");
      return `<p>${ok?"✓":"✗"} ${esc(stripRuby(q.q))}<br>正確答案：${esc(stripRuby(q.a))}${q.x?"<br>"+esc(q.x):""}</p>`; }).join("");
    wsBody().innerHTML=`<div class="ws-big">${score} / ${s.qs.length}</div>${rows}
      <div class="ws-row"><button type="button" class="ws-btn primary" id="wsShortAgain">再嚟一次</button></div>`;
    document.getElementById("wsShortAgain").onclick=wsStartShort; WS.short=null;
  }
  function wsClockSvg(h,m){
    const ha=(h%12)*30+m*0.5, ma=m*6;
    let ticks=""; for(let i=0;i<12;i++){ const a=i*30*Math.PI/180;
      ticks+=`<line x1="${100+78*Math.sin(a)}" y1="${100-78*Math.cos(a)}" x2="${100+88*Math.sin(a)}" y2="${100-88*Math.cos(a)}" stroke="var(--text)" stroke-width="3"/>`; }
    return `<svg viewBox="0 0 200 200" style="width:min(260px,80vw);display:block;margin:0 auto" role="img" aria-label="時鐘">
      <circle cx="100" cy="100" r="94" fill="var(--surface)" stroke="var(--border)" stroke-width="3"/>${ticks}
      <line x1="100" y1="100" x2="${100+52*Math.sin(ha*Math.PI/180)}" y2="${100-52*Math.cos(ha*Math.PI/180)}" stroke="var(--text)" stroke-width="7" stroke-linecap="round"/>
      <line x1="100" y1="100" x2="${100+78*Math.sin(ma*Math.PI/180)}" y2="${100-78*Math.cos(ma*Math.PI/180)}" stroke="var(--primary)" stroke-width="4" stroke-linecap="round"/>
      <circle cx="100" cy="100" r="6" fill="var(--text)"/></svg>`;
  }
  function wsRenderClock(){
    const h=WS.clockH,m=WS.clockM;
    const kana=WS_HOUR_KANA[h]+(m===30?"はん":wsMinKana(m));
    wsBody().innerHTML=`<p style="color:var(--text-muted);text-align:center">撳 +/- 調時間（逐分鐘），或者撳鐘面設定分針位置；調好撳發音，Asa 讀畀你聽。5 分鐘格同半點係完整錄音，其餘分鐘由時+分構件連播。</p>
      <div id="wsClockFace">${wsClockSvg(h,m)}</div>
      <div class="ws-big">${h}:${String(m).padStart(2,"0")}</div>
      <p style="text-align:center;font-size:19px">${h}時${m===0?"":m===30?"半":m+"分"}　${esc(kana)}</p>
      <div class="ws-row">
        <button type="button" class="ws-btn" data-wsclock="h-1">時 −</button>
        <button type="button" class="ws-btn" data-wsclock="h+1">時 +</button>
        <button type="button" class="ws-btn" data-wsclock="m-5">分 −5</button>
        <button type="button" class="ws-btn" data-wsclock="m-1">分 −1</button>
        <button type="button" class="ws-btn" data-wsclock="m+1">分 +1</button>
        <button type="button" class="ws-btn" data-wsclock="m+5">分 +5</button>
      </div>
      <div class="ws-row"><button type="button" class="ws-btn primary" id="wsClockSpeak">🔊 Asa 發音</button>
      <button type="button" class="ws-btn" id="wsClockNow">而家時間</button></div>`;
    wsBody().querySelectorAll("[data-wsclock]").forEach(b=>b.onclick=()=>{
      const [k,d]=[b.dataset.wsclock[0],parseInt(b.dataset.wsclock.slice(1),10)];
      if(k==="h") WS.clockH=((WS.clockH-1+d)%12+12)%12+1;
      else WS.clockM=((WS.clockM+d)%60+60)%60;
      wsRenderClock(); });
    document.getElementById("wsClockFace").onclick=(e)=>{
      const r=e.currentTarget.getBoundingClientRect();
      const x=e.clientX-r.left-r.width/2, y=e.clientY-r.top-r.height/2;
      let ang=Math.atan2(x,-y)*180/Math.PI; if(ang<0)ang+=360;
      WS.clockM=Math.round(ang/6)%60; wsRenderClock(); };
    document.getElementById("wsClockNow").onclick=()=>{ const d=new Date();
      WS.clockH=d.getHours()%12||12; WS.clockM=d.getMinutes(); wsRenderClock(); };
    document.getElementById("wsClockSpeak").onclick=async()=>{
      if(m===30) return wsPlayKeys("workshop-clock.json",["clock-"+h+"-han"],kana);
      if(m%5===0) return wsPlayKeys("workshop-clock.json",["clock-"+h+"-"+m],kana);
      const pack=await wsPack("workshop-parts.json");
      const keys=["part-hour-"+h]; if(m) keys.push("part-min-"+m);
      wsPlayKeys("workshop-parts.json",keys,kana); };
  }
  function wsRenderNumber(){
    const str=WS.numStr, n=str===""?null:parseInt(str,10);
    const kana=n===null?"":wsNumKana(n);
    wsBody().innerHTML=`<p style="color:var(--text-muted);text-align:center">打數字（0–999,999,999，即 9億9999萬9999 以內），撳發音 Asa 讀出嚟。常用數字係完整錄音，其餘由構件連播。</p>
      <div class="ws-big">${str===""?"0":Number(str).toLocaleString("en-US")}</div>
      <p style="text-align:center;font-size:19px;min-height:28px">${esc(kana)}</p>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-width:340px;margin:0 auto">
      ${[1,2,3,4,5,6,7,8,9].map(d=>`<button type="button" class="ws-key" data-wskey="${d}">${d}</button>`).join("")}
      <button type="button" class="ws-key" data-wskey="C">C</button>
      <button type="button" class="ws-key" data-wskey="0">0</button>
      <button type="button" class="ws-key" data-wskey="B">⌫</button></div>
      <div class="ws-row"><button type="button" class="ws-btn primary" id="wsNumSpeak">🔊 Asa 發音</button></div>
      <div class="ws-fb" id="wsFb" style="text-align:center"></div>`;
    wsBody().querySelectorAll("[data-wskey]").forEach(b=>b.onclick=()=>{
      const k=b.dataset.wskey;
      if(k==="C") WS.numStr=""; else if(k==="B") WS.numStr=WS.numStr.slice(0,-1);
      else if(WS.numStr.length<9) WS.numStr=(WS.numStr==="0"?"":WS.numStr)+k;
      else { document.getElementById("wsFb").textContent="最多 9 位數（999,999,999）。"; return; }
      wsRenderNumber(); });
    document.getElementById("wsNumSpeak").onclick=async()=>{
      const val=WS.numStr===""?0:parseInt(WS.numStr,10);
      const packName=val<=1000?"workshop-num1.json":"workshop-num2.json";
      const pack=await wsPack(packName);
      if(pack["num-"+val]) return wsPlayKeys(packName,["num-"+val],wsNumKana(val));
      wsPlayKeys("workshop-parts.json",wsNumParts(val),wsNumKana(val)); };
  }
  document.getElementById("wsModeSwitch")?.addEventListener("click",(e)=>{
    const b=e.target.closest("[data-wsmode]"); if(!b) return;
    WS.mode=b.dataset.wsmode;
    document.querySelectorAll("#wsModeSwitch .seg-btn").forEach(x=>x.classList.toggle("active",x===b));
    renderWorkshop(); });
  document.getElementById("wsLevelRow")?.addEventListener("click",(e)=>{
    const b=e.target.closest("[data-wslevel]"); if(!b) return;
    WS.level=b.dataset.wslevel;
    document.querySelectorAll("#wsLevelRow .cat-pill").forEach(x=>x.classList.toggle("active",x===b));
    renderWorkshop(); });

  // ---- Initial Boot ----
  renderKanaGrid();
  renderProgress();
  ensureManifest().then(() => renderProgress());
  const deepLink = parseBookHash();
  if (deepLink.topic) openBookInApp(deepLink.topic, deepLink.lesson);
})();
