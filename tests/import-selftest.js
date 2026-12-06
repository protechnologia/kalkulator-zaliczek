'use strict';
/*
 * Samotest importera (import/build-import.js) — przeliczanie formuł z raportów xlsx.
 *   node tests/import-selftest.js        (exit code ≠ 0 przy porażce)
 *
 * Tło: xlsx przechowuje obok formuły jej OSTATNI ZAPISANY wynik. Excel przelicza przy otwarciu,
 * importer czytał zapisany wynik — w raporcie XI 2026 (EA3/N02, BZ-1) był nieaktualny
 * (−15298,66 zamiast 122,21 GJ CO). Importer przelicza więc formuły sam (recalc/cellNum).
 * Testy na sztucznym arkuszu (parseCells), bez plików raportów.
 */
const B = require('../import/build-import.js');
let n = 0, fails = 0;
const ok = (cond, msg) => { n++; if (cond) console.log('PASS  ' + msg); else { fails++; console.log('FAIL  ' + msg); } };
const near = (a, b, eps = 1e-6) => a !== null && a !== undefined && Math.abs(a - b) <= eps;
const cell = (ref, v, f) => f ? `<c r="${ref}"><f>${f}</f><v>${v}</v></c>` : `<c r="${ref}"><v>${v}</v></c>`;
const sheet = cs => `<worksheet><sheetData><row>${cs.join('')}</row></sheetData></worksheet>`;

// 1. Przypadek BZ-1 XI 2026: stan końcowy LC1 wpisany, zapisane wyniki jak przy pustym stanie
const bz = B.parseCells(sheet([
  cell('G24', 15267.24), cell('G25', 15420.87), cell('G26', -15267.24, 'G25-G24'),
  cell('G28', 4833.177), cell('G29', 4864.595), cell('G30', 31.418, 'G29-G28'),
  cell('G32', 10434.063, 'G24-G28'), cell('G33', -4864.595, 'G25-G29'), cell('G34', -15298.658, 'G33-G32'),
]), []);
ok(near(B.recalc(bz, 'G26'), 153.63), 'BZ-1: Różnica LC1 przeliczona = 153,63 (zapisane −15267,24)');
ok(near(B.meterDiff(bz, 32, 'G'), -15298.658), 'BZ-1: zapisany wynik CO (stare zachowanie) = −15298,66');
const diffs = [];
const cn = r => B.cellNum(bz, r, (cached, calc) => diffs.push([r, cached, calc]));
ok(near(B.meterDiff(bz, 32, 'G', cn), 122.212), 'BZ-1: CO przez łańcuch formuł (G34 = G33−G32 = …) = 122,212');
ok(diffs.length === 1 && diffs[0][0] === 'G34' && diffs[0][1] === -15298.658, 'BZ-1: onDiff zgłasza rozjazd zapisany ≠ przeliczony (G34)');
ok(near(B.meterDiff(bz, 28, 'G', cn), 31.418), 'BZ-1: CWU (zapisane zgodne) = 31,418');
ok(!Object.keys(bz).includes('_f'), 'formuły (_f) niewidoczne dla for…in / Object.keys (kotwice iterują po komórkach)');

// 2. Formuła współdzielona: H26 ma tylko si= → rozwinięta z G26 z przesunięciem kolumny
const sh = B.parseCells(`<worksheet><sheetData><row>` +
  cell('G24', 10) + cell('G25', 12) + `<c r="G26"><f t="shared" ref="G26:H26" si="0">G25-G24</f><v>2</v></c>` +
  cell('H24', 10) + cell('H25', 13) + `<c r="H26"><f t="shared" si="0"/><v>999</v></c>` +
  `</row></sheetData></worksheet>`, []);
ok(near(B.recalc(sh, 'H26'), 3), 'formuła współdzielona: H26 = H25−H24 = 3 (zapisane 999)');

// 3. Warianty formuł spotykane w raportach
const v = B.parseCells(sheet([
  cell('G23', 1), cell('G24', 10), cell('G25', 8), cell('H25', 20),
  cell('G40', 0, 'MAX(0,G25-G24-G23)'), cell('H40', 0, 'MAX(0,H25-G24-G23)'),
  cell('G41', 0, '116.43*0.83'), cell('G42', 0, '18.825/28.5*31'),
  cell('G43', 0, 'IF(H25>G24,ROUND(H25-G24-0.25,1),0)'), cell('G44', 0, '$H$25-G24'),
  cell('G45', 0, 'G99+5'), cell('G46', 0, 'SUM(G23:G25)'),
]), []);
ok(near(B.recalc(v, 'G40'), 0), 'MAX(0,R-R-R) przy ujemnym wyniku = 0');
ok(near(B.recalc(v, 'H40'), 9), 'MAX(0,R-R-R) = 9');
ok(near(B.recalc(v, 'G41'), 96.6369), 'szacunek autora 116.43*0.83');
ok(near(B.recalc(v, 'G42'), 18.825 / 28.5 * 31), 'szacunek autora 18.825/28.5*31');
ok(near(B.recalc(v, 'G43'), 9.8), 'IF + ROUND (połówka od zera, jak Excel): ROUND(9,75;1) = 9,8');
ok(near(B.recalc(v, 'G44'), 10), 'odwołania bezwzględne $H$25');
ok(near(B.recalc(v, 'G45'), 5), 'pusta komórka = 0');
ok(near(B.recalc(v, 'G46'), 19), 'SUM na zakresie');

// 4. Nieprzeliczalne → null → zostaje zapisany wynik (jak przed poprawką)
const t = B.parseCells(`<worksheet><sheetData><row>` +
  `<c r="G24" t="s"><v>0</v></c>` + cell('G25', 15) + cell('G26', 7, 'G25-G24') +
  cell('G27', 4, 'VLOOKUP(G25,A1:B9,2)') + cell('G28', 3) +
  `</row></sheetData></worksheet>`, ['legalizacja']);
ok(B.recalc(t, 'G26') === null && B.cellNum(t, 'G26') === 7, 'odwołanie do tekstu → zapisany wynik (7)');
ok(B.recalc(t, 'G27') === null && B.cellNum(t, 'G27') === 4, 'nieobsługiwana funkcja → zapisany wynik (4)');
ok(B.recalc(t, 'G28') === null && B.cellNum(t, 'G28') === 3, 'komórka bez formuły → jej wartość');

console.log(`\n${fails ? 'PORAŻKI: ' + fails + ' z ' + n : 'WSZYSTKIE TESTY PRZESZŁY (' + n + ')'}`);
process.exit(fails ? 1 : 0);
