/* =========================================================
   KALKULATOR-ZALICZEK — Moduł 05 (Cena ciepła — scenariusz)

   Numer 05, ale na stronie wyświetlany PRZED Modułem 04 (cena jest
   wejściem doboru zaliczek). Cena ciepła zmienia się skokami (decyzje
   taryfowe), więc przyszłość to ZAŁOŻENIE, nie prognoza z danych:
   select #kz-m05-trend (state.priceTrendMonths) wybiera okno trendu
   jawnych cen — „Bez trendu" (cena stała) albo 12…60 mies. Trend daje
   tylko roczne tempo; cena rośnie od ostatniej faktycznej skokiem
   w każdym grudniu (logika: P.priceScenario / P.getPrice w data.js).

   Wykres (oś X = zakres M01): cena schodkami (poziom na cały miesiąc,
   skok na lewej krawędzi miesiąca, od którego obowiązuje) — ciągła do
   ostatniego jawnego wpisu, przerywana dalej (założenie, lekkie tło +
   kreska „założenie →"), linia trendu na wybranym oknie.
   ========================================================= */
window.KZ = window.KZ || {};
(function(P) {
  'use strict';

  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const COLOR = '#38bdf8';   // cena (akcent modułu — sky)
  const TREND = '#f59e0b';   // linia trendu (amber)

  const absToYM = a => ({ year: Math.floor(a / 12), month: (a % 12) + 1 });
  const ymLabel = a => { const w = absToYM(a); return `${P.MONTHS[w.month - 1].abbr} ${w.year}`; };
  const pctTxt = r => (r >= 0 ? '+' : '−') + P.fmt.pl1(Math.abs(r * 100)) + '%/rok';

  // Ostatni miesiąc z jawną ceną (abs) albo null.
  function lastExplicitAbs() {
    let last = null;
    for (const key in P.prices) {
      const [y, m] = key.split('-').map(Number);
      const a = P.absM(y, m);
      if (last == null || a > last) last = a;
    }
    return last;
  }

  // Krótki opis założenia cenowego — także do nagłówka M04 (pusty, gdy bez trendu).
  P.priceScenarioText = function() {
    const sc = P.priceScenario();
    if (!sc) return '';
    const nextDec = sc.lastAbs % 12 === 11 ? sc.lastAbs + 12 : sc.lastAbs + (11 - sc.lastAbs % 12);
    return `cena ${pctTxt(sc.rate)} od ${ymLabel(nextDec)} (trend ${sc.N} mies.)`;
  };

  function fillTrendSelect() {
    const sel = document.getElementById('kz-m05-trend');
    if (!sel) return;
    const cur = +P.state.priceTrendMonths || 0;
    sel.innerHTML = P.PRICE_TREND_OPTIONS
      .map(n => `<option value="${n}" ${n === cur ? 'selected' : ''}>${n ? n + ' mies.' : 'Bez trendu'}</option>`).join('');
  }

  P.renderM05 = function() {
    fillTrendSelect();
    const svg = document.getElementById('kz-m05-chart');
    const ctx = document.getElementById('kz-m05-ctx');
    const months = P.m01Months();
    const last = lastExplicitAbs();
    const N = +P.state.priceTrendMonths || 0;
    const sc = P.priceScenario();

    // ---- linia kontekstu ----
    if (ctx) {
      if (last == null) ctx.textContent = '— brak cen ciepła (Moduł 01)';
      else {
        const lastP = P.getPrice(absToYM(last).year, absToYM(last).month);
        const base = `— ostatnia cena ${P.fmt.pl2(lastP)} zł/GJ (${ymLabel(last)})`;
        if (!N) ctx.textContent = `${base} · bez trendu: cena stała`;
        else if (!sc) ctx.textContent = `${base} · trend ${N} mies.: za mało cen w oknie — cena stała`;
        else {
          const nextDec = sc.lastAbs % 12 === 11 ? sc.lastAbs + 12 : sc.lastAbs + (11 - sc.lastAbs % 12);
          const nd = absToYM(nextDec);
          ctx.textContent = `${base} · trend ${N} mies.: ${pctTxt(sc.rate)} → od ${ymLabel(nextDec)} ` +
            `${P.fmt.pl2(P.getPrice(nd.year, nd.month))} zł/GJ`;
        }
      }
    }
    if (!svg) return;

    const Nm = months.length;
    const prices = months.map(w => P.getPrice(w.year, w.month));
    const vals = prices.filter(v => v > 0);
    if (!Nm || !vals.length) {
      svg.innerHTML = `<text x="50" y="40">brak cen ciepła — uzupełnij ceny w Module 01</text>`;
      return;
    }

    // oś Y: od „okrągłego" minimum (cena nigdy nie jest bliska 0 — pełna skala spłaszczałaby
    // schodki); krok podziałki z {10,20,25,50,100} tak, by było ≤ 7 przedziałów → okrągłe etykiety
    const tr = sc ? sc.trend : null;
    const lo = Math.min.apply(null, vals) * 0.85, hi = Math.max.apply(null, vals) * 1.08;
    const step = [10, 20, 25, 50, 100].find(s => (hi - lo) / s <= 7) || 100;
    const yMin = Math.max(0, Math.floor(lo / step) * step);
    const yMax = Math.max(yMin + step, Math.ceil(hi / step) * step);
    const fr = P._frame(yMax, Math.round((yMax - yMin) / step), { padL: 56, H: 260, padB: 40, yMin, fmtY: P.fmt.pl0 });
    const slot = fr.cw / Nm;
    const axisY = fr.padT + fr.ch;
    const abs0 = P.absM(months[0].year, months[0].month);
    const xL = i => fr.padL + i * slot;

    // ---- schodki: historia (≤ ostatni jawny wpis) ciągła, założenie przerywane ----
    // Cena obowiązuje CAŁY miesiąc → poziom miesiąca zajmuje cały jego slot, a skok
    // wypada na lewej krawędzi miesiąca, od którego obowiązuje nowa cena.
    const cx = i => xL(i) + slot / 2;
    const seg = { hist: '', fut: '' };
    let prevKind = null, prevY = null;
    months.forEach((w, i) => {
      const p = prices[i];
      if (!(p > 0)) { prevKind = null; return; }
      const kind = (last != null && P.absM(w.year, w.month) > last) ? 'fut' : 'hist';
      const y = fr.y(p).toFixed(2);
      const x0 = xL(i).toFixed(2), x1 = (xL(i) + slot).toFixed(2);
      if (prevKind === null) seg[kind] += `M ${x0} ${y}`;
      else if (kind !== prevKind) seg[kind] += `M ${x0} ${prevY} L ${x0} ${y}`;
      else seg[kind] += ` L ${x0} ${y}`;
      seg[kind] += ` L ${x1} ${y}`;
      prevKind = kind; prevY = y;
    });
    const hist = seg.hist ? `<path d="${seg.hist}" fill="none" stroke="${COLOR}" stroke-width="2.2"/>` : '';
    const fut  = seg.fut  ? `<path d="${seg.fut}" fill="none" stroke="${COLOR}" stroke-width="2.2" stroke-dasharray="5,4"/>` : '';

    // ---- granica faktów: kreska „założenie →" + lekkie tło na prawo ----
    let shade = '', mark = '';
    if (last != null && last >= abs0 && last < abs0 + Nm - 1) {
      const mx = xL(last - abs0 + 1);
      shade = `<rect x="${mx.toFixed(2)}" y="${fr.padT}" width="${(fr.padL + fr.cw - mx).toFixed(2)}" height="${fr.ch.toFixed(2)}" fill="var(--kz-text-3)" opacity="0.06"/>`;
      mark = `<line x1="${mx.toFixed(2)}" y1="${fr.padT}" x2="${mx.toFixed(2)}" y2="${axisY.toFixed(2)}" stroke="var(--kz-text-2)" stroke-width="1" stroke-dasharray="3,3"/>` +
             `<text x="${(mx + 4).toFixed(2)}" y="${(fr.padT + 11).toFixed(2)}" font-size="8.5" fill="var(--kz-text-2)">założenie →</text>`;
    }

    // ---- trend: tło okresu (z których miesięcy liczony), prosta NAD linią ceny,
    //      podpis u góry przy prawej krawędzi okresu (z dala od etykiet cen) ----
    let trendBand = '', trend = '';
    if (tr) {
      const a0 = Math.max(tr.fromAbs, abs0), a1 = Math.min(tr.toAbs, abs0 + Nm - 1);
      if (a1 > a0) {
        const bx0 = xL(a0 - abs0), bx1 = xL(a1 - abs0) + slot;
        trendBand = `<rect x="${bx0.toFixed(2)}" y="${fr.padT}" width="${(bx1 - bx0).toFixed(2)}" height="${fr.ch.toFixed(2)}" fill="${TREND}" opacity="0.09"/>`;
        const pt = a => ({ x: xL(a - abs0) + slot / 2, y: fr.y(tr.a + tr.b * a) });
        const p0 = pt(a0), p1 = pt(a1);
        trend = `<line x1="${p0.x.toFixed(2)}" y1="${p0.y.toFixed(2)}" x2="${p1.x.toFixed(2)}" y2="${p1.y.toFixed(2)}" ` +
                `stroke="${TREND}" stroke-width="3" stroke-linecap="round" stroke-dasharray="8,4"/>` +
                `<text x="${(bx1 - 6).toFixed(2)}" y="${(fr.padT + 11).toFixed(2)}" text-anchor="end" font-size="9.5" font-weight="600" fill="${TREND}" ` +
                `stroke="var(--kz-bg-0)" stroke-width="3" paint-order="stroke">trend ${tr.n} mies.: ${esc(pctTxt(tr.rate))}</text>`;
      }
    }

    // ---- etykiety cen: ostatnia jawna i ostatnia w zakresie (gdy inna); tekst na prawo od
    //      skoku (nad nowym poziomem), a przy prawej krawędzi wykresu — na lewo ----
    const label = (i, txt) => {
      const right = i >= Nm - 4;
      const x = cx(i) + (right ? -3 : 3), y = fr.y(prices[i]) - 7;
      return `<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" text-anchor="${right ? 'end' : 'start'}" font-size="9.5" font-weight="600" ` +
             `fill="var(--kz-text-0)" stroke="var(--kz-bg-0)" stroke-width="3" paint-order="stroke">${txt}</text>`;
    };
    let labels = '';
    const iLast = last != null ? last - abs0 : -1;
    if (iLast >= 0 && iLast < Nm) labels += label(iLast, P.fmt.pl2(prices[iLast]));
    if (Nm - 1 !== iLast && prices[Nm - 1] > 0 && prices[Nm - 1] !== prices[iLast]) labels += label(Nm - 1, P.fmt.pl2(prices[Nm - 1]));

    // ---- najechanie: przezroczysta kolumna na każdy miesiąc (na wierzchu) z podpowiedzią
    //      (natywny <title>) + lekkie podświetlenie (CSS .kz-m05-hit:hover) ----
    let hits = '';
    months.forEach((w, i) => {
      const p = prices[i];
      if (!(p > 0)) return;
      const a = P.absM(w.year, w.month);
      const kind = P.hasExplicitPrice(w.year, w.month) ? 'z raportu/taryfy'
                 : (last != null && a > last) ? (sc ? `założenie: ${pctTxt(sc.rate)} od ostatniej ceny` : 'założenie: cena stała')
                 : 'jak poprzedni miesiąc';
      const inWin = tr && a >= tr.fromAbs && a <= tr.toAbs ? ` · w okresie trendu (${tr.n} mies.)` : '';
      hits += `<rect class="kz-m05-hit" x="${xL(i).toFixed(2)}" y="${fr.padT}" width="${slot.toFixed(2)}" height="${fr.ch.toFixed(2)}" fill="transparent">` +
              `<title>${esc(`${P.MONTHS[w.month - 1].abbr} ${w.year} · ${P.fmt.pl2(p)} zł/GJ · ${kind}${inWin}`)}</title></rect>`;
    });

    svg.innerHTML = `${shade}${trendBand}${fr.grid}${fr.axes}${mark}${hist}${fut}${trend}${labels}${fr.yLabels}${hits}` +
      P._monthAxis(fr, months, slot) +
      `<text x="${fr.padL - 46}" y="${fr.padT - 10}" font-size="9.5" letter-spacing="1.2">[zł/GJ]</text>`;
  };

})(window.KZ);
