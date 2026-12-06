'use strict';
/*
 * Raport zbiorczy zaliczek dla SM — WSZYSTKIE grupy węzłów w jednym pliku XLSX.
 *
 *   node tools/raport-zbiorczy.js [plik.xlsx]
 *   (domyślnie export/zaliczki_wszystkie_grupy_RRRR-MM-DD.xlsx; istniejącego pliku nie nadpisuje)
 *
 * Arkusze:
 *   1. „Podsumowanie" — tekst do pisma przewodniego (cena ciepła i założenie wzrostu, sposób
 *      szacowania, ile węzłów dostaje stawkę niższą / wyższą od obecnej, zasady doboru, jak
 *      czytać arkusze) + zestawienie grup + założenia drobnym drukiem.
 *   2…  jeden arkusz na grupę węzłów (import/import-*.json): tabela CO, pod nią CWU — wprost
 *      z P.buildXLSX(), czyli to samo co przycisk raportu XLSX w aplikacji dla tej grupy.
 *
 * Ustawienia każdej grupy pochodzą z jej importu (state z import/config-*.js): metoda HDD,
 * miasto, percentyl P80, trend cen (priceTrendMonths), tryb rozliczenia M04 (łączny / per
 * budynek). Statystyki w podsumowaniu liczone na P80. Okno raportu (jak w aplikacji) zależy
 * od DZISIEJSZEJ daty — od początku trwającego okresu rozliczeniowego.
 *
 * Node służy tu tylko jako narzędzie dewelopera (jak tools/hdd-climate.js); aplikacja działa
 * bez niego. ExcelJS: ta sama lokalna kopia co w aplikacji (vendor/exceljs.min.js).
 */
global.window = global;
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const ExcelJS = global.ExcelJS = require(path.join(ROOT, 'vendor/exceljs.min.js'));
['config', 'climate', 'data', 'estimate', 'xlsx'].forEach(f => require(path.join(ROOT, `js/kz.${f}.js`)));
const P = window.KZ;

const today = new Date().toISOString().slice(0, 10);
const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'export', `zaliczki_wszystkie_grupy_${today}.xlsx`));
if (fs.existsSync(OUT)) { console.error('Plik już istnieje (nie nadpisuję): ' + OUT); process.exit(1); }

// ---------- wczytanie grupy (jak P.deserialize, z resetem stanu do domyślnego) ----------
const DEFAULTS = JSON.parse(JSON.stringify(P.state));
function loadGroup(file) {
  const o = JSON.parse(fs.readFileSync(path.join(ROOT, 'import', file), 'utf8').replace(/^﻿/, ''));
  for (const k of Object.keys(P.state)) delete P.state[k];          // bez śladów poprzedniej grupy
  Object.assign(P.state, JSON.parse(JSON.stringify(DEFAULTS)), o.state);
  P.records = o.records; P.prices = o.prices; P.advances = o.advances;
  P.areas = o.areas || {}; P.temps = o.temps || {};
  const s = o.state || {};
  P.state.m01Cols = s.m01Cols || null; P.state.m01From = s.m01From || null; P.state.m01To = s.m01To || null;
}

// ---------- formatowanie ----------
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const absOf = w => P.absM(w.year, w.month);
const ymOf = a => ({ year: Math.floor(a / 12), month: a % 12 + 1 });
const rom = a => `${ROMAN[a % 12]} ${Math.floor(a / 12)}`;          // „XII 2026"
const num = (v, d) => v.toFixed(d).replace('.', ',').replace('-', '−');
const pct = (v, d = 1) => (v > 0 ? '+' : '') + num(v * 100, d) + '%';
const wezly = n => n === 1 ? 'węzeł' : ([2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100)) ? 'węzły' : 'węzłów';
const groupName = f => f.replace(/^import-|\.json$/g, '').toUpperCase().replace(/^(EA\d-N\d+)-/, '$1 ');
// etykieta okresu rozliczeniowego zawierającego miesiąc abs: „2027 r." / „I półrocze 2027 r." / „II 2027 – I 2028"
function periodLabel(med, a) {
  const w = ymOf(a), win = P.periodWindow(med, w.year, w.month, 0);
  const f = absOf(win[0]), l = absOf(win[win.length - 1]);
  if (win.length === 12 && win[0].month === 1) return `${win[0].year} r.`;
  if (win.length === 6 && win[0].month === 1) return `I półrocze ${win[0].year} r.`;
  if (win.length === 6 && win[0].month === 7) return `II półrocze ${win[0].year} r.`;
  return `${rom(f)} – ${rom(l)}`;
}
const mostCommon = arr => { const c = {}; arr.forEach(x => c[x] = (c[x] || 0) + 1); return Object.keys(c).sort((a, b) => c[b] - c[a])[0]; };

// ---------- kopia arkusza (wartości, style, scalenia) ----------
function copySheet(src, ws, rowOff) {
  src.eachRow({ includeEmpty: true }, (row, r) => {
    const dst = ws.getRow(r + rowOff);
    row.eachCell({ includeEmpty: true }, (c, ci) => {
      const d = dst.getCell(ci);
      if (!(c.isMerged && c.master !== c)) d.value = c.value;          // slave scalenia: wartość nada mergeCells
      d.style = JSON.parse(JSON.stringify(c.style || {}));
    });
  });
  for (const m of src.model.merges || []) {
    const [a, b] = m.split(':').map(x => x.match(/^([A-Z]+)(\d+)$/));
    ws.mergeCells(`${a[1]}${+a[2] + rowOff}:${b[1]}${+b[2] + rowOff}`);
  }
  const widths = [];
  for (let ci = 1; ci <= src.columnCount; ci++) widths[ci] = src.getColumn(ci).width || 8;
  return widths;
}

// ---------- arkusze grup + statystyki ----------
const files = fs.readdirSync(path.join(ROOT, 'import')).filter(f => /^import-ea\d-n\d+-.*\.json$/.test(f)).sort();
if (!files.length) { console.error('Brak plików import/import-*.json'); process.exit(1); }
const out = new ExcelJS.Workbook();
out.creator = 'Kalkulator zaliczek v' + P.VERSION;
out.created = new Date();
const wsSum = out.addWorksheet('Podsumowanie');                       // pierwszy arkusz — wypełniany na końcu

const EPS = 0.005;                                                    // |zmiana| ≤ 0,5% → „bez zmian"
const stat = { CO: [], CWU: [] };                                     // zmiany stawek (nowa/obecna − 1) per węzeł
const tot = { CO: { now: 0, neu: 0 }, CWU: { now: 0, neu: 0 } };      // kwoty zaliczek od początku doboru
const lbl = { CO: { per: [], cur: [], curA: [], span: [] }, CWU: { per: [], cur: [], curA: [], span: [] } };
const groups = [];
let dataTo = null, advTo = null;

for (const f of files) {
  loadGroup(f);
  const wb = P.buildXLSX();
  const co = wb.getWorksheet('Zaliczki CO'), cwu = wb.getWorksheet('Zaliczki CWU');
  const name = groupName(f);
  const ws = out.addWorksheet(name);
  const title = (r, txt) => { const c = ws.getCell(r, 1); c.value = txt; c.font = { bold: true, size: 12 }; };
  title(1, 'Zaliczki CO');
  const wCO = copySheet(co, ws, 1);
  const cwuTitleRow = 1 + co.rowCount + 2;
  title(cwuTitleRow, 'Zaliczki CWU');
  const wCWU = copySheet(cwu, ws, cwuTitleRow);
  for (let ci = 1; ci < Math.max(wCO.length, wCWU.length); ci++) ws.getColumn(ci).width = Math.max(wCO[ci] || 0, wCWU[ci] || 0, 8);
  const noteRow = cwuTitleRow + cwu.rowCount + 2;
  ws.getCell(noteRow, 1).value = 'Zielone tło — stawka proponowana; bez tła — stawka ustalona przez SM. ' +
    'CO: dwa warianty — P50 (zima przeciętna) i P80 (zima chłodniejsza niż 80% zim).';
  ws.getCell(noteRow, 1).font = { italic: true, color: { argb: 'FF6B7280' } };
  ws.views = [{ state: 'frozen', xSplit: 1, ySplit: 0 }];

  // zakres danych (do stopki)
  P.records.forEach(x => { const a = P.absM(x.year, x.month); if (x.gj != null && (dataTo == null || a > dataTo)) dataTo = a; });
  Object.keys(P.advances).forEach(k => { const [y, m] = k.split('|')[2].split('-').map(Number); const a = P.absM(y, m); if (advTo == null || a > advTo) advTo = a; });

  // statystyki na P80: obecna stawka (ostatnia ustalona, carry-forward) vs pierwsza dobrana
  P.state.m02HddP = 80;
  const merged = P.state.m04Building === P.MERGED;
  const bs = P.m01ColBuildings();
  const g = { name, n: bs.length, merged, CO: { lo: 0, hi: 0, eq: 0 }, CWU: { lo: 0, hi: 0, eq: 0 } };
  for (const med of ['CO', 'CWU']) {
    const simM = merged ? P.simulate(P.MERGED, med) : null;
    for (const b of bs) {
      const sim = merged ? simM : P.simulate(b, med);
      const fc = sim.firstComputed;
      if (fc < 0) continue;                                           // brak „ogona" do doboru
      let cur = null;
      for (let i = 0; i < fc; i++) { const v = P.getAdvance(b, med, sim.months[i].year, sim.months[i].month); if (v != null) cur = v; }
      const neu = sim.months[fc].rate;
      if (cur == null || !(cur > 0) || neu == null) continue;
      for (let i = fc; i < sim.months.length; i++) {
        const m = sim.months[i];
        const drv = med === 'CO' ? P.getArea(b) : ((P.monthCell(b, med, m.year, m.month) || {}).qty || 0);
        tot[med].now += cur * drv; tot[med].neu += m.rate * drv;
      }
      const ch = neu / cur - 1;
      stat[med].push(ch);
      g[med][ch < -EPS ? 'lo' : ch > EPS ? 'hi' : 'eq']++;
      const a0 = absOf(sim.months[fc]), aN = absOf(sim.months[sim.months.length - 1]);
      lbl[med].per.push(periodLabel(med, a0));
      lbl[med].cur.push(rom(a0 - 1));
      lbl[med].curA.push(a0 - 1);
      lbl[med].span.push((a0 % 12 === 0 && aN === a0 + 11) ? `w ${Math.floor(a0 / 12)} r.` : `w okresie ${rom(a0)} – ${rom(aN)}`);
    }
  }
  groups.push(g);
}
for (const med of ['CO', 'CWU']) for (const k of ['per', 'cur', 'span']) {
  if (new Set(lbl[med][k]).size > 1) console.warn(`Uwaga: różne ${k} dla ${med}: ${[...new Set(lbl[med][k])].join(' | ')}`);
}
const L = med => ({ per: mostCommon(lbl[med].per), cur: mostCommon(lbl[med].cur), span: mostCommon(lbl[med].span) });
const cnt = med => {
  const a = stat[med];
  return { n: a.length, lo: a.filter(x => x < -EPS).length, hi: a.filter(x => x > EPS).length,
           eq: a.filter(x => Math.abs(x) <= EPS).length, min: Math.min(...a), max: Math.max(...a),
           tot: tot[med].neu / tot[med].now - 1, ...L(med) };
};
const cCO = cnt('CO'), cCWU = cnt('CWU');

// ---------- arkusz „Podsumowanie" ----------
loadGroup(files[0]);                                                  // cena i trend wspólne dla SM
const sc = P.priceScenario();
const lastAbs = (() => { let a = null; for (const k in P.prices) { const [y, m] = k.split('-').map(Number); const x = P.absM(y, m); if (a == null || x > a) a = x; } return a; })();
const lastPrice = P.getPrice(ymOf(lastAbs).year, ymOf(lastAbs).month);
let chAbs = lastAbs; while (chAbs > 0 && P.getPrice(ymOf(chAbs - 1).year, ymOf(chAbs - 1).month) === lastPrice) chAbs--;   // od kiedy obowiązuje
const prevPrice = P.getPrice(ymOf(chAbs - 1).year, ymOf(chAbs - 1).month);
const nextDec = lastAbs % 12 === 11 ? lastAbs + 12 : lastAbs + (11 - lastAbs % 12);
const priceNext = P.getPrice(ymOf(nextDec).year, ymOf(nextDec).month);
const mergedNames = groups.filter(g => g.merged).map(g => g.name.split(' ')[1]);

// Tekst dla SM: kilka PROSTYCH akapitów (po kilka zdań) z pogrubionym tytułem — bez żargonu
// i bez wypunktowań; liczby i daty wyliczane z danych. Szczegóły (tabela grup, założenia
// techniczne) — na ostatnim arkuszu „Szczegóły".
const GEN = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
const genM = a => `${GEN[a % 12]} ${Math.floor(a / 12)} r.`;                         // „grudnia 2026 r."
const pctAbs = v => { const x = Math.abs(v * 100); return num(x, x < 1.5 ? 1 : 0) + '%'; };   // „2%", „1,2%" (tempo, zakres zmian)
const pct1 = v => num(Math.abs(v * 100), 1) + '%';                                            // „8,3%", „1,8%" (skok ceny, kwoty)
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const andList = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' i ' + a[a.length - 1] : a.join('');
const yearCO = cCO.per.replace(' r.', '');
const winterYears = Math.round(Object.keys(P.CLIMATE[P.state.hddCity].seasonSums).length / 5) * 5;
const jump = prevPrice > 0 ? lastPrice / prevPrice - 1 : 0;

const pricePara = [
  `Od ${genM(chAbs)} ciepło kosztuje ${num(lastPrice, 2)} zł/GJ` +
    (Math.abs(jump) > 0.005 ? ` — o ${pct1(jump)} ${jump > 0 ? 'więcej' : 'mniej'} niż wcześniej.` : '.'),
  ...(sc ? [
    `Dalszy ${sc.rate >= 0 ? 'wzrost' : 'spadek'} szacujemy na ok. ${pctAbs(sc.rate)} rocznie, z cen z ostatnich ${sc.N} miesięcy` +
      (jump > 0.03 ? ' — jednorazowa podwyżka nie musi się powtarzać co roku.' : '.'),
    `Kolejną zmianę ceny przyjęliśmy od ${genM(nextDec)}, więc prawie nie wpływa ona na stawki na ${yearCO} r.`,
  ] : ['Na kolejne miesiące przyjęliśmy cenę bez zmian.']),
].join(' ');

const usagePara = [
  'Stawkę na ogrzewanie podajemy w dwóch wariantach.',
  `Wariant P50 zakłada zupełnie przeciętną zimę (z ostatnich ${winterYears} lat).`,
  'Wariant P80 zakłada zimę chłodniejszą niż 80% zim i cieplejszą niż 20% — czyli z zapasem; liczby poniżej dotyczą tego wariantu.',
  'Dla ciepłej wody sprawa jest prostsza: stawka wynika ze zwykłego trendu zużycia z poprzednich lat.',
].join(' ');

const zPrep = n => (n >= 100 && n < 200) ? 'ze' : 'z';                      // „ze 104", „z 67"
const range = c => `(zmiany od ${pct(c.min, 0)} do ${pct(c.max, 0)})`;
const totSentence = (c, what) => Math.abs(c.tot) < 0.005
  ? `Łącznie zaliczki na ${what} ${c.span} byłyby praktycznie takie same jak obecnie.`
  : `Łącznie zaliczki na ${what} ${c.span} byłyby o ok. ${pct1(c.tot)} ${c.tot < 0 ? 'niższe' : 'wyższe'}.`;
const coPara = [
  `Proponowana stawka jest niższa od obecnej na ${cCO.lo} ${zPrep(cCO.n)} ${cCO.n} węzłów, wyższa na ${cCO.hi}` +
    (cCO.eq ? `, bez zmian na ${cCO.eq}` : '') + ` ${range(cCO)}.`,
  totSentence(cCO, 'ogrzewanie'),
].join(' ');
const cwuPara = [
  `Proponowana stawka jest niższa od obecnej na ${cCWU.lo} ${cCWU.lo === 1 ? 'węźle' : 'węzłach'}, wyższa na ${cCWU.hi}` +
    (cCWU.eq ? `, bez zmian na ${cCWU.eq}` : '') + ` ${range(cCWU)}.`,
  totSentence(cCWU, 'ciepłą wodę'),
].join(' ');

const rulesPara = [
  'Zaliczki mają pokryć koszt ciepła do końca okresu rozliczeniowego (ogrzewanie — rok, ciepła woda — półrocze).',
  ...(mergedNames.length ? [`Grupy ${andList(mergedNames)} mają jedną wspólną stawkę, pozostałe — osobną dla każdego węzła.`] : []),
  `Za obecną stawkę przyjęliśmy stawkę z ${genM(+mostCommon(lbl.CO.curA))}`,
].join(' ');

const readPara = [
  'Każda grupa ma swój arkusz: u góry ogrzewanie (zł/m²), niżej ciepła woda (zł/m³).',
  'Zielone tło — stawki proponowane, białe — ustalone przez Spółdzielnię.',
  'Przy ogrzewaniu proponowana stawka ma dwie kolumny: P50 i P80 (warianty opisane wyżej).',
].join(' ');

const paras = [
  ['Cena ciepła', pricePara],
  ['Jak liczyliśmy zużycie', usagePara],
  [`Zaliczki na ogrzewanie (CO) — ${cCO.per}`, coPara],
  [`Zaliczki na ciepłą wodę (CWU) — ${cCWU.per}`, cwuPara],
  ['Jak dobraliśmy stawki', rulesPara],
  ['Jak czytać arkusze', readPara],
];

// układ: jedna szeroka kolumna, akapit = jedna komórka z zawijaniem; wysokość wiersza wyliczona
// z długości tekstu (Excel nie dopasowuje jej sam przy zapisie z ExcelJS)
const W = 105;
wsSum.getColumn(1).width = W;
let r = 1;
const put = (txt, font, wrap) => {
  const c = wsSum.getCell(r, 1); c.value = txt; if (font) c.font = font;
  // wysokość z zapasem: ~0,95 znaku na jednostkę szerokości (zawijanie po słowach) i 18 pt na linię
  // (15 pt ucinało ostatnią linię w Excelu)
  if (wrap) { c.alignment = { wrapText: true, vertical: 'top' }; wsSum.getRow(r).height = Math.ceil(txt.length / (W * 0.95)) * 18 + 6; }
  r++;
};
put(`Zaliczki na ogrzewanie i ciepłą wodę na ${yearCO} r.`, { bold: true, size: 14 });
r++;
for (const [head, text] of paras) {
  put(head, { bold: true, size: 12 });
  put(text, null, true);
  r++;
}
put(`Przygotowano ${today}. Zestawienie grup i założenia techniczne — w ostatnim arkuszu „Szczegóły".`, { size: 9, color: { argb: 'FF6B7280' } });
wsSum.pageSetup = { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

// ---------- arkusz „Szczegóły" (ostatni): tabela grup + założenia techniczne ----------
const wsDet = out.addWorksheet('Szczegóły');
[12, 8, 18, 11, 11, 12, 11, 11, 12].forEach((w, i) => { wsDet.getColumn(i + 1).width = w; });
let d = 1;
const putD = (txt, font) => { const c = wsDet.getCell(d, 1); c.value = txt; if (font) c.font = font; d++; };
putD('Grupy węzłów — liczba węzłów ze stawką niższą / wyższą / bez zmian (±0,5%) względem obecnej', { bold: true, size: 12 });
const hdr = ['Grupa', 'Węzłów', 'Rozliczenie', 'CO niższa', 'CO wyższa', 'CO bez zmian', 'CWU niższa', 'CWU wyższa', 'CWU bez zmian'];
hdr.forEach((x, i) => {
  const c = wsDet.getCell(d, i + 1);
  c.value = x; c.font = { bold: true };
  c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
  c.border = { bottom: { style: 'thin' } };
  c.alignment = { horizontal: i < 3 ? 'left' : 'center' };
});
d++;
const rowOf = (a, bold) => {
  a.forEach((v, i) => { const c = wsDet.getCell(d, i + 1); c.value = v; if (i >= 3 || i === 1) c.alignment = { horizontal: 'center' }; if (bold) c.font = { bold: true }; });
  d++;
};
groups.forEach(g => rowOf([g.name, g.n, g.merged ? 'wspólna stawka' : 'per węzeł', g.CO.lo, g.CO.hi, g.CO.eq, g.CWU.lo, g.CWU.hi, g.CWU.eq]));
const sum = k => groups.reduce((s, g) => s + k(g), 0);
rowOf(['Razem', sum(g => g.n), '', cCO.lo, cCO.hi, cCO.eq, cCWU.lo, cCWU.hi, cCWU.eq], true);
d++;
putD('Założenia techniczne', { bold: true, size: 12 });
[
  `Dane: raporty miesięczne do ${rom(dataTo)} r.; stawki SM do ${rom(advTo)} r. „Obecna stawka" = ostatnia ustalona (${cCO.cur} r.).`,
  `Prognoza CO: sygnatura energetyczna HDD (klimatologia Opola), wrzesień i maj — model temperaturowy; P80 = percentyl sum stopniodni sezonu; statystyki na P80.`,
  `Prognoza CWU: trend per miesiąc (GJ/m³ i m³).`,
  sc ? `Cena ciepła: ${num(lastPrice, 2)} zł/GJ od ${rom(chAbs)}; od ${rom(nextDec)} co grudzień ${pct(sc.rate)}/rok (trend cen z ${sc.N} mies., ${rom(sc.trend.fromAbs)} – ${rom(sc.trend.toAbs)}).`
     : `Cena ciepła: ${num(lastPrice, 2)} zł/GJ od ${rom(chAbs)}, bez założenia wzrostu.`,
  `Łączne kwoty zaliczek: nowe vs obecne stawki na tych samych miesiącach (CO ${pct(cCO.tot)}, CWU ${pct(cCWU.tot)}; ${cCO.span}).`,
  `Wygenerowano ${today} · kalkulator zaliczek v${P.VERSION} · tools/raport-zbiorczy.js`,
].forEach(t => putD(t, { size: 10, color: { argb: 'FF4B5563' } }));

// ---------- zapis ----------
out.xlsx.writeBuffer().then(buf => {                                  // bundle przeglądarkowy nie ma writeFile (brak fs)
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, Buffer.from(buf));
  console.log('Zapisano: ' + OUT);
  console.log('Arkusze: ' + out.worksheets.map(w => w.name).join(', '));
  console.log('\n--- Podsumowanie ---');
  wsSum.eachRow(row => console.log(String(row.values.slice(1).filter(v => v !== undefined && v !== null && v !== '').join(' | '))));
});
