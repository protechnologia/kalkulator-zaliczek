/* =========================================================
   KALKULATOR-ZALICZEK — Samotest sygnatury energetycznej (HDD)

   Uruchomienie:  node tests/hdd-selftest.js   (offline, bez frameworka)

   Ładuje PRODUKCYJNE pliki aplikacji przez shim `window` i porównuje
   wyniki z wartościami kontrolnymi na sztywno:
     1. dopasowanie OLS sygnatury E = a + b·HDD + c·t (znane punkty),
     2. prognoza z dopasowanej sygnatury,
     3. kwantyl liniowo interpolowany (percentyl surowości zimy),
     4. sanity wygenerowanej klimatologii (js/kz.climate.js),
     5. ścieżka end-to-end: rekordy + temperatury → fitSignature →
        P.forecastGJ (jawna temperatura ma pierwszeństwo, lato → trend),
     6. P.tempForecast — temperatura zakładana przez sygnaturę (odwrócenie
        HDD; VI–VIII i metoda 'trend' → null),
     7. jednostka łączna (P.MERGED) — suma budynków w M04: getArea, monthCell
        (fakt i prognoza), simulate (kwoty ustalone + dobór zerujący saldo),
     8. miesiące skrajne IX/V — model E = a + b·T: fit, jawna i typowa
        temperatura (bez percentyla), dolna granica, fallback na średnią,
        metoda 'trend', klimatologia shoulderTemp, ścieżka do monthCell,
     9. scenariusz ceny ciepła (M05): trend z okna, skok co grudzień od
        ostatniej ceny, jawny wpis wygrywa, za mało cen → cena stała.

   Wynik: PASS/FAIL per test; exit code ≠ 0 przy jakiejkolwiek porażce.
   ========================================================= */
'use strict';

global.window = global;            // pliki aplikacji rozszerzają window.KZ
require('../js/kz.config.js');
require('../js/kz.climate.js');
require('../js/kz.data.js');
require('../js/kz.estimate.js');
const P = window.KZ;

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? '  — ' + detail : ''}`);
  if (!ok) failed++;
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const daysInMonth = (y, m) => new Date(y, m, 0).getDate();

// ---------- 1. Dopasowanie OLS sygnatury ----------
// Punkty z dwóch sezonów: { hdd, t, e } — wartości kontrolne policzone niezależnie.
const PTS = [
  { hdd: 520, t: 1, e: 142 },
  { hdd: 430, t: 1, e: 121 },
  { hdd: 300, t: 1, e: 89 },
  { hdd: 480, t: 2, e: 124 },
  { hdd: 450, t: 2, e: 117 },
  { hdd: 280, t: 2, e: 76 },
];
const fit = P._signatureFit(PTS, true);
check('fit: istnieje', !!fit);
if (fit) {
  check('fit: a ≈ 25,43 GJ', near(fit.a, 25.43, 0.05), `a=${fit.a}`);
  check('fit: b ≈ 0,2409 GJ/°D', near(fit.b, 0.2409, 0.001), `b=${fit.b}`);
  check('fit: c ≈ −8,455 GJ/sezon', near(fit.c, -8.455, 0.05), `c=${fit.c}`);
  check('fit: R² > 0,99', fit.r2 > 0.99, `r2=${fit.r2}`);
  const maxRes = Math.max(...PTS.map(p => Math.abs(p.e - (fit.a + fit.b * p.hdd + fit.c * p.t))));
  check('fit: reszty < 0,5 GJ', maxRes < 0.5, `max=${maxRes}`);

  // ---------- 2. Prognoza z sygnatury ----------
  const pred = fit.a + fit.b * 470 + fit.c * 3;
  check('prognoza: HDD=470, t=3 → ≈113,3 GJ', near(pred, 113.3, 0.2), `pred=${pred}`);
}

// model bez trendu (mało sezonów) — c musi być 0, a i b skończone i sensowne
const fit2 = P._signatureFit(PTS, false);
check('fit 2-par: c = 0, a i b skończone', !!fit2 && fit2.c === 0 && isFinite(fit2.a) && isFinite(fit2.b) && fit2.b > 0,
      fit2 ? `a=${fit2.a}, b=${fit2.b}` : 'null');

// ---------- 3. Kwantyl (percentyl surowości zimy) ----------
const SUMS = [1800, 2000, 2200, 2400, 2600];
check('kwantyl: P50 = mediana', P._quantile(SUMS, 50) === 2200);
check('kwantyl: P80 = 2440 (interpolacja)', P._quantile(SUMS, 80) === 2440, `q=${P._quantile(SUMS, 80)}`);
check('kwantyl: P0 = min, P100 = max', P._quantile(SUMS, 0) === 1800 && P._quantile(SUMS, 100) === 2600);

// ---------- 4. Sanity klimatologii (plik generowany) ----------
const city = P.CLIMATE && P.CLIMATE.opole;
check('klimat: jest P.CLIMATE.opole', !!city);
if (city) {
  check('klimat: ≥10 kompletnych sezonów', city.seasonSums.length >= 10, `n=${city.seasonSums.length}`);
  check('klimat: średnia suma sezonowa 1700–2700 HDD', city.meanSeasonSum > 1700 && city.meanSeasonSum < 2700, `mean=${city.meanSeasonSum}`);
  // rok typowy = średnie per miesiąc po tych samych sezonach → suma profilu = średnia sum
  const profileSum = Object.values(city.monthlyHDD).reduce((q, v) => q + v, 0);
  check('klimat: Σ roku typowego = średnia sum sezonowych', near(profileSum, city.meanSeasonSum, 2), `Σ=${profileSum} vs ${city.meanSeasonSum}`);
  check('klimat: tylko miesiące grzewcze (7)', Object.keys(city.monthlyHDD).length === 7);
}

// ---------- 5. End-to-end: rekordy + temperatury → forecastGJ ----------
// Budynek syntetyczny o DOKŁADNIE liniowej charakterystyce E = 20 + 0,25·HDD
// (bez trendu rocznego) na 3 sezonach grzewczych → fit musi ją odtworzyć,
// a prognoza z jawną temperaturą trafić w wartość analityczną.
P.state.hddCity = 'opole';
P.state.m02Method = 'hdd';
P.state.m02HddP = 80;
const BASE_T = { 10: 8, 11: 4, 12: 0, 1: -3, 2: -1, 3: 3, 4: 7 };  // profil temperatur
[2022, 2023, 2024].forEach((season, si) => {
  for (const m of [10, 11, 12, 1, 2, 3, 4]) {
    const y = m >= 10 ? season : season + 1;
    const T = BASE_T[m] + si * 0.5;                 // lekka zmienność między sezonami
    const hdd = Math.max(0, 15 - T) * daysInMonth(y, m);
    P.temps[P.ymKey(y, m)] = T;
    P.records.push({ id: `TEST|CO|${y}|${m}`, building: 'TEST', medium: 'CO',
                     year: y, month: m, gj: 20 + 0.25 * hdd, qty: 1000 });
  }
});

const e2e = P.fitSignature('TEST');
check('e2e: fitSignature istnieje', !!e2e);
if (e2e) {
  check('e2e: pełny model (3 sezony)', e2e.nSeasons === 3 && e2e.n === 21, `sez=${e2e.nSeasons}, n=${e2e.n}`);
  check('e2e: a ≈ 20, b ≈ 0,25, c ≈ 0', near(e2e.a, 20, 0.01) && near(e2e.b, 0.25, 0.0001) && near(e2e.c, 0, 0.01),
        `a=${e2e.a}, b=${e2e.b}, c=${e2e.c}`);
}

// jawna temperatura użytkownika ma pierwszeństwo (bez percentyla):
// styczeń 2026, T=−2 °C → HDD = 17×31 = 527 → E = 20 + 0,25·527 = 151,75 GJ
P.temps[P.ymKey(2026, 1)] = -2;
const fjan = P.forecastGJ('TEST', 'CO', 1, 2026);
check('e2e: prognoza ze stycznia (jawna temp.) = 151,75 GJ',
      !!fjan && near(fjan.value, 151.75, 0.05) && fjan.method.includes('sygnatura'),
      fjan ? `v=${fjan.value}, ${fjan.method}` : 'null');

// bez jawnej temperatury → klimatologia (rok typowy × trend klimatu × percentyl)
const ffeb = P.forecastGJ('TEST', 'CO', 2, 2026);
check('e2e: prognoza z lutego (klimatologia) > 0 sygnaturą',
      !!ffeb && ffeb.value > 0 && ffeb.method.includes('sygnatura'),
      ffeb ? `v=${ffeb.value}, ${ffeb.method}` : 'null');

// lato poza sezonem grzewczym → fallback na trend per miesiąc (brak próbek lipca → null)
check('e2e: lipiec → fallback (brak próbek → null)', P.forecastGJ('TEST', 'CO', 7, 2026) === null);

// ---------- 6. Prognoza temperatury (odwrócenie HDD) ----------
// jawna temperatura → odwrócenie musi ją odtworzyć co do wartości
const tjan = P.tempForecast(2026, 1);
check('temp: styczeń (jawna −2 °C) → −2', tjan != null && near(tjan, -2, 0.001), `t=${tjan}`);
// klimatologia P80 → zima chłodniejsza niż typowa, ale w fizycznym zakresie
const tfeb = P.tempForecast(2026, 2);
check('temp: luty (klimatologia P80) w zakresie −25…10 °C', tfeb != null && tfeb > -25 && tfeb < 10, `t=${tfeb}`);
// percentyl surowszy → temperatura niższa (monotoniczność względem P)
P.state.m02HddP = 50;
const tfeb50 = P.tempForecast(2026, 2);
P.state.m02HddP = 80;
check('temp: P80 chłodniej niż P50', tfeb50 != null && tfeb < tfeb50, `P80=${tfeb}, P50=${tfeb50}`);
// VI–VIII: fallback trendem nie zakłada temperatury → null (IX/V — zob. sekcja 8)
check('temp: lipiec → null (poza sezonem)', P.tempForecast(2026, 7) === null);

// przełączenie na 'trend' → sygnatura nieaktywna
P.state.m02Method = 'trend';
const ftr = P.forecastGJ('TEST', 'CO', 1, 2026);
check('e2e: metoda trend → bez sygnatury', !!ftr && !ftr.method.includes('sygnatura'), ftr && ftr.method);
check('temp: metoda trend → null', P.tempForecast(2026, 2) === null);

// ---------- 7. Jednostka łączna (P.MERGED) — suma budynków w M04 ----------
// Drugi budynek o DOKŁADNIE liniowej charakterystyce E = 10 + 0,10·HDD na tych
// samych temperaturach → fit obu budynków jest dokładny, więc suma prognoz
// jednostki łącznej też ma wartość analityczną.
P.state.m02Method = 'hdd';
[2022, 2023, 2024].forEach((season, si) => {
  for (const m of [10, 11, 12, 1, 2, 3, 4]) {
    const y = m >= 10 ? season : season + 1;
    const T = BASE_T[m] + si * 0.5;
    const hdd = Math.max(0, 15 - T) * daysInMonth(y, m);
    P.records.push({ id: `TEST2|CO|${y}|${m}`, building: 'TEST2', medium: 'CO',
                     year: y, month: m, gj: 10 + 0.10 * hdd, qty: 500 });
  }
});
P.areas.TEST = 1000;
P.areas.TEST2 = 500;
P.state.m01Cols = null; P.state.m01From = null; P.state.m01To = null;   // re-seed układu z rekordów

check('merged: getArea(P.MERGED) = Σ powierzchni (1500)', P.getArea(P.MERGED) === 1500, `a=${P.getArea(P.MERGED)}`);

// komórka faktu = suma rekordów obu budynków
const mc = P.monthCell(P.MERGED, 'CO', 2023, 1);
const sum23 = P.getRecord('TEST', 'CO', 2023, 1).gj + P.getRecord('TEST2', 'CO', 2023, 1).gj;
check('merged: monthCell fakt = suma GJ obu budynków', mc.status === 'actual' && near(mc.gj, sum23, 1e-9),
      `gj=${mc.gj} vs ${sum23}`);

// komórka prognozy: styczeń 2026 z jawną temp. −2 °C → HDD = 527
//   TEST: 20 + 0,25·527 = 151,75; TEST2: 10 + 0,10·527 = 62,70 → suma 214,45
const mf = P.monthCell(P.MERGED, 'CO', 2026, 1);
check('merged: monthCell prognoza = suma prognoz (214,45 GJ)',
      mf.status === 'forecast' && near(mf.gj, 214.45, 0.1), `status=${mf.status}, gj=${mf.gj}`);

// sentinel nie może stać się nazwą budynku
check('merged: guard nazwy w m01AddBuilding/m01RenameBuilding',
      P.m01AddBuilding(P.MERGED) === false && P.m01RenameBuilding('TEST2', P.MERGED) === false);

// m04Building zachowuje wybór sentinela (nie nadpisuje stanu pierwszą kolumną)
P.state.m04Building = P.MERGED;
check('merged: m04Building() zwraca P.MERGED', P.m04Building() === P.MERGED && P.state.m04Building === P.MERGED);

// simulate(P.MERGED): stawka wpisana w JEDNYM budynku → kwota ustalona liczona
// z JEGO driverem; dobór „ogona" zeruje saldo każdego okresu rozliczeniowego.
P.prices[P.ymKey(2022, 10)] = 100;                       // cena carry-forward na cały zakres
P.setAdvance('TEST', 'CO', 2022, 10, 2.0);               // 2 zł/m² tylko w TEST (1000 m²)
const simM = P.simulate(P.MERGED, 'CO');
const m0 = simM.months[0];
check('merged: zaliczka ustalona = stawka × powierzchnia budynku (2000 zł)',
      !!m0 && m0.fixed === true && near(m0.advTotal, 2000, 1e-9), m0 && `adv=${m0.advTotal}`);
check('merged: stawka implikowana = kwota / Σdriver (1,333 zł/m²)',
      !!m0 && near(m0.rate, 2000 / 1500, 1e-9), m0 && `r=${m0.rate}`);
check('merged: dobór zeruje saldo (overshoot ≈ 0)', near(simM.overshoot, 0, 1e-6), `o=${simM.overshoot}`);
check('merged: jest dobrany ogon', simM.firstComputed === 1 && simM.flatRates.length > 0,
      `first=${simM.firstComputed}`);

// ---------- 8. Miesiące skrajne IX/V — model temperaturowy E = a + b·T ----------
// Budynek syntetyczny z wrześniami o DOKŁADNIE liniowej zależności E = 1000 − 50·T:
//   2020: 16 °C → 200, 2021: 14 → 300, 2022: 18 → 100, 2023: 15 → 250,
//   2024: 17 → 150, 2025: 13 → 350   (minimum historii = 100; średnia 5 ost. lat = 230)
P.state.m02Method = 'hdd';
P.state.m02HddP = 80;
const SEP_T = { 2020: 16, 2021: 14, 2022: 18, 2023: 15, 2024: 17, 2025: 13 };
Object.entries(SEP_T).forEach(([y, T]) => {
  P.temps[P.ymKey(+y, 9)] = T;
  P.records.push({ id: `SH|CO|${y}|9`, building: 'SH', medium: 'CO', year: +y, month: 9, gj: 1000 - 50 * T, qty: 0 });
});
const fsh = P.fitShoulder('SH', 9);
check('IX/V: fit a = 1000, b = −50, n = 6', !!fsh && near(fsh.a, 1000, 1e-6) && near(fsh.b, -50, 1e-6) && fsh.n === 6,
      fsh && `a=${fsh.a}, b=${fsh.b}, n=${fsh.n}`);
check('IX/V: minimum historii 100, średnia 5 lat 230', !!fsh && fsh.floor === 100 && near(fsh.mean, 230, 1e-9),
      fsh && `floor=${fsh.floor}, mean=${fsh.mean}`);
check('IX/V: fitShoulder poza IX/V → null', P.fitShoulder('SH', 10) === null && P.fitShoulder('SH', 7) === null);

// jawna temperatura: IX 2026 = 16,5 °C → 1000 − 825 = 175
P.temps[P.ymKey(2026, 9)] = 16.5;
const fsep26 = P.forecastGJ('SH', 'CO', 9, 2026);
check('IX/V: jawna temp. 16,5 °C → 175 GJ', !!fsep26 && near(fsep26.value, 175, 1e-6) && fsep26.method.includes('model temp'),
      fsep26 && `v=${fsep26.value}, ${fsep26.method}`);

// bez wpisu → typowa temperatura z klimatologii, NIEZALEŻNIE od percentyla zimy
const typSep = city && city.shoulderTemp ? city.shoulderTemp[9] : null;
const fsep27 = P.forecastGJ('SH', 'CO', 9, 2027);
check('IX/V: bez wpisu → typowa temp. (1000 − 50·shoulderTemp[9])',
      typSep != null && !!fsep27 && near(fsep27.value, 1000 - 50 * typSep, 1e-6), fsep27 && `v=${fsep27.value}, T=${typSep}`);
P.state.m02HddP = 50;
const fsep27p50 = P.forecastGJ('SH', 'CO', 9, 2027);
P.state.m02HddP = 90;
const fsep27p90 = P.forecastGJ('SH', 'CO', 9, 2027);
P.state.m02HddP = 80;
check('IX/V: percentyl zimy nie zmienia IX (bez sumowania zapasów)',
      !!fsep27p50 && !!fsep27p90 && near(fsep27p50.value, fsep27.value, 1e-9) && near(fsep27p90.value, fsep27.value, 1e-9));

// dolna granica: bardzo ciepły wrzesień (25 °C → prosta daje −250) → minimum historii 100
P.temps[P.ymKey(2028, 9)] = 25;
const fsep28 = P.forecastGJ('SH', 'CO', 9, 2028);
check('IX/V: dolna granica = minimum historii (100 GJ)', !!fsep28 && fsep28.value === 100, fsep28 && `v=${fsep28.value}`);

// krótka historia (3 lata < 4) → średnia z ostatnich lat, nie trend
[[2023, 400], [2024, 200], [2025, 300]].forEach(([y, gj]) =>
  P.records.push({ id: `SH2|CO|${y}|9`, building: 'SH2', medium: 'CO', year: y, month: 9, gj, qty: 0 }));
const fsh2 = P.forecastGJ('SH2', 'CO', 9, 2027);
check('IX/V: < 4 lat → średnia (300 GJ)', !!fsh2 && near(fsh2.value, 300, 1e-9) && fsh2.method.includes('średnia'),
      fsh2 && `v=${fsh2.value}, ${fsh2.method}`);

// budynek bez próbek IX → null (wołający i tak nie ma z czego prognozować)
check('IX/V: brak próbek IX → null', P.forecastGJ('TEST', 'CO', 9, 2026) === null);

// zima bez zmian: styczeń TEST nadal z sygnatury (151,75 GJ)
const fjan2 = P.forecastGJ('TEST', 'CO', 1, 2026);
check('IX/V: zima bez zmian (styczeń = 151,75 GJ, sygnatura)',
      !!fjan2 && near(fjan2.value, 151.75, 0.05) && fjan2.method.includes('sygnatura'), fjan2 && `v=${fjan2.value}`);

// prognoza temperatury dla IX = typowa z klimatologii; lipiec nadal null
check('IX/V: tempForecast(IX) = shoulderTemp[9]', typSep != null && P.tempForecast(2027, 9) === typSep, `t=${P.tempForecast(2027, 9)}`);

// ścieżka do kosztu: monthCell IX 2027 = prognoza × cena (carry-forward 100 zł/GJ z sekcji 7)
const csep = P.monthCell('SH', 'CO', 2027, 9);
check('IX/V: monthCell — prognoza i koszt = GJ × cena',
      csep.status === 'forecast' && near(csep.gj, fsep27.value, 1e-9) && near(csep.cost, fsep27.value * 100, 1e-6),
      `status=${csep.status}, gj=${csep.gj}, cost=${csep.cost}`);

// metoda 'trend' → wrzesień po staremu (trend per miesiąc), tempForecast null
P.state.m02Method = 'trend';
const fsepTr = P.forecastGJ('SH', 'CO', 9, 2027);
check('IX/V: metoda trend → trend per miesiąc', !!fsepTr && !fsepTr.method.includes('model temp'), fsepTr && fsepTr.method);
check('IX/V: metoda trend → tempForecast(IX) null', P.tempForecast(2027, 9) === null);
P.state.m02Method = 'hdd';

// klimatologia: typowe temperatury IX/V obecne i wiarygodne
if (city) {
  const st = city.shoulderTemp || {}, sy = city.shoulderYears || {};
  check('klimat: shoulderTemp IX 12–19 °C, V 11–18 °C', st[9] > 12 && st[9] < 19 && st[5] > 11 && st[5] < 18, JSON.stringify(st));
  check('klimat: shoulderYears ≥ 10 lat', sy[9] >= 10 && sy[5] >= 10, JSON.stringify(sy));
}

// ---------- 9. Scenariusz ceny ciepła (Moduł 05) ----------
// Ceny: 2025 = 100, I–XI 2026 = 110, XII 2026 = 120 (ostatni jawny wpis).
P.prices = {};
for (let m = 1; m <= 12; m++) P.prices[P.ymKey(2025, m)] = 100;
for (let m = 1; m <= 11; m++) P.prices[P.ymKey(2026, m)] = 110;
P.prices[P.ymKey(2026, 12)] = 120;
const r2 = v => Math.round(v * 100) / 100;

P.state.priceTrendMonths = 0;
check('cena: bez trendu → scenariusz null, cena stała (XII 2027 = 120)',
      P.priceScenario() === null && P.getPrice(2027, 12) === 120);

// niezależny OLS na oknie 12 mies. (I–XII 2026) → oczekiwane roczne tempo
const winP = []; for (let m = 1; m <= 12; m++) winP.push({ x: P.absM(2026, m), y: P.prices[P.ymKey(2026, m)] });
const mxP = winP.reduce((q, p) => q + p.x, 0) / 12, myP = winP.reduce((q, p) => q + p.y, 0) / 12;
let nP = 0, dP = 0; winP.forEach(p => { nP += (p.x - mxP) * (p.y - myP); dP += (p.x - mxP) ** 2; });
const bP = nP / dP, endP = myP + bP * (P.absM(2026, 12) - mxP), rateExp = bP * 12 / endP;

P.state.priceTrendMonths = 12;
const sc12 = P.priceScenario();
check('cena: trend 12 mies. — tempo jak niezależny OLS', !!sc12 && near(sc12.rate, rateExp, 1e-12) && sc12.rate > 0,
      sc12 && `r=${sc12.rate} vs ${rateExp}`);
check('cena: historia bez zmian (VI 2026 = 110)', P.getPrice(2026, 6) === 110);
check('cena: do XI 2027 cena stała (taryfa obowiązuje rok)', P.getPrice(2027, 1) === 120 && P.getPrice(2027, 11) === 120);
check('cena: skok w XII 2027 = 120·(1+r)', P.getPrice(2027, 12) === r2(120 * (1 + rateExp)), `p=${P.getPrice(2027, 12)}`);
check('cena: VI 2028 = poziom z XII 2027', P.getPrice(2028, 6) === P.getPrice(2027, 12));
check('cena: XII 2028 = 120·(1+r)²', P.getPrice(2028, 12) === r2(120 * (1 + rateExp) ** 2), `p=${P.getPrice(2028, 12)}`);

// jawny wpis wygrywa i przesuwa „ostatnią cenę"; w nowym oknie 1 punkt → za mało → cena stała
P.setPrice(2027, 12, 130);
check('cena: jawny wpis wygrywa (XII 2027 = 130)', P.getPrice(2027, 12) === 130);
check('cena: < 3 ceny w oknie → bez założenia (XII 2028 = 130)', P.priceScenario() === null && P.getPrice(2028, 12) === 130);
P.setPrice(2027, 12, null);
check('cena: usunięcie wpisu przywraca scenariusz', P.getPrice(2027, 12) === r2(120 * (1 + rateExp)));

// dłuższe okno → inne tempo (24 mies.: 100 → 120); podmiana P.prices unieważnia pamięć
P.state.priceTrendMonths = 24;
const sc24 = P.priceScenario();
check('cena: okno 24 mies. daje inne tempo niż 12', !!sc24 && sc24.rate > 0 && !near(sc24.rate, rateExp, 1e-6),
      sc24 && `r24=${sc24.rate}, r12=${rateExp}`);
P.prices = { [P.ymKey(2026, 12)]: 120 };
check('cena: nowe P.prices → scenariusz liczony od nowa (1 cena → null)', P.priceScenario() === null);
P.state.priceTrendMonths = 0;

// ---------- wynik ----------
console.log(failed ? `\n${failed} TEST(ÓW) NIE PRZESZŁO` : '\nWSZYSTKIE TESTY PRZESZŁY');
process.exit(failed ? 1 : 0);
