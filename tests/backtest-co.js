/* =========================================================
   KALKULATOR-ZALICZEK — Backtest prognozy CO (narzędzie deweloperskie)

   Uruchomienie:  node tests/backtest-co.js [katalog z import-*.json]
                  (domyślnie import/ w repo; NIE jest częścią samotestu,
                   bo zależy od danych — to raport, zawsze exit 0)

   Pytanie: o ile model miesięcy skrajnych (IX/V: E = a + b·T, zob.
   SHOULDER_MONTHS w js/kz.estimate.js) poprawia prognozę CO względem
   dawnego trendu per miesiąc — w dwóch realnych decyzjach:
     (1) CZERWIEC — dane do maja, prognoza VI–XII tego roku (stawki od VII),
     (2) GRUDZIEŃ — dane do listopada, prognoza I–XII następnego roku.
   Metoda „rolling origin": model widzi wyłącznie dane sprzed decyzji.
   Pogoda:
     • faktyczna — temperatury prognozowanych miesięcy znane (sam błąd modelu),
     • P50 / P80 — bez znajomości przyszłości (klimatologia, jak w aplikacji).
   „dawny" = ta sama aplikacja, ale IX/V liczone trendem per miesiąc (tak jak
   przed wprowadzeniem modelu); zima paź–kwi jest w obu wariantach identyczna.

   Wynik per rok: błąd sumy wszystkich budynków [%] i [zł] oraz średni
   |błąd| pojedynczego budynku [%]. Dodatni = prognoza za wysoka (nadwyżka
   zaliczek), ujemny = za niska (niedobór). Liczone tylko budynki z kompletem
   faktów w prognozowanym okresie i ≥12 miesiącami historii CO.
   ========================================================= */
'use strict';

const fs = require('fs');
const path = require('path');

global.window = global;            // pliki aplikacji rozszerzają window.KZ
require('../js/kz.config.js');
require('../js/kz.climate.js');
require('../js/kz.data.js');
require('../js/kz.estimate.js');
const P = window.KZ;

const DIR = path.resolve(process.argv[2] || path.join(__dirname, '..', 'import'));
const SHOULDER = [5, 9];
const absM = (y, m) => y * 12 + m;
const ym = k => k.split('-').map(Number);
const read = f => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));

const files = fs.readdirSync(DIR).filter(f => /^import-.*\.json$/.test(f)).sort();
if (!files.length) { console.error(`Brak plików import-*.json w ${DIR}`); process.exit(0); }
const groups = files.map(f => read(path.join(DIR, f)));

// zakres danych → lata do backtestu
let maxAbs = 0;
groups.forEach(o => o.records.forEach(r => { if (r.medium === 'CO') maxAbs = Math.max(maxAbs, absM(r.year, r.month)); }));
const lastY = Math.floor((maxAbs - 1) / 12), lastM = ((maxAbs - 1) % 12) + 1;

function load(o, origin, weather) {
  Object.assign(P.state, o.state);
  P.prices = o.prices || {}; P.advances = o.advances || {}; P.areas = o.areas || {};
  P.state.m02Method = 'hdd';
  P.state.m02HddP = weather === 'fakt' ? 80 : weather;   // przy pogodzie faktycznej percentyl nie gra roli
  P.temps = {};
  for (const [k, v] of Object.entries(o.temps || {})) {
    const [y, m] = ym(k);
    if (weather === 'fakt' || absM(y, m) < origin) P.temps[k] = v;
  }
  P.records = o.records.filter(r => absM(r.year, r.month) < origin);
}

function forecast(b, m, y, variant) {
  if (variant === 'dawny' && SHOULDER.includes(m)) {
    P.state.m02Method = 'trend';
    const f = P.forecastGJ(b, 'CO', m, y);
    P.state.m02Method = 'hdd';
    return f ? f.value : 0;
  }
  const f = P.forecastGJ(b, 'CO', m, y);
  return f ? f.value : 0;
}

function run(origin, targets, weather) {
  const r = { act: 0, zlAct: 0, n: 0, dawny: { pred: 0, zl: 0, absB: 0 }, nowy: { pred: 0, zl: 0, absB: 0 } };
  for (const o of groups) {
    load(o, origin, weather);
    for (const b of o.state.m01Cols || []) {
      const all = o.records.filter(x => x.building === b && x.medium === 'CO');
      if (all.filter(x => absM(x.year, x.month) < origin).length < 12) continue;
      const tg = targets.map(([y, m]) => ({ y, m, rec: all.find(x => x.year === y && x.month === m) }));
      if (tg.some(t => !t.rec)) continue;
      const err = { dawny: 0, nowy: 0 };
      for (const { y, m, rec } of tg) {
        const price = P.getPrice(y, m);
        r.act += rec.gj; r.zlAct += rec.gj * price;
        for (const v of ['dawny', 'nowy']) {
          const p = forecast(b, m, y, v);
          r[v].pred += p; r[v].zl += (p - rec.gj) * price; err[v] += p - rec.gj;
        }
      }
      for (const v of ['dawny', 'nowy']) r[v].absB += Math.abs(err[v]);
      r.n++;
    }
  }
  return r;
}

const pct = x => ((x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(1) + '%').padStart(7);
const pctA = x => ((x * 100).toFixed(1) + '%').padStart(6);          // wartość bezwzględna — bez znaku
const tys = x => ((x >= 0 ? '+' : '−') + Math.round(Math.abs(x) / 1000) + ' tys. zł').padStart(13);
const range = (y, m1, m2) => { const a = []; for (let m = m1; m <= m2; m++) a.push([y, m]); return a; };

function report(title, cases) {
  console.log(`\n${title}`);
  for (const weather of ['fakt', 50, 80]) {
    console.log(`  pogoda: ${weather === 'fakt' ? 'faktyczna (sam błąd modelu)' : 'P' + weather + ' (jak w aplikacji)'}`);
    console.log('    rok    bud. |   błąd sumy: dawny              nowy             | śr. |błąd| budynku: dawny   nowy');
    const tot = { act: 0, dawny: 0, nowy: 0, bD: 0, bN: 0 };
    for (const c of cases) {
      const r = run(c.origin, c.targets, weather);
      if (!r.n) continue;
      const eD = r.dawny.pred / r.act - 1, eN = r.nowy.pred / r.act - 1;
      tot.act += r.act; tot.dawny += Math.abs(r.dawny.pred - r.act); tot.nowy += Math.abs(r.nowy.pred - r.act);
      tot.bD += r.dawny.absB; tot.bN += r.nowy.absB;
      console.log(`    ${c.label.padEnd(6)} ${String(r.n).padStart(4)} | ${pct(eD)} ${tys(r.dawny.zl)}   ${pct(eN)} ${tys(r.nowy.zl)} |   ${pctA(r.dawny.absB / r.act)}  ${pctA(r.nowy.absB / r.act)}`);
    }
    if (tot.act) console.log(`    ŚREDNIO      | |błąd| sumy: dawny ${pctA(tot.dawny / tot.act).trim()}, nowy ${pctA(tot.nowy / tot.act).trim()}` +
      `  | śr. |błąd| budynku: dawny ${pctA(tot.bD / tot.act).trim()}, nowy ${pctA(tot.bN / tot.act).trim()}`);
  }
}

console.log(`Backtest prognozy CO — ${files.length} plików z ${DIR}`);
console.log(`Dane CO do ${lastY}-${String(lastM).padStart(2, '0')}; klimatologia: ${Object.keys(P.CLIMATE).join(', ')}`);

// (1) czerwiec: lata, dla których znamy przynajmniej VI–XI; ostatni rok może być niepełny
const june = [];
for (let y = 2022; y <= lastY; y++) {
  const mEnd = y < lastY ? 12 : Math.min(12, lastM);
  if (mEnd < 9) continue;                     // bez września nie ma czego porównywać
  june.push({ label: String(y) + (mEnd < 12 ? '*' : ''), origin: absM(y, 6), targets: range(y, 6, mEnd) });
}
report('(1) CZERWIEC: prognoza VI–XII tego roku (* = rok niepełny, do ostatniego miesiąca z danymi)', june);

// (2) grudzień: tylko pełne lata prognozowane
const dec = [];
for (let y = 2022; y <= lastY; y++) {
  if (y === lastY && lastM < 12) continue;
  dec.push({ label: String(y), origin: absM(y - 1, 12), targets: range(y, 1, 12) });
}
report('(2) GRUDZIEŃ: prognoza I–XII następnego roku', dec);
