/* =========================================================
   KALKULATOR-ZALICZEK — Moduł 02 (Symulacja zużycia)

   Wykres słupkowy dla WYBRANEGO budynku (select w kontrolkach).
   Select #kz-m02-metric wybiera jedną z 9 wielkości P.M02_METRICS
   (zob. config.js): wskaźniki GJ/m² / GJ/m³, zużycia GJ, woda m³,
   koszty zł, cena ciepła zł/GJ, temperatura zewn. °C (może być ≤ 0 —
   oś z yMin, słupki w dół od wyróżnionej linii zera; prognoza „ogona"
   tylko przy metodzie CO 'hdd': temperatura zakładana przez sygnaturę,
   paź–kwi z odwrócenia HDD, IX/V typowa z klimatologii, VI–VIII celowo
   puste — zob. P.tempForecast).
   Oś X = miesiące (zakres M01), jeden słupek na miesiąc.
   Miesiące prognozowane (pusty „ogon" po ostatnim miesiącu z danymi)
   rysowane są jaśniej i z przerywanym obrysem (+ kreska „prognoza →").

   Sposób prognozy wybierany osobno per medium (zob. estimate.js):
     • CO  — #kz-m02-method-co  (state.m02Method: 'trend' = po
             analogicznych miesiącach, 'hdd' = sygnatura energetyczna
             E = a + b·HDD + c·t; przy 'hdd' aktywne są też selecty
             miasta klimatologii #kz-m02-city i percentyla surowości
             zimy #kz-m02-hdd-p, a linia kontekstu pokazuje
             diagnostykę dopasowania: a/b/c, R², liczbę miesięcy, oraz
             parametry modelu miesięcy skrajnych IX/V: E = a + b·T)
     • CWU — #kz-m02-method-cwu (state.cwuBasis: 'intensity' =
             trend(GJ/m³) × trend(m³), 'gj' = trend wprost na GJ)
   ========================================================= */
window.KZ = window.KZ || {};
(function(P) {
  'use strict';

  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const COLOR = '#f59e0b';   // jeden kolor serii — naraz widać tylko jeden budynek (akcent modułu)
  const TREND = '#b45309';   // linia prognozy (ciemniejszy amber) — widoczna na hover

  // Ustal aktywny budynek M02 (własny wybór); domyślnie pierwsza kolumna.
  function resolveBuilding() {
    const cols = P.m01ColBuildings();
    let b = P.state.m02Building;
    if (!b || !cols.includes(b)) b = cols.length ? cols[0] : null;
    P.state.m02Building = b;
    return b;
  }

  function fillBuildingSelect() {
    const sel = document.getElementById('kz-m02-building');
    if (!sel) return;
    const cols = P.m01ColBuildings();
    const cur = P.state.m02Building;
    sel.innerHTML = cols.length
      ? cols.map(b => `<option value="${esc(b)}" ${b === cur ? 'selected' : ''}>${esc(b)}</option>`).join('')
      : `<option value="">— brak —</option>`;
  }

  P.renderM02 = function() {
    const metric = P.m02Metric(P.state.m02Metric);
    const b = resolveBuilding();

    // select metryki + select budynku + kontekst
    const sel = document.getElementById('kz-m02-metric');
    if (sel && sel.value !== metric.id) sel.value = metric.id;
    fillBuildingSelect();

    // Sposoby prognozy to globalne ustawienia (wpływają na koszt i dobór zaliczek
    // w M04, niezależnie od tego, co pokazuje wykres M02) — zawsze aktywne.
    const methodCO = document.getElementById('kz-m02-method-co');
    if (methodCO) methodCO.value = P.state.m02Method;
    const methodCWU = document.getElementById('kz-m02-method-cwu');
    if (methodCWU) methodCWU.value = P.state.cwuBasis;
    fillHddControls();

    const all = P.metricMatrix(metric);
    const series = all.series.find(s => s.building === b) || null;
    drawBars(all.months, series, metric);

    const ctx = document.getElementById('kz-m02-ctx');
    if (ctx) ctx.textContent = (b ? `— ${b} · ${metric.label} [${metric.unit}]` : '— brak budynku') + signatureInfo(b);
  };

  // Selecty parametrów sygnatury HDD: miasto (opcje z P.CLIMATE — dodanie miasta
  // nie wymaga edycji HTML) i percentyl surowości zimy; wygaszone poza metodą 'hdd'.
  function fillHddControls() {
    const active = P.state.m02Method === 'hdd';
    const city = document.getElementById('kz-m02-city');
    if (city) {
      const ids = Object.keys(P.CLIMATE || {});
      if (!ids.includes(P.state.hddCity) && ids.length) P.state.hddCity = ids[0];
      city.innerHTML = ids.length
        ? ids.map(id => `<option value="${esc(id)}" ${id === P.state.hddCity ? 'selected' : ''}>${esc(P.CLIMATE[id].name)}</option>`).join('')
        : `<option value="">— brak klimatologii —</option>`;
      city.disabled = !active;
    }
    const pSel = document.getElementById('kz-m02-hdd-p');
    if (pSel) { pSel.value = String(P.state.m02HddP); pSel.disabled = !active; }
  }

  // Diagnostyka dopasowania sygnatury w linii kontekstu (tylko przy metodzie 'hdd').
  function signatureInfo(b) {
    if (P.state.m02Method !== 'hdd' || !b) return '';
    const fit = P.fitSignature(b);
    if (!fit) return ' · sygnatura HDD: za mało danych (prognoza CO trendem)' + shoulderInfo(b);
    const c = fit.c !== 0 ? `, c=${P.fmt.pl1(fit.c)} GJ/sezon` : '';
    return ` · sygnatura HDD: a=${P.fmt.pl1(fit.a)} GJ, b=${P.fmt.pl3(fit.b)} GJ/°D${c}, R²=${P.fmt.pl2(fit.r2)}, ${fit.n} mies./${fit.nSeasons} sez.` +
      shoulderInfo(b);
  }

  // Model miesięcy skrajnych (IX/V): E = a + b·T albo — przy krótkiej historii — średnia lat.
  function shoulderInfo(b) {
    const parts = [[9, 'IX'], [5, 'V']].map(([m, lbl]) => {
      const f = P.fitShoulder(b, m);
      if (!f) return null;
      return f.a != null
        ? `${lbl}: a=${P.fmt.pl1(f.a)} GJ, b=${P.fmt.pl1(f.b)} GJ/°C, ${f.n} lat`
        : `${lbl}: średnia ${f.nMean} lat`;
    }).filter(Boolean);
    return parts.length ? ' · ' + parts.join(' · ') : '';
  }

  function drawBars(months, series, metric) {
    const svg = document.getElementById('kz-m02-chart');
    if (!svg) return;
    const N = months.length;
    // temperatura może być ujemna lub 0 → oś Y z yMin < 0 i słupki w dół od zera
    const isTemp = metric.field === 'temp';
    const vals = series ? series.cells.filter(c => c.status !== 'none').map(c => c.value) : [];
    const peak   = vals.reduce((m, v) => Math.max(m, v), 0);
    const valley = vals.reduce((m, v) => Math.min(m, v), 0);

    if (!series || N === 0 || (peak <= 0 && valley >= 0)) {
      svg.innerHTML = `<text x="50" y="40">brak danych — uzupełnij dane w Module 01</text>`;
      return;
    }

    // wskaźniki intensywności (GJ/m², GJ/m³) są małe → 3 miejsca po przecinku;
    // temperatura → 1 miejsce; reszta 2
    const fmtV = metric.field === 'intensity' ? P.fmt.pl3 : isTemp ? P.fmt.pl1 : P.fmt.pl2;

    const yMax = peak   > 0 ? P._niceMax(peak, 1.12)    : 0;
    const yMin = valley < 0 ? -P._niceMax(-valley, 1.12) : 0;
    const fr = P._frame(yMax, 5, { padL: 56, fmtY: fmtV, H: 270, padB: 40, yMin });
    const slot = fr.cw / N;
    const gpad = Math.min(slot * 0.18, 10);
    const bw   = slot - 2 * gpad;
    const y0   = fr.y(0);
    const axisY = fr.padT + fr.ch;
    // wyróżniona linia zera, gdy oś schodzi poniżej (temperatury ujemne)
    const zero = yMin < 0
      ? `<line x1="${fr.padL}" y1="${y0.toFixed(2)}" x2="${(fr.W - fr.padR).toFixed(2)}" y2="${y0.toFixed(2)}" stroke="var(--kz-border-strong)" stroke-width="1"/>`
      : '';

    // pionowa linia „prognoza →" + lekkie tło na prawo (miesiące prognozowane „ogona")
    const fi = series.cells.findIndex(c => c.status === 'forecast');
    let shade = '', fmark = '';
    if (fi >= 0) {
      const mx = fr.padL + fi * slot;
      const w = fr.padL + fr.cw - mx;
      shade = `<rect x="${mx.toFixed(2)}" y="${fr.padT}" width="${w.toFixed(2)}" height="${fr.ch.toFixed(2)}" fill="var(--kz-text-3)" opacity="0.06"/>`;
      fmark = `<line x1="${mx.toFixed(2)}" y1="${fr.padT}" x2="${mx.toFixed(2)}" y2="${(fr.padT + fr.ch).toFixed(2)}" stroke="var(--kz-text-2)" stroke-width="1" stroke-dasharray="3,3"/>` +
              `<text x="${(mx + 4).toFixed(2)}" y="${(fr.padT + 11).toFixed(2)}" font-size="8.5" fill="var(--kz-text-2)">prognoza →</text>`;
    }

    let bars = '', mLabels = '', yLabels2 = '';

    // słupki + etykieta miesiąca pod kolumną (przy długim zakresie co 2./3./… miesiąc,
    // zob. P._monthLabelStep); wartość nad słupkiem na hover
    const lstep = P._monthLabelStep(slot);
    months.forEach((w, i) => {
      const gx = fr.padL + i * slot;
      const cx = gx + slot / 2;
      if ((w.month - 1) % lstep === 0)
        mLabels += `<text x="${cx.toFixed(2)}" y="${(axisY + 12).toFixed(2)}" text-anchor="middle" font-size="8">${w.month}</text>`;

      const c = series.cells[i];
      if (c.status === 'none' || (!isTemp && c.value <= 0)) return;
      const bx = gx + gpad;
      const yv = fr.y(c.value);
      const by = Math.min(yv, y0);                 // słupek ujemny rośnie w dół od linii zera
      const bh = Math.max(0.5, Math.abs(yv - y0));
      const fcast = c.status === 'forecast';
      const vy = c.value < 0
        ? Math.min(by + bh + 11, fr.padT + fr.ch - 3)   // etykieta pod ujemnym słupkiem
        : Math.max(by - 5, fr.padT + 9);
      const title = `${P.MONTHS[w.month - 1].abbr} ${w.year} · ${fmtV(c.value)} ${metric.unit}${fcast ? ' (prognoza)' : ''}`;
      bars +=
        `<g class="kz-bar" data-month="${w.month}">` +
          `<rect x="${bx.toFixed(2)}" y="${by.toFixed(2)}" width="${Math.max(0.5, bw).toFixed(2)}" height="${bh.toFixed(2)}" ` +
            `fill="${COLOR}" opacity="${fcast ? 0.34 : 0.92}" ` +
            (fcast ? `stroke="${COLOR}" stroke-width="1" stroke-dasharray="2,1.5" ` : '') +
            `><title>${esc(title)}</title></rect>` +
          `<text class="kz-bar-val" data-month="${w.month}" x="${cx.toFixed(2)}" y="${vy.toFixed(2)}" text-anchor="middle" font-size="9" ` +
            `font-weight="600" fill="var(--kz-text-0)" stroke="var(--kz-bg-0)" stroke-width="3" paint-order="stroke">` +
            `${fmtV(c.value)}</text>` +
        `</g>`;
    });

    // linie prognozy per miesiąc kalendarzowy (trend po analogicznych miesiącach);
    // domyślnie ukryte, pokazywane po najechaniu na słupek tego miesiąca (zob. app.js)
    let trends = '';
    [...new Set(months.map(w => w.month))].forEach(M => {
      const pts = [];
      months.forEach((w, i) => {
        if (w.month !== M) return;
        const v = P.metricTrendValue(metric, series.building, M, w.year);
        if (v == null || (!isTemp && v <= 0)) return;
        pts.push({ x: fr.padL + i * slot + slot / 2, y: fr.y(v) });
      });
      if (pts.length < 2) return;
      const d = pts.map((p, k) => `${k ? 'L' : 'M'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ');
      const dots = pts.map(p => `<circle cx="${p.x.toFixed(2)}" cy="${p.y.toFixed(2)}" r="2.6" fill="${TREND}"/>`).join('');
      trends += `<g class="kz-trend" data-month="${M}" style="display:none">` +
        `<path d="${d}" fill="none" stroke="${TREND}" stroke-width="2" stroke-dasharray="4,3"/>${dots}</g>`;
    });

    // rok — jedna etykieta niżej, grupująca ciąg miesięcy tego samego roku
    let s = 0;
    while (s < N) {
      let e = s;
      while (e + 1 < N && months[e + 1].year === months[s].year) e++;
      const xL = fr.padL + s * slot + 3;
      const xR = fr.padL + (e + 1) * slot - 3;
      const cx = (xL + xR) / 2;
      yLabels2 +=
        `<line x1="${xL.toFixed(2)}" y1="${(axisY + 19).toFixed(2)}" x2="${xR.toFixed(2)}" y2="${(axisY + 19).toFixed(2)}" stroke="var(--kz-border)" stroke-width="1"/>` +
        `<text x="${cx.toFixed(2)}" y="${(axisY + 31).toFixed(2)}" text-anchor="middle" font-size="9.5" fill="var(--kz-text-1)">${months[s].year}</text>`;
      s = e + 1;
    }

    svg.innerHTML = `${shade}${fr.grid}${fr.axes}${zero}${fmark}${bars}${trends}${fr.yLabels}${mLabels}${yLabels2}` +
      `<text x="${fr.padL - 46}" y="${fr.padT - 10}" font-size="9.5" letter-spacing="1.2">[${metric.unit}]</text>`;
  }

})(window.KZ);
