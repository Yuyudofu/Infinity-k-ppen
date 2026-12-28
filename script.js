(() => {
  "use strict";

  const CLASS_ORDER = ["Af", "Am", "Aw", "BW", "BS", "Cw", "Cs", "Cfa", "Cfb", "Dw", "Df", "ET", "EF"];
  const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
  const TEMP_FIELDS = MONTHS.map((month) => `平均気温${month}月`);
  const PRECIP_FIELDS = MONTHS.map((month) => `平均降水量${month}月`);
  const SETTINGS_KEY = "mugen-koppen-settings-v1";
  const STATS_KEY = "mugen-koppen-stats-v1";
  const FAVORITES_KEY = "mugen-koppen-favorites-v1";
  const VALID_CLASSES = new Set(CLASS_ORDER);

  const DEFAULT_SETTINGS = {
    practiceAnswerMode: "choice",
    testAnswerMode: "written",
    practiceIdentity: "both",
    tableScale: "normal",
    reduceMotion: false
  };

  const state = {
    rows: [],
    groups: new Map(),
    settings: loadSettings(),
    favorites: new Set(loadJSON(FAVORITES_KEY, [])),
    practice: null,
    guidance: { family: "all", className: "", row: null, answered: false },
    test: { questions: [], submitted: false },
    dataReady: false
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  function loadJSON(key, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return value ?? fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* private mode */ }
  }

  function loadSettings() {
    return { ...DEFAULT_SETTINGS, ...loadJSON(SETTINGS_KEY, {}) };
  }

  function saveSettings() {
    saveJSON(SETTINGS_KEY, state.settings);
    document.body.classList.toggle("table-small", state.settings.tableScale === "small");
    document.body.classList.toggle("table-large", state.settings.tableScale === "large");
    document.body.classList.toggle("reduce-motion", Boolean(state.settings.reduceMotion));
  }

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>'"]/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
    }[char]));
  }

  function numberValue(value) {
    const number = Number.parseFloat(String(value ?? "").trim());
    if (!Number.isFinite(number) || number === -99.9) return null;
    return number;
  }

  function average(values) { return values.reduce((sum, value) => sum + value, 0) / values.length; }
  function sum(values) { return values.reduce((total, value) => total + value, 0); }
  function max(values) { return Math.max(...values); }
  function min(values) { return Math.min(...values); }

  function seasonalRainPattern(temperatures, precipitations) {
    const north = temperatures[0] < temperatures[6];
    const summer = north ? [4, 5, 6, 7, 8, 9] : [10, 11, 0, 1, 2, 3];
    const winter = north ? [10, 11, 0, 1, 2, 3] : [4, 5, 6, 7, 8, 9];
    const summerMax = max(summer.map((index) => precipitations[index]));
    const winterMax = max(winter.map((index) => precipitations[index]));
    const pMax = max(precipitations);
    const pMin = min(precipitations);
    let pattern = "f";
    if (summerMax > winterMax && 10 * pMin <= pMax) pattern = "w";
    else if (winterMax > summerMax && 3 * pMin <= pMax && pMin < 30) pattern = "s";
    return { north, summer, winter, summerMax, winterMax, pMax, pMin, pattern };
  }

  function parseCSV(text) {
    const records = [];
    let record = [];
    let field = "";
    let quoted = false;
    for (let i = 0; i < text.length; i += 1) {
      const char = text[i];
      if (quoted) {
        if (char === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
        else if (char === '"') quoted = false;
        else field += char;
      } else if (char === '"') quoted = true;
      else if (char === ",") { record.push(field); field = ""; }
      else if (char === "\n") { record.push(field.replace(/\r$/, "")); records.push(record); record = []; field = ""; }
      else field += char;
    }
    if (field.length || record.length) { record.push(field.replace(/\r$/, "")); records.push(record); }
    if (!records.length) return [];
    const headers = records.shift().map((header) => header.replace(/^\uFEFF/, "").trim());
    return records.filter((row) => row.some((cell) => cell !== "")).map((row) => {
      const object = {};
      headers.forEach((header, index) => { object[header] = row[index] ?? ""; });
      return object;
    });
  }

  // Fallback for a raw Data.csv without a climate column. This follows the current Rule.md.
  function deriveClimate(temperatures, precipitations) {
    const tMax = max(temperatures);
    const tMin = min(temperatures);
    const tAve = average(temperatures);
    const pSum = sum(precipitations);
    const { pMax, pMin, summerMax, winterMax, pattern } = seasonalRainPattern(temperatures, precipitations);
    const threshold = pattern === "f" ? 20 * (tAve + 7) : pattern === "w" ? 20 * (tAve + 14) : 20 * tAve;

    if (pSum < threshold) return pSum < threshold / 2 ? "BW" : "BS";
    if (tMax < 10) return tMax >= 0 ? "ET" : "EF";
    if (tMin >= 18) {
      if (pMin >= 60) return "Af";
      const amThreshold = 100 - 0.04 * pSum;
      if (amThreshold < pMin && pMin < 60) return "Am";
      if (pMin < 60 && pMin <= amThreshold) return "Aw";
    }
    if (tMax >= 10 && tMin >= -3 && tMin < 18) {
      if (pattern === "w") return "Cw";
      if (pattern === "s") return "Cs";
      return tMax >= 22 ? "Cfa" : "Cfb";
    }
    if (tMax >= 10 && tMin < -3) return pattern === "w" ? "Dw" : "Df";
    return null;
  }

  function normalizeRow(raw, index) {
    const temperatures = TEMP_FIELDS.map((field) => numberValue(raw[field]));
    const precipitations = PRECIP_FIELDS.map((field) => numberValue(raw[field]));
    if (temperatures.some((value) => value === null) || precipitations.some((value) => value === null)) return null;
    const climate = VALID_CLASSES.has(String(raw.気候区分 ?? "").trim())
      ? String(raw.気候区分).trim()
      : deriveClimate(temperatures, precipitations);
    if (!VALID_CLASSES.has(climate)) return null;
    const city = String(raw.地名 ?? "").trim();
    const country = String(raw.国名 ?? "").trim();
    if (!city || !country) return null;
    return {
      id: `${index}|${city}|${country}|${temperatures.join("/")}|${precipitations.join("/")}`,
      city,
      country,
      temperatures,
      precipitations,
      annualTemp: numberValue(raw.年平均気温) ?? average(temperatures),
      annualPrecip: numberValue(raw.年合計降水量) ?? sum(precipitations),
      climate
    };
  }

  function shuffle(values) {
    const copy = [...values];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function randomItem(values) { return values[Math.floor(Math.random() * values.length)]; }

  function setNotice(message, visible = true) {
    const notice = $("#dataNotice");
    notice.textContent = message;
    notice.hidden = !visible;
  }

  function initializeDataset(rawRows) {
    const normalized = rawRows.map(normalizeRow).filter(Boolean);
    state.rows = normalized;
    state.groups = new Map(CLASS_ORDER.map((climate) => [climate, normalized.filter((row) => row.climate === climate)]));
    state.guidance.row = null;
    state.guidance.className = "";
    state.guidance.answered = false;
    state.favorites = new Set([...state.favorites].filter((id) => normalized.some((row) => row.id === id)));
    saveJSON(FAVORITES_KEY, [...state.favorites]);
    state.dataReady = normalized.length > 0;
    $("#datasetSummary").textContent = `${normalized.length.toLocaleString()}都市を読み込みました。全13区分を出題できます。`;
    $("#favoriteCount").textContent = state.favorites.size;
    setNotice(state.dataReady ? "おみおみおみみ～～～～～～！！！　　ぬ。" : "有効な問題データが見つかりません。", state.dataReady);
    $("#practiceEmpty").hidden = state.dataReady;
    $("#practiceCard").hidden = !state.dataReady;
    if (state.dataReady) {
      startPractice();
      startTest();
      if (!$("#guidanceView").hidden) startGuidance(state.guidance.family);
    }
    renderFavorites();
    renderAnalysis();
  }

  async function loadDataset() {
    // Data.jsが読み込まれていれば、file://直開きでも同じデータを使えます。
    if (typeof window.MUGEN_KOPPEN_CSV === "string" && window.MUGEN_KOPPEN_CSV.length > 0) {
      initializeDataset(parseCSV(window.MUGEN_KOPPEN_CSV));
      return;
    }
    try {
      // Data.jsがない場合は、index.htmlと同じディレクトリのData.csvを読み込みます。
      const response = await fetch("./Data.csv", { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      initializeDataset(parseCSV(await response.text()));
    } catch (error) {
      setNotice("Data.csvを自動読み込みできませんでした。設定画面からファイルを選んでください。", true);
      $("#datasetSummary").textContent = "未読み込み。Data.csvを選択してください。";
      $("#practiceEmpty").hidden = false;
      $("#practiceCard").hidden = true;
    }
  }

  function formatNumber(value) { return Number(value).toFixed(1); }

  function explanationHTML(row) {
    const temperatures = row.temperatures;
    const precipitations = row.precipitations;
    const tMax = max(temperatures);
    const tMin = min(temperatures);
    const tAve = average(temperatures);
    const pMax = max(precipitations);
    const pMin = min(precipitations);
    const pSum = sum(precipitations);
    const tMaxMonths = temperatures.map((value, index) => value === tMax ? index + 1 : null).filter(Boolean);
    const tMinMonths = temperatures.map((value, index) => value === tMin ? index + 1 : null).filter(Boolean);
    const pMaxMonths = precipitations.map((value, index) => value === pMax ? index : null).filter((index) => index !== null);
    const seasonal = seasonalRainPattern(temperatures, precipitations);
    const r = seasonal.pattern === "f" ? 20 * (tAve + 7) : seasonal.pattern === "w" ? 20 * (tAve + 14) : 20 * tAve;
    const isE = tMax < 10;
    const isDry = pSum < r;
    const isA = tMin >= 18;
    const isC = tMax >= 10 && tMin >= -3 && tMin < 18;
    const isD = tMax >= 10 && tMin < -3;
    const amThreshold = 100 - 0.04 * pSum;
    const maxRainInSummer = pMaxMonths.some((index) => seasonal.summer.includes(index));
    const maxRainInWinter = pMaxMonths.some((index) => seasonal.winter.includes(index));
    const months = (values) => values.map((month) => `${month}月`).join("・");
    const math = {
      t1: "T<sub>1</sub>", t7: "T<sub>7</sub>", tmax: "T<sub>max</sub>", tmin: "T<sub>min</sub>",
      tave: "T<sub>ave</sub>", pmax: "P<sub>max</sub>", pmin: "P<sub>min</sub>", psum: "P<sub>sum</sub>"
    };
    const lines = [];
    const add = (text) => lines.push(`<li>${text}</li>`);
    const addYes = (condition, result) => add(`${condition}・・・<strong>Yes</strong> ⇒ ${result}`);

    add(`${math.tmax} = <strong>${formatNumber(tMax)}℃</strong>（${months(tMaxMonths)}）、${math.tmin} = <strong>${formatNumber(tMin)}℃</strong>（${months(tMinMonths)}）`);
    add(`${math.pmax} = <strong>${formatNumber(pMax)}mm</strong>（${months(pMaxMonths.map((index) => index + 1))}）、${math.pmin} = <strong>${formatNumber(pMin)}mm</strong>（${months(precipitations.map((value, index) => value === pMin ? index + 1 : null).filter(Boolean))}）`);
    addYes(temperatures[0] < temperatures[6] ? "1月の気温が7月より低い" : "1月の気温が7月より高い", temperatures[0] < temperatures[6] ? "北半球（X＝夏、Y＝冬）" : "南半球（X＝冬、Y＝夏）");

    if (isE) {
      const isET = tMax >= 0;
      addYes("最暖月の気温が10℃未満", "E（寒帯）");
      addYes(isET ? "最暖月の気温が0℃以上10℃未満" : "最暖月の気温が0℃未満", isET ? "ET（ツンドラ）" : "EF（氷雪）");
    } else {
      const patternFormula = seasonal.pattern === "f" ? "20(T<sub>ave</sub> + 7)" : seasonal.pattern === "w" ? "20(T<sub>ave</sub> + 14)" : "20T<sub>ave</sub>";
      add(`乾燥限界値 r：<span class="math">r = ${patternFormula} = ${formatNumber(r)}mm</span>`);
      if (isDry) {
        addYes("年降水量が乾燥限界値 r 未満", "B（乾燥帯）");
        addYes(pSum < r / 2 ? "年降水量が乾燥限界値 r の二分の一未満" : "年降水量が乾燥限界値 r の二分の一以上", pSum < r / 2 ? "BW（砂漠）" : "BS（ステップ）");
      } else if (isA) {
        addYes("最寒月の気温が18℃以上", "A（熱帯）");
        add(`<figure class="tropical-explanation-figure"><img src="Assets/Photo/TropicalClimateRule.png" alt="Af・Am・Awの区分図"><figcaption>熱帯の区分図（出典：<a href="https://chiri-tabi.com/category1/entry62.html" target="_blank" rel="noopener noreferrer">旅の情報〜地理の世界から〜</a>より引用）</figcaption></figure>`);
        if (pMin >= 60) addYes("最少雨月の降水量が60mm以上", "Af（熱帯雨林）");
        else if (amThreshold < pMin) addYes(`最少雨月の降水量が基準値（${formatNumber(amThreshold)}mm）を超え、60mm未満`, "Am（熱帯モンスーン）");
        else addYes(`最少雨月の降水量が基準値（${formatNumber(amThreshold)}mm）以下`, "Aw（サバナ）");
      } else if (isC) {
        const isCw = maxRainInSummer && 10 * pMin <= pMax;
        const isCs = maxRainInWinter && 3 * pMin <= pMax && pMin < 30;
        if (isCw) addYes(`最多雨月が夏にあり、${math.pmax} ${formatNumber(pMax)}mm が10×${math.pmin} ${formatNumber(10 * pMin)}mm以上`, "Cw");
        else if (isCs) addYes(`最多雨月が冬にあり、${math.pmax} ${formatNumber(pMax)}mm が3×${math.pmin} ${formatNumber(3 * pMin)}mm以上、${math.pmin} が30mm未満`, "Cs");
        else add(`Cw・Csに該当しない ⇒ Cf。最暖月が22℃以上なら <strong>Cfa</strong>、22℃未満なら <strong>Cfb</strong>`);
      } else if (isD) {
        const isDw = maxRainInSummer && 10 * pMin <= pMax;
        if (isDw) addYes(`最多雨月が夏にあり、${math.pmax} ${formatNumber(pMax)}mm が10×${math.pmin} ${formatNumber(10 * pMin)}mm以上`, "Dw");
        else add(`Dwに該当しない ⇒ <strong>Df</strong>`);
      }
    }

    return `<div class="explanation-box"><div class="explanation-title">判定メモ</div><ol class="explanation-list">${lines.join("")}</ol><p class="explanation-answer">答え：<strong>${escapeHTML(row.climate)}</strong></p></div>`;
  }

  function tableHTML(row) {
    const months = MONTHS.map((month) => `<th scope="col">${month}</th>`).join("");
    const temps = row.temperatures.map((value) => `<td>${formatNumber(value)}</td>`).join("");
    const precip = row.precipitations.map((value) => `<td>${formatNumber(value)}</td>`).join("");
    return `<table class="climate-table">
      <thead><tr><th scope="col">　</th>${months}<th scope="col">全年</th></tr></thead>
      <tbody><tr><th scope="row">気温</th>${temps}<td>${formatNumber(row.annualTemp)}</td></tr>
      <tr><th scope="row">降水量</th>${precip}<td>${formatNumber(row.annualPrecip)}</td></tr></tbody>
    </table>`;
  }

  function showView(viewName) {
    $$(".view").forEach((view) => {
      const visible = view.id === `${viewName}View`;
      view.hidden = !visible;
      view.classList.toggle("is-visible", visible);
    });
    $$("[data-view-target]").forEach((button) => button.classList.toggle("is-active", button.dataset.viewTarget === viewName));
    if (viewName === "analysis") renderAnalysis();
    if (viewName === "favorites") renderFavorites();
    if (viewName === "practice" && state.dataReady && !state.practice) startPractice();
    if (viewName === "guidance" && state.dataReady && !state.guidance.row) startGuidance();
  }

  function identityHTML(row, identitySetting) {
    if (identitySetting === "none") return "場所は非表示中";
    if (identitySetting === "country") return escapeHTML(row.country);
    return `${escapeHTML(row.city)}<small>${escapeHTML(row.country)}</small>`;
  }

  function makeChoices(correct) {
    const family = String(correct).charAt(0);
    const sameFamily = shuffle(CLASS_ORDER.filter((climate) => climate !== correct && climate.charAt(0) === family));
    const otherFamilies = shuffle(CLASS_ORDER.filter((climate) => climate !== correct && climate.charAt(0) !== family));
    const distractors = sameFamily.slice(0, 3);
    if (distractors.length === 3) {
      otherFamilies.forEach((climate) => {
        if (Math.random() < 0.25) {
          const replaceIndex = distractors.findIndex((choice) => choice.charAt(0) === family);
          if (replaceIndex >= 0) distractors[replaceIndex] = climate;
        }
      });
    }
    while (distractors.length < 3) distractors.push(otherFamilies.shift());
    return shuffle([correct, ...distractors.filter(Boolean).slice(0, 3)]);
  }

  function renderPractice() {
    const row = state.practice?.row;
    if (!row) return;
    $("#practiceIdentity").innerHTML = identityHTML(row, state.settings.practiceIdentity);
    $("#practiceTable").innerHTML = tableHTML(row);
    $("#practiceFeedback").hidden = true;
    $("#practiceExplanation").hidden = true;
    $("#practiceExplanation").innerHTML = "";
    $("#practiceNextButton").hidden = true;
    $("#practiceAnswer").hidden = state.settings.practiceAnswerMode !== "written";
    $("#practiceAnswer").disabled = false;
    $("#practiceAnswer").value = "";
    $("#practiceChoices").hidden = state.settings.practiceAnswerMode !== "choice";
    $("#practiceChoices").innerHTML = state.settings.practiceAnswerMode === "choice"
      ? makeChoices(row.climate).map((choice) => `<button class="choice-button" type="button" data-practice-choice="${choice}">${choice}</button>`).join("") : "";
    $("#practiceClassBadge").textContent = "気候区分を当てよう";
    renderFavoriteButton();
  }

  function startPractice(row = null) {
    if (!state.dataReady) return;
    const availableClasses = CLASS_ORDER.filter((climate) => (state.groups.get(climate) ?? []).length > 0);
    const selected = row ?? randomItem(state.groups.get(randomItem(availableClasses)) ?? state.rows);
    if (!selected) return;
    state.practice = { row: selected, answered: false, selectedChoice: "" };
    renderPractice();
  }

  function beginnerExplanationHTML(row) {
    const temperatures = row.temperatures;
    const precipitations = row.precipitations;
    const tMax = max(temperatures);
    const tMin = min(temperatures);
    const pMax = max(precipitations);
    const pMin = min(precipitations);
    const pSum = sum(precipitations);
    const hottestMonths = temperatures.map((value, index) => value === tMax ? index + 1 : null).filter(Boolean);
    const coldestMonths = temperatures.map((value, index) => value === tMin ? index + 1 : null).filter(Boolean);
    const rainyMonths = precipitations.map((value, index) => value === pMax ? index + 1 : null).filter(Boolean);
    const dryMonths = precipitations.map((value, index) => value === pMin ? index + 1 : null).filter(Boolean);
    const months = (values) => values.map((month) => `${month}月`).join("・");
    const seasonal = seasonalRainPattern(temperatures, precipitations);
    const lines = [
      `一番暑い月は${months(hottestMonths)}で、${formatNumber(tMax)}℃です。`,
      `一番寒い月は${months(coldestMonths)}で、${formatNumber(tMin)}℃です。`,
      `一番雨が多い月は${months(rainyMonths)}で${formatNumber(pMax)}mm、一番少ない月は${months(dryMonths)}で${formatNumber(pMin)}mmです。`
    ];
    if (row.climate.startsWith("E")) lines.push(`一番暖かい月でも10℃未満なので、寒帯の${row.climate}です。`);
    else if (row.climate.startsWith("B")) lines.push(`一年の雨量は${formatNumber(pSum)}mmで、気温に対して雨がとても少ない乾燥帯の${row.climate}です。`);
    else if (row.climate.startsWith("A")) {
      lines.push(`一番寒い月でも${formatNumber(tMin)}℃あり、18℃以上なので熱帯の${row.climate}です。`);
      lines.push(row.climate === "Af" ? "一番雨が少ない月にも60mm以上の雨があり、一年中よく雨が降ります。" : row.climate === "Am" ? "乾季はありますが、雨の少ない月も比較的しっかり雨が降ります。" : "雨の多い季節と少ない季節の差がはっきりしています。");
    } else if (row.climate.startsWith("C")) {
      lines.push(`一番寒い月が${formatNumber(tMin)}℃で、冬が極端に寒くない温帯の${row.climate}です。`);
      lines.push(row.climate === "Cs" ? "雨が少ない季節は冬ではなく、夏に乾燥するタイプです。" : row.climate === "Cw" ? "夏に雨が集まり、冬に乾燥するタイプです。" : "夏と冬の雨の偏りが、特別強くないタイプです。");
    } else if (row.climate.startsWith("D")) {
      lines.push(`夏は${formatNumber(tMax)}℃まで上がりますが、一番寒い月は${formatNumber(tMin)}℃で、冬が寒い亜寒帯の${row.climate}です。`);
      lines.push(row.climate === "Dw" ? "夏に雨が多く、冬に乾燥するタイプです。" : "夏と冬の雨の偏りが、特別強くないタイプです。");
    }
    return `<div class="beginner-explanation-box"><strong>やさしい解説</strong><ul>${lines.map((line) => `<li>${line}</li>`).join("")}</ul></div>`;
  }

  function renderGuidance() {
    const row = state.guidance.row;
    $("#guidanceQuestion").hidden = !row;
    $("#guidanceEmpty").hidden = Boolean(row) || !state.dataReady;
    $$("[data-guide-family]").forEach((button) => button.classList.toggle("is-selected", !state.guidance.className && button.dataset.guideFamily === state.guidance.family));
    $$("[data-guide-class]").forEach((button) => button.classList.toggle("is-selected", button.dataset.guideClass === state.guidance.className));
    if (!row) return;
    $("#guidancePlace").innerHTML = `${escapeHTML(row.city)}<small>${escapeHTML(row.country)}</small>`;
    $("#guidanceTable").innerHTML = tableHTML(row);
    $("#guidancePrompt").textContent = state.guidance.className
      ? `${state.guidance.className}だけを練習中。気候区分は？`
      : state.guidance.family === "all" ? "この表の気候区分は？" : `${state.guidance.family}気候の中で、どの区分？`;
    $("#guidanceAnswers").innerHTML = makeChoices(row.climate).map((choice) => `<button class="choice-button" type="button" data-guidance-choice="${choice}">${choice}</button>`).join("");
    $("#guidanceFeedback").hidden = true;
    $("#guidanceExplanation").hidden = true;
    $("#guidanceExplanation").innerHTML = "";
    $("#guidanceNextButton").hidden = true;
  }

  function startGuidance(family = state.guidance.family) {
    state.guidance.family = family;
    state.guidance.className = "";
    if (!state.dataReady) { renderGuidance(); return; }
    const rows = family === "all" ? state.rows : state.rows.filter((row) => row.climate.startsWith(family));
    state.guidance.row = randomItem(rows) ?? null;
    state.guidance.answered = false;
    renderGuidance();
  }

  function startGuidanceClass(className) {
    state.guidance.family = className.charAt(0);
    state.guidance.className = className;
    if (!state.dataReady) { renderGuidance(); return; }
    state.guidance.row = randomItem(state.rows.filter((row) => row.climate === className)) ?? null;
    state.guidance.answered = false;
    renderGuidance();
  }

  function judgeGuidance(answer) {
    if (!state.guidance.row || state.guidance.answered) return;
    state.guidance.answered = true;
    const correct = answer === state.guidance.row.climate;
    recordAnswer(state.guidance.row.climate, correct);
    const feedback = $("#guidanceFeedback");
    feedback.textContent = correct ? `正解！ ${state.guidance.row.climate}です。` : `正解は${state.guidance.row.climate}です。`;
    feedback.className = `feedback ${correct ? "is-correct" : "is-wrong"}`;
    feedback.hidden = false;
    $$("[data-guidance-choice]").forEach((button) => {
      button.disabled = true;
      if (button.dataset.guidanceChoice === state.guidance.row.climate) button.classList.add("is-correct");
      else if (button.dataset.guidanceChoice === answer) button.classList.add("is-wrong");
    });
    $("#guidanceExplanation").innerHTML = beginnerExplanationHTML(state.guidance.row);
    $("#guidanceExplanation").hidden = false;
    $("#guidanceNextButton").hidden = false;
  }

  function renderFavoriteButton() {
    const button = $("#favoriteCurrentButton");
    const isFavorite = Boolean(state.practice?.row && state.favorites.has(state.practice.row.id));
    button.textContent = isFavorite ? "★ リストから外す" : "☆ お気に入り";
    button.classList.toggle("is-favorite", isFavorite);
  }

  function toggleFavorite(row) {
    if (!row) return;
    if (state.favorites.has(row.id)) state.favorites.delete(row.id);
    else state.favorites.add(row.id);
    saveJSON(FAVORITES_KEY, [...state.favorites]);
    $("#favoriteCount").textContent = state.favorites.size;
    renderFavoriteButton();
    renderFavorites();
  }

  function getPracticeAnswer() {
    if (state.settings.practiceAnswerMode === "written") return $("#practiceAnswer").value.trim();
    return state.practice?.selectedChoice ?? "";
  }

  function judgePractice(answer = getPracticeAnswer()) {
    if (!state.practice || state.practice.answered) return;
    if (!answer) {
      const feedback = $("#practiceFeedback");
      feedback.textContent = "答えを入力するか、ひとつ選んでね～";
      feedback.className = "feedback is-wrong";
      feedback.hidden = false;
      return;
    }
    const correct = answer === state.practice.row.climate;
    state.practice.answered = true;
    recordAnswer(state.practice.row.climate, correct);
    const feedback = $("#practiceFeedback");
    feedback.textContent = correct
      ? `正解！ ${state.practice.row.climate} だよ。 画面の余白をタップすると次へ進みます。`
      : `残念！！正解は ${state.practice.row.climate} です。 画面の余白をタップすると次へ進みます。`;
    feedback.className = `feedback ${correct ? "is-correct" : "is-wrong"}`;
    feedback.hidden = false;
    $("#practiceExplanation").innerHTML = explanationHTML(state.practice.row);
    $("#practiceExplanation").hidden = false;
    $("#practiceNextButton").hidden = false;
    if (state.settings.practiceAnswerMode === "choice") {
      $$(".choice-button", $("#practiceChoices")).forEach((button) => {
        button.disabled = true;
        if (button.dataset.practiceChoice === state.practice.row.climate) button.classList.add("is-correct");
        else if (button.dataset.practiceChoice === answer) button.classList.add("is-wrong");
      });
    } else $("#practiceAnswer").disabled = true;
  }

  function handlePracticeSubmit(event) {
    event.preventDefault();
    judgePractice();
  }

  function startTest() {
    if (!state.dataReady) return;
    const missingClasses = CLASS_ORDER.filter((climate) => !(state.groups.get(climate) ?? []).length);
    if (missingClasses.length) {
      setNotice(`テストに必要な区分が不足しています：${missingClasses.join(", ")}`, true);
      return;
    }
    state.test = { questions: shuffle(CLASS_ORDER).map((climate) => ({ climate, row: randomItem(state.groups.get(climate) ?? []) })), submitted: false };
    renderTest();
  }

  function testAnswerHTML(question, index) {
    if (state.settings.testAnswerMode === "written") {
      return `<input class="answer-input" id="test-answer-${index}" type="text" autocomplete="off" spellcheck="false" placeholder="例：Cfb">`;
    }
    return `<div class="choice-grid">${makeChoices(question.climate).map((choice) => `<label class="choice-button"><input type="radio" name="test-answer-${index}" value="${choice}"> ${choice}</label>`).join("")}</div>`;
  }

  function renderTest() {
    const target = $("#testQuestions");
    if (!state.test.questions.length) { target.innerHTML = ""; return; }
    target.innerHTML = state.test.questions.map((question, index) => `<article class="test-question" data-test-index="${index}">
      <div class="test-question-head"><span class="test-number">第${index + 1}問 / 13</span><span class="class-badge">${escapeHTML(question.row.country)}・都市名非表示</span></div>
      <div class="table-wrap">${tableHTML(question.row)}</div>
      <div class="test-answer"><label class="answer-label-row" for="test-answer-${index}"><span>気候区分は？</span><span class="answer-note">大文字・小文字を区別</span></label>${testAnswerHTML(question, index)}<div class="test-feedback" hidden></div><div class="explanation test-explanation" hidden></div></div>
    </article>`).join("");
    $("#testResult").hidden = true;
    $("#submitTestButton").disabled = false;
  }

  function readTestAnswer(index) {
    if (state.settings.testAnswerMode === "written") return $(`#test-answer-${index}`).value.trim();
    return $(`input[name="test-answer-${index}"]:checked`)?.value ?? "";
  }

  function submitTest() {
    if (state.test.submitted || !state.test.questions.length) return;
    state.test.submitted = true;
    let score = 0;
    state.test.questions.forEach((question, index) => {
      const answer = readTestAnswer(index);
      const correct = answer === question.climate;
      if (correct) score += 1;
      recordAnswer(question.climate, correct);
      const article = $(`[data-test-index="${index}"]`);
      article.classList.add(correct ? "is-correct" : "is-wrong");
      const feedback = $(".test-feedback", article);
      feedback.textContent = correct ? "正解！" : `正解は ${question.climate}`;
      feedback.hidden = false;
      const explanation = $(".test-explanation", article);
      explanation.innerHTML = explanationHTML(question.row);
      explanation.hidden = false;
    });
    $$("#testQuestions input, #testQuestions button").forEach((element) => { element.disabled = true; });
    $("#submitTestButton").disabled = true;
    const result = $("#testResult");
    result.textContent = `テスト終了！ 13問中 ${score}問正解でした。`;
    result.hidden = false;
  }

  function statsDefault() { return { total: 0, correct: 0, days: {}, classes: {} }; }

  function readStats() {
    const stats = { ...statsDefault(), ...loadJSON(STATS_KEY, {}) };
    stats.days ??= {};
    stats.classes ??= {};
    return stats;
  }

  function todayKey(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function recordAnswer(climate, correct) {
    const stats = readStats();
    stats.total += 1;
    if (correct) stats.correct += 1;
    stats.classes[climate] ??= { attempts: 0, correct: 0 };
    stats.classes[climate].attempts += 1;
    if (correct) stats.classes[climate].correct += 1;
    const key = todayKey();
    stats.days[key] ??= { attempts: 0, correct: 0 };
    stats.days[key].attempts += 1;
    if (correct) stats.days[key].correct += 1;
    saveJSON(STATS_KEY, stats);
  }

  function percent(correct, total) { return total ? `${Math.round((correct / total) * 100)}%` : "0%"; }

  function renderAnalysis() {
    const stats = readStats();
    const today = stats.days[todayKey()] ?? { attempts: 0, correct: 0 };
    $("#todaySolved").textContent = today.attempts;
    $("#todayAccuracy").textContent = percent(today.correct, today.attempts);
    $("#totalSolved").textContent = stats.total;
    $("#totalAccuracy").textContent = percent(stats.correct, stats.total);
    renderHeatmap(stats);
    renderClassBars(stats);
    const comment = stats.total === 0 ? "まずは1問いってみよ～♪" : today.correct >= 5 ? `${today.correct}問正解！センスある～。ひゅーひゅー。` : stats.total >= 20 ? "ちゃんとがんばっててえらーい♪" : "いい調子だべ～、一問でも多くやっとこぉ～！！";
    $("#alpacaComment").textContent = comment;
  }

  function renderHeatmap(stats) {
    const target = $("#heatmap");
    const end = new Date();
    end.setHours(0, 0, 0, 0);
    const start = new Date(end);
    start.setDate(start.getDate() - 55 - start.getDay());
    let html = "";
    for (let weekday = 0; weekday < 7; weekday += 1) {
      html += `<span class="heat-day-label">${["日", "月", "火", "水", "木", "金", "土"][weekday]}</span>`;
      for (let week = 0; week < 8; week += 1) {
        const date = new Date(start);
        date.setDate(start.getDate() + week * 7 + weekday);
        const key = todayKey(date);
        const day = stats.days[key] ?? { attempts: 0, correct: 0 };
        const level = day.attempts === 0 ? 0 : day.attempts < 3 ? 1 : day.attempts < 7 ? 2 : 3;
        html += `<span class="heat-cell level-${level}" title="${key}：${day.attempts}問 / ${day.correct}問正解"></span>`;
      }
    }
    target.innerHTML = html;
  }

  function renderClassBars(stats) {
    const values = CLASS_ORDER.map((climate) => stats.classes[climate]?.attempts ?? 0);
    const maxValue = Math.max(1, ...values);
    $("#classBars").innerHTML = CLASS_ORDER.map((climate) => {
      const item = stats.classes[climate] ?? { attempts: 0, correct: 0 };
      return `<div class="bar-row"><span class="bar-label">${climate}</span><span class="bar-track"><span class="bar-fill" style="width:${(item.attempts / maxValue) * 100}%"></span></span><span class="bar-count">${item.correct}/${item.attempts}</span></div>`;
    }).join("");
  }

  function renderFavorites() {
    const target = $("#favoritesList");
    const rows = state.rows.filter((row) => state.favorites.has(row.id));
    $("#favoriteCount").textContent = rows.length;
    if (!rows.length) {
      target.innerHTML = `<div class="no-favorites"><strong>まだお気に入りはありません。</strong><p>問題画面の☆ボタンで、あとで解きたい問題を保存できます。</p></div>`;
      return;
    }
    target.innerHTML = rows.map((row, index) => `<article class="favorite-card">
      <div class="favorite-head"><div class="favorite-place">${escapeHTML(row.city)}<small>${escapeHTML(row.country)}</small></div><span class="class-badge">${row.climate}</span></div>
      <div class="table-wrap">${tableHTML(row)}</div>
      <div class="favorite-actions"><button class="btn btn-primary" data-favorite-action="practice" data-favorite-index="${index}">この問題を解く</button><button class="btn btn-soft" data-favorite-action="remove" data-favorite-index="${index}">外す</button></div>
    </article>`).join("");
  }

  function syncSettingsControls() {
    $$('[data-setting]').forEach((control) => {
      const value = state.settings[control.dataset.setting];
      if (control.type === "checkbox") control.checked = Boolean(value);
      else control.value = value;
    });
    saveSettings();
  }

  function initEvents() {
    $$('[data-view-target]').forEach((button) => button.addEventListener("click", (event) => {
      event.preventDefault();
      showView(button.dataset.viewTarget);
    }));
    $("#newPracticeButton").addEventListener("click", () => startPractice());
    $("#favoriteCurrentButton").addEventListener("click", () => toggleFavorite(state.practice?.row));
    $("#practiceAnswerForm").addEventListener("submit", handlePracticeSubmit);
    $("#practiceAnswer").addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      judgePractice();
    });
    $("#practiceNextButton").addEventListener("click", () => startPractice());
    $("#practiceChoices").addEventListener("click", (event) => {
      const button = event.target.closest("[data-practice-choice]");
      if (!button || state.practice?.answered) return;
      state.practice.selectedChoice = button.dataset.practiceChoice;
      $$(".choice-button", $("#practiceChoices")).forEach((item) => item.classList.toggle("is-selected", item === button));
      judgePractice(button.dataset.practiceChoice);
    });
    $("#guidanceFamilyChoices").addEventListener("click", (event) => {
      const button = event.target.closest("[data-guide-family]");
      if (!button) return;
      startGuidance(button.dataset.guideFamily);
    });
    $("#guidanceClassChoices").addEventListener("click", (event) => {
      const button = event.target.closest("[data-guide-class]");
      if (!button) return;
      startGuidanceClass(button.dataset.guideClass);
    });
    $("#guidanceAnswers").addEventListener("click", (event) => {
      const button = event.target.closest("[data-guidance-choice]");
      if (!button) return;
      judgeGuidance(button.dataset.guidanceChoice);
    });
    $("#guidanceNextButton").addEventListener("click", () => state.guidance.className ? startGuidanceClass(state.guidance.className) : startGuidance());
    document.addEventListener("click", (event) => {
      if (!state.dataReady || !state.practice?.answered || $("#practiceView").hidden) return;
      if (event.target.closest("button, a, input, select, textarea, label")) return;
      if (!$("#practiceTable").contains(event.target)) return;
      startPractice();
    });
    $("#newTestButton").addEventListener("click", startTest);
    $("#submitTestButton").addEventListener("click", submitTest);
    $("#csvFileInput").addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try { initializeDataset(parseCSV(await file.text())); }
      catch (_) { setNotice("CSVを読み込めませんでした。形式を確認してください。", true); }
    });
    $$('[data-setting]').forEach((control) => control.addEventListener(control.type === "checkbox" ? "change" : "change", () => {
      state.settings[control.dataset.setting] = control.type === "checkbox" ? control.checked : control.value;
      saveSettings();
      if (state.practice && !state.practice.answered) renderPractice();
      if (!state.test.submitted) renderTest();
    }));
    $("#clearStatsButton").addEventListener("click", () => {
      if (!window.confirm("学習記録をすべて削除しますか？")) return;
      localStorage.removeItem(STATS_KEY); renderAnalysis();
    });
    $("#clearFavoritesButton").addEventListener("click", () => {
      if (!window.confirm("お気に入りをすべて削除しますか？")) return;
      state.favorites.clear(); saveJSON(FAVORITES_KEY, []); renderFavorites(); renderFavoriteButton();
    });
    $("#favoritesList").addEventListener("click", (event) => {
      const button = event.target.closest("[data-favorite-action]");
      if (!button) return;
      const rows = state.rows.filter((row) => state.favorites.has(row.id));
      const row = rows[Number(button.dataset.favoriteIndex)];
      if (!row) return;
      if (button.dataset.favoriteAction === "remove") toggleFavorite(row);
      else { showView("practice"); startPractice(row); }
    });
  }

  function boot() {
    saveSettings();
    syncSettingsControls();
    initEvents();
    loadDataset();
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
