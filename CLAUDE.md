# CLAUDE.md

Wskazówki dla Claude Code przy pracy nad tym repo. Pełny opis domeny i algorytmu jest w [README.md](README.md) — tu skupiamy się na tym, co krytyczne przy edycji kodu.

## Czym jest projekt

Kalkulator miesięcznych zaliczek na CO (centralne ogrzewanie) i CWU (ciepła woda
użytkowa) dla budynków spółdzielni mieszkaniowej. Czysty HTML/CSS/JS, **bez
serwera i bez frameworka**, uruchamiany bezpośrednio z `file://`.

## Uruchomienie i testowanie

- Otwórz [kalkulator-zaliczek.v1.3.html](kalkulator-zaliczek.v1.3.html) w przeglądarce — to wszystko. Brak buildu, brak `npm`, brak dependencji.
- Foldery `css/` i `js/` muszą leżeć obok pliku HTML.
- Brak lintera — weryfikacja UI jest ręczna w przeglądarce (DevTools console).
- **Samotest** (Node, bez frameworka): `node tests/hdd-selftest.js` — ładuje
  produkcyjne pliki JS przez shim `window` i sprawdza silnik sygnatury HDD
  (fit OLS, kwantyl, sanity klimatologii, ścieżka end-to-end przez `P.forecastGJ`)
  na wartościach kontrolnych. Exit code ≠ 0 przy porażce. Node służy TYLKO do
  testów i narzędzi w `tools/` (klimatologia, raport zbiorczy) — aplikacja nadal działa bez niego.
- **Samotest importera:** `node tests/import-selftest.js` — przeliczanie formuł z raportów xlsx
  (`recalc`/`cellNum` w [import/build-import.js](import/build-import.js)); tło w sekcji „Pułapki".
- **Raport zbiorczy dla SM:** `node tools/raport-zbiorczy.js` → `export/` (zob. sekcja
  „Raport dla SM").
- **Backtest prognozy CO** (raport, nie test — zależy od danych):
  `node tests/backtest-co.js [katalog z import-*.json]` — „rolling origin" na
  plikach importu: decyzja w czerwcu (prognoza VI–XII) i w grudniu (prognoza
  I–XII kolejnego roku), pogoda faktyczna / P50 / P80, porównanie modelu IX/V
  z dawnym trendem. Powtórzyć, gdy przybędzie danych (np. po kolejnym sezonie).

## Twarde ograniczenia architektury (NIE łamać)

1. **Żadnych ES modules** — Chrome blokuje `import`/`export` na `file://`. Każdy
   plik JS to IIFE `(function(P){ 'use strict'; ... })(window.KZ);` rozszerzające
   wspólny namespace `window.KZ`.
2. **Sztywna kolejność ładowania skryptów** (zob. koniec pliku HTML):
   `config → climate → data → estimate → persist → vendor/exceljs → xlsx → render → render.m01..m05 → app`.
   Nowy plik JS musi dostać `<script>` we właściwym miejscu tej kolejności.
3. **Żadnych zewnętrznych bibliotek JS** — z **jednym wyjątkiem**: raport XLSX
   ([js/kz.xlsx.js](js/kz.xlsx.js)) używa zvendorowanej lokalnie kopii
   `vendor/exceljs.min.js` (ExcelJS 4.4.0, Apache-2.0; bundle UMD ładowany zwykłym
   `<script>`, wystawia global `window.ExcelJS`). To NIE łamie sensu zasady —
   biblioteka leży na dysku, działa z `file://`, bez CDN/fetch (zob. pkt 4).
   Wykresy nadal to ręcznie generowany SVG (zob. helpery `P._frame`,
   `P._smoothPath`, `P._niceMax` w [js/kz.render.js](js/kz.render.js)). Druga
   zewnętrzna zależność to font z Google Fonts (kosmetyka).
4. **Bez `cdn`/fetch w runtime** — całość działa offline z dysku (ExcelJS jest
   lokalną kopią, nie pobieraniem w locie).

## Mapa plików

| Plik | Rola |
|------|------|
| [js/kz.config.js](js/kz.config.js) | Namespace `KZ`, stałe (`MONTHS`, `MEDIA`), `P.state` — jedyne źródło prawdy UI |
| [js/kz.climate.js](js/kz.climate.js) | `P.CLIMATE` — klimatologia HDD per miasto (**plik GENEROWANY** przez `tools/hdd-climate.js`, nie edytować ręcznie; commitowany do repo) |
| [js/kz.data.js](js/kz.data.js) | Magazyny `records`/`prices`/`temps`/`advances`/`areas` + CRUD, klucze, `periodWindow`, `isPast` |
| [js/kz.estimate.js](js/kz.estimate.js) | Prognoza zużycia (trend liniowy + sygnatura energetyczna HDD dla CO), `simulate()` (dobór zaliczek na zakresie M01: ustalone z M03 + dobrany „ogon"), `metricMatrix(metric)` (wielkość + prognoza „ogona" dla M02) |
| [js/kz.persist.js](js/kz.persist.js) | Eksport/import JSON + best-effort autosave w `localStorage` |
| [js/kz.xlsx.js](js/kz.xlsx.js) | Raport XLSX (`P.exportXLSX`/`P.buildXLSX`): 2 arkusze „Zaliczki CO/CWU", wiersze = budynki, kolumny = miesiące (od początku trwającego okresu rozliczeniowego) ze **stawkami** zaliczek (CO [zł/m²], CWU [zł/m³]). Jedyny konsument `window.ExcelJS` |
| `vendor/exceljs.min.js` | Zvendorowana lokalnie kopia ExcelJS 4.4.0 (Apache-2.0, bundle UMD → global `window.ExcelJS`). Jedyna biblioteka JS w projekcie; ładowana przed `kz.xlsx.js` |
| [js/kz.render.js](js/kz.render.js) | Wspólne helpery: formatery `P.fmt`, szkielet wykresów SVG (`_frame` przyjmuje `opts.fmtY` i `opts.yMin` — oś z wartościami ujemnymi, np. temperatura), `_monthLabelStep(slot)` — co który miesiąc podpisać na osi X (M02/M04/M05; przy długim zakresie co 2./3./… miesiąc), `_monthAxis(fr, months, slot)` — oś X miesięcy z latami (M04, M05) |
| [js/kz.render.m01..m05.js](js/) | Render poszczególnych modułów (01 dane, 02 zużycie — 9 wielkości, 03 macierz stawek zaliczek, 04 dobór zaliczek — select widoku: zebrane zaliczki / stawki / koszt vs zaliczki, każdy per medium CO/CWU, 05 cena ciepła — scenariusz; **05 wyświetlany przed 04**) |
| [js/kz.app.js](js/kz.app.js) | Orkiestracja: `P.update()`, `init()`, wszystkie listenery (ładowany OSTATNI) |
| `css/kz.tokens / kz.layout / kz.components` | Tokeny (zmienne), layout, komponenty (jasny motyw) |
| [tools/hdd-climate.js](tools/hdd-climate.js) | Generator `js/kz.climate.js` (Node, uruchamiany ręcznie przez dewelopera — NIE jest częścią aplikacji) |
| [tools/raport-zbiorczy.js](tools/raport-zbiorczy.js) | Raport dla SM: wszystkie grupy z `import/import-*.json` w jednym XLSX (arkusz „Podsumowanie" + arkusz na grupę z `P.buildXLSX()`); Node, uruchamiany ręcznie |
| `export/` | Wysłane do SM raporty zbiorcze (`zaliczki_wszystkie_grupy_RRRR-MM-DD.xlsx`) — commitowane, do wglądu w kolejnych miesiącach |
| [tests/hdd-selftest.js](tests/hdd-selftest.js) | Samotest silnika sygnatury HDD i modelu IX/V (Node, bez frameworka) |
| [tests/import-selftest.js](tests/import-selftest.js) | Samotest importera: przeliczanie formuł z raportów xlsx (Node, bez frameworka) |
| [tests/backtest-co.js](tests/backtest-co.js) | Backtest prognozy CO na plikach importu (raport „rolling origin"; nie jest częścią samotestu) |

## Przepływ danych

- Każda zmiana w UI woła **`P.update()`** (lub `P.requestUpdate()` — debounce przez `requestAnimationFrame`), które przelicza `simulate()` i renderuje wszystkie moduły.
- `P.state` trzyma **tylko ustawienia UI**. Dane domenowe są w osobnych magazynach (`P.records`, `P.prices`, `P.temps`, `P.advances`, `P.areas`), żeby łatwo je serializować do JSON.
- Listenery podpięte przez **delegację zdarzeń** na stabilnych kontenerach (np. `#kz-m01-matrix`), bo tabele są przerysowywane przez `innerHTML`. Dodając edytowalne pola, trzymaj się wzorca `data-*` + delegacja (zob. [js/kz.app.js](js/kz.app.js)).
- **Focus podczas edycji:** przerysowanie kontenera przez `innerHTML` gubi focus w polu. Dlatego edycja komórek M01 woła `requestSimRefresh()` (renderuje tylko M02 + M04, NIE macierze — M03 ze stawkami nie zależy od danych M01), a edycja stawek w M03 odświeża tylko M04 (`P.renderM04(P.simulate())`), bez przebudowy macierzy M03. Pełne `P.update()` (przebudowa macierzy) tylko przy zmianie struktury: dodanie/usunięcie budynku lub miesiąca.

## Moduł 01 — macierz danych

M01 to **macierz**: wiersze = miesiące (w dół), kolumny = budynki (w bok). Jest medium-agnostyczna — w każdej komórce trzy pola: GJ‑CO, GJ‑CWU, m³ wody; powierzchnia [m²] jest jedna na budynek (nagłówek kolumny). Przyciski rozszerzają zakres: miesiąc wcześniej/później, budynek z lewej/prawej. Kontener `.kz-matrix-wrap` przewija się (sticky nagłówek i pierwsza kolumna).

Pod spodem nadal żyje model `records[]`: komórka mapuje się na rekord CO (`gj`=GJ‑CO, `qty`=powierzchnia) i rekord CWU (`gj`=GJ‑CWU, `qty`=woda). Powierzchnia trzymana w `P.areas[building]` i synchronizowana z `qty` rekordów CO (zob. `P.setArea`). Jawny układ kolumn/wierszy żyje w `state.m01Cols` / `m01From` / `m01To`, leniwie zasiewany z danych przez `P.m01EnsureLayout()`. Dzięki temu Moduły 02–04 i estymacja działają bez zmian.

**Cena ciepła** (jedna na miesiąc, klucz `"RRRR-MM"` w `P.prices`) ma regułę **carry-forward**: `P.getPrice(y,m)` przy braku jawnego wpisu zwraca najbliższą dostępną wartość **wcześniejszą** (gdy nic wcześniej nie ma → 0). `P.hasExplicitPrice` odróżnia wpis jawny od odziedziczonego — input w M01 pokazuje pusto dla dziedziczonych komórek, a odziedziczoną cenę podpowiada w `placeholder`. Miesiące **po ostatnim jawnym wpisie** dostają dodatkowo założenie z Modułu 05 (skok co grudzień o tempo trendu — zob. niżej); przy „Bez trendu" działa sam carry-forward.

**Temperatura zewnętrzna** (jedna na miesiąc, klucz `"RRRR-MM"` w `P.temps`, pole obok ceny w pierwszej kolumnie M01) to **pomiar, nie taryfa**: BEZ carry-forward (`P.getTemp` zwraca `null` przy braku wpisu), 0 i wartości ujemne są poprawne. Wchodzi do wykresu M02 (metryka `temp`) oraz do **sygnatury energetycznej HDD** i modelu miesięcy skrajnych IX/V (przy prognozie CO `'hdd'`: temperatury historyczne uczą model, a jawna temperatura przyszłego miesiąca nadpisuje klimatologię) — wtedy pośrednio wpływa też na koszt i dobór zaliczek w M04.

## Moduł 02 — zużycie (9 wielkości)

Wykres słupkowy dla **jednego budynku** (własny select `state.m02Building`) po zakresie miesięcy M01. Jeden select (`#kz-m02-metric`, stan `state.m02Metric`) wybiera jedną z 9 wielkości zdefiniowanych w `P.M02_METRICS` ([js/kz.config.js](js/kz.config.js)): CO‑wskaźnik [GJ/m²], CO‑zużycie [GJ], **CO‑koszt [zł]**, CWU‑wskaźnik [GJ/m³], CWU‑zużycie [GJ], CWU‑woda [m³], **CWU‑koszt [zł]**, **Cena ciepła [zł/GJ]**, **Temperatura zewn. [°C]**. Każda metryka ma `{ medium, field, label, unit }`, gdzie `field` to `'intensity'` (GJ/dzielnik), `'gj'`, `'qty'`, `'cost'` (GJ × cena), `'price'` (cena ciepła — wartość globalna z `P.prices`, niezależna od budynku/zużycia) lub `'temp'` (temperatura — wartość globalna z `P.temps`; może być ≤ 0, więc wykres używa `opts.yMin` w `P._frame`, rysuje słupki w dół od wyróżnionej linii zera; prognoza „ogona" **tylko przy metodzie CO `'hdd'`**: `P.tempForecast` odwraca aproksymację HDD — `T = tBase − HDD/dni` — i pokazuje temperaturę zakładaną przez sygnaturę, paź–kwi; dla IX/V typową temperaturę z klimatologii (`shoulderTemp`, model miesięcy skrajnych); VI–VIII i luki w historii zostają **celowo puste**, bo fallback trendem nie zakłada żadnej temperatury). Oś X = miesiące, jeden słupek na miesiąc, jeden kolor serii (`COLOR`), bez legendy.

**Sposób prognozy** wybierany **osobno per medium** (dwa selecty): **CO** (`#kz-m02-method-co`, stan `state.m02Method`) ma dwie pozycje: `'trend'` — „Trend per miesiąc (GJ)" (domyślnie) i `'hdd'` — „Sygnatura energetyczna (HDD)" (zob. niżej). **CWU** (`#kz-m02-method-cwu`, stan `state.cwuBasis`) ma dwie: `'intensity'` = „Trend per miesiąc (GJ/m³ i m³)" → `forecastGJ = trend(GJ/m³) × trend(m³)` (domyślnie; zob. `forecastIntensity` w [js/kz.estimate.js](js/kz.estimate.js)), `'gj'` = „Trend per miesiąc (GJ i m³)" → trend wprost na GJ. Oba sposoby to **globalne ustawienia** — zawsze aktywne (nie blokujemy ich przy „cudzej" metryce). **Wpływają na M04** (przestawiają `P.forecastGJ` → koszt i dobór zaliczek), dlatego listenery w app.js wołają pełne `P.update()`, nie sam `renderM02` (dotyczy też miasta i percentyla HDD). Stary plik JSON bez nowych kluczy stanu → `Object.assign` zachowuje domyślne wartości.

### Sygnatura energetyczna CO (`m02Method: 'hdd'`)

Model `E_m = a + b·HDD_m + c·t` (a — baza [GJ], b — czułość pogodowa [GJ/stopniodzień], c — trend międzysezonowy [GJ/sezon], t — numer sezonu), dopasowywany **jedną wspólną regresją OLS** (równania normalne + eliminacja Gaussa, `P._signatureFit`) na wszystkich miesiącach grzewczych budynku — NIE per miesiąc kalendarzowy. Wszystko liczone **po miesiącach**: `HDD_m = max(0, 15 − T_śr_mies) × liczba_dni` — tą samą aproksymacją, którą wygenerowano klimatologię, więc błąd przybliżenia znosi się między uczeniem a prognozą. Sezon grzewczy = **paź–kwi** (id = rok października); IX/V mają własny model (niżej), VI–VIII oraz każdy przypadek braku warunków → **cichy fallback na trend per miesiąc**.

**Sezon grzewczy NIE ogranicza prognozy ani zaliczek do paź–kwi.** Realne dane mają duże zużycie CO także we wrześniu (rozruch ogrzewania, w sumie wszystkich budynków od ~100 GJ w ciepłym IX 2023 do ~2 900 GJ w chłodnym IX 2022) i w maju (wygaszanie), a śladowe latem (straty, cyrkulacja). Ich koszt normalnie wchodzi do `simulate()` i doboru stawek w M04. Z **uczenia** sygnatury maj–wrz jest wykluczony celowo: średnia miesiąca zwykle > 15 °C, więc HDD≈0 i psułyby regresję — mimo że zużycie IX/V wyraźnie zależy od temperatury (w chłodne dni się grzeje).

**Miesiące skrajne IX/V** (`SHOULDER_MONTHS` w [js/kz.estimate.js](js/kz.estimate.js), tylko przy `'hdd'`): własny prosty model **per budynek i osobno dla IX i V**: `E = a + b·T_śr_mies` (b < 0; `P.fitShoulder`, ta sama OLS `P._signatureFit` z temperaturą zamiast HDD). Bez trendu międzysezonowego (≈7 punktów na budynek — trzeci parametr to przetrenowanie). Temperatura prognozy: jawna z `P.temps`, inaczej **typowa** z klimatologii (`city.shoulderTemp`) — **bez percentyla**: zapas P80 żyje w sumie sezonowej zimy, osobny zapas dla IX/V sumowałby się z nim. Prognoza ≥ minimum historii miesiąca (prosta ekstrapolowana na bardzo ciepły miesiąc dałaby 0). Przy < 4 punktach z temperaturą → średnia z ostatnich 5 lat (NIE trend — trend brał dwa ciepłe wrześnie z rzędu za trwały spadek: w czerwcu 2026 prognozował IX ≈ 670 GJ, było ≈ 2 000). Diagnostyka w nagłówku M02 (`shoulderInfo()`). Uzasadnienie i pomiar: `tests/backtest-co.js` (decyzja czerwcowa przy znanej pogodzie: |błąd| sumy 5,7% → 2,9%). Rozważane i **odrzucone** w backteście: osobne parametry dla każdego miesiąca (przetrenowanie, wyraźnie gorzej) i korekta października (poprawiała X, psuła IV o tyle samo). Zakres paź–kwi jest zaszyty w **trzech sprzężonych miejscach**: `seasonOf()` w [js/kz.estimate.js](js/kz.estimate.js), `HEATING_MONTHS` w [tools/hdd-climate.js](tools/hdd-climate.js) i (pochodnie) klucze `monthlyHDD` w generowanym [js/kz.climate.js](js/kz.climate.js) — zmiana zakresu wymaga zmiany dwóch pierwszych naraz, regeneracji klimatologii i poprawki asercji „7 miesięcy" w samoteście.

- **Punkt uczący** = rekord CO **plus jawna temperatura** w `P.temps` (bez imputacji). Degradacja: ≥3 sezony → pełny model (a, b, c); mniej → `c = 0`; <5 punktów → `null` (fallback). Fit (`P.fitSignature`) liczony od nowa przy każdym wywołaniu — celowo bez cache (dane małe).
- **HDD prognozy** (`hddForecast`): jawna temperatura użytkownika ma pierwszeństwo (scenariusz „wiem lepiej", bez percentyla); inaczej `monthlyHDD[m] × k_klimat × ratio`, gdzie `k_klimat` ekstrapoluje trend sum sezonowych na sezon prognozy, a `ratio = kwantyl(seasonSums, P)/średnia` — percentyl surowości zimy liczony **na sumach sezonowych** (sumowanie percentyli miesięcznych zawyżałoby wynik).
- **Kontrolki** (drugi wiersz M02, aktywne tylko przy `'hdd'`): miasto `#kz-m02-city` (stan `state.hddCity`; opcje budowane z `Object.keys(P.CLIMATE)` w `fillHddControls()` — dodanie miasta nie wymaga edycji HTML) i percentyl `#kz-m02-hdd-p` (stan `state.m02HddP`: 50/70/80/90, domyślnie 80). Diagnostyka fitu (a, b, c, R², liczba miesięcy/sezonów, a dalej parametry IX/V z `shoulderInfo()`) w nagłówku wykresu (`signatureInfo()` w [js/kz.render.m02.js](js/kz.render.m02.js)); przy braku fitu nagłówek mówi wprost o fallbacku. **Jeden select** dla całego roku — model IX/V jest częścią `'hdd'` (backtest: trend we wrześniu przegrywał w każdym sezonie z wystarczającą historią, więc kombinacja „HDD zimą + trend IX/V" nie ma zastosowania).

Dane liczy `P.metricMatrix(metric)` w [js/kz.estimate.js](js/kz.estimate.js) (zwraca serie wszystkich budynków; render wybiera tylko aktywny): każda komórka ma status `actual` (jest rekord), `forecast` (pusty **„ogon"** — miesiąc po ostatnim z danymi dla budynku, policzalny trendem analogicznych miesięcy) albo `none` (luka/brak próbek → pomijana). „Pusty" miesiąc = brak GJ‑CO, GJ‑CWU **i** wody; cena nie jest kryterium. Słupki prognozy rysowane jaśniej + przerywanym obrysem; dodatkowo pionowa kreska **„prognoza →"** (przy pierwszej komórce `forecast`) i lekkie tło na prawo od niej oddzielają „ogon" prognozy od faktów. M02 nie korzysta z kursora „Teraz"/horyzontu (to dotyczy M03–M04) — granicą jest ostatni miesiąc z danymi per budynek.

## Klimatologia HDD (plik generowany)

[js/kz.climate.js](js/kz.climate.js) zawiera `P.CLIMATE` — per miasto: rok typowy `monthlyHDD` (7 miesięcy grzewczych), sumy sezonowe `seasonSums`, średnią i trend, a także typową średnią temperaturę miesięcy skrajnych `shoulderTemp` (5 = maj, 9 = wrzesień; liczba lat w `shoulderYears`; `SHOULDER_MONTHS` w generatorze). Źródło: archiwum Open-Meteo (średnie dobowe temperatury), agregowane do średnich miesięcznych i przeliczane na HDD przy bazie 15 °C. Plik jest **commitowany** (aplikacja działa offline), a regeneruje go deweloper:

**Dodanie nowego miasta:**
1. Dopisz wiersz do `CITIES` w [tools/hdd-climate.js](tools/hdd-climate.js) (id, nazwa, współrzędne).
2. Uruchom `node tools/hdd-climate.js` — przepisuje cały `js/kz.climate.js`.
3. Sanity: średnia suma sezonowa dla miast w Polsce powinna wyjść ~1800–2600 HDD (samotest pilnuje tego zakresu dla Opola).
4. Commit obu plików. Select miasta w M02 zasila się z `Object.keys(P.CLIMATE)` — HTML bez zmian.

**TLS na tej maszynie:** lokalna inspekcja TLS (proxy/AV) sprawia, że `fetch` w Node kończy się `UNABLE_TO_VERIFY_LEAF_SIGNATURE`. Generator ma cache plikowy `tools/cache/` (gitignorowany) — przy błędzie pobierania wypisuje gotową komendę `Invoke-WebRequest … -OutFile <plik cache>`; po jej wykonaniu w PowerShellu (ufa magazynowi Windows) generator działa z cache.

## Moduł 03 — Zaliczki ustalone (macierz stawek)

M03 to **macierz** o tym samym układzie co M01 (kolumny = budynki `P.m01ColBuildings()`, wiersze = miesiące `P.m01Months()`; bez własnych przycisków struktury). W każdej komórce dwa pola: **stawka CO [zł/m²]** (`data-adv-med="CO"`) i **stawka CWU [zł/m³]** (`data-adv-med="CWU"`). Wpis to **stawka jednostkowa** zapisywana w `P.advances` (klucz `budynek|medium|RRRR-MM`) — zmieniona semantyka względem poprzedniej wersji (było: kwota miesięczna).

Miesięczną zaliczkę liczy `simulate()` (zob. Moduł 04): `stawka × driver`, gdzie driver to **powierzchnia budynku** dla CO i **zużycie wody danego miesiąca** (fakt lub prognoza „ogona") dla CWU. Wpisy z M03 są **ustalone** (nienaruszalne).

## Moduł 05 — Cena ciepła (scenariusz)

Numer **05**, ale na stronie wyświetlany **przed Modułem 04** (cena jest wejściem doboru zaliczek; kolejność w HTML i w `P.update()`). Cena zmienia się **skokami** (decyzje taryfowe ECO, kryzys 2022), więc jej przyszłość to **założenie użytkownika**, nie prognoza z danych — trend liniowy z różnych okien daje skrajnie różne wyniki (na danych SM Opole: 12 mies. +3,7%/rok, 48 mies. −1,2%, 60 mies. +5,8%), dlatego wykres pokazuje wprost, co się przyjmuje.

- **Select** `#kz-m05-trend` (stan `state.priceTrendMonths`, opcje `P.PRICE_TREND_OPTIONS`): „Bez trendu" (0 — domyślnie, cena stała jak dawniej) albo okno 12/24/36/48/60 mies. Stary JSON bez klucza → `Object.assign` zostawia 0.
- **Logika** (`P.priceTrend`, `P.priceScenario`, `P.getPrice` w [js/kz.data.js](js/kz.data.js)): OLS **jawnych** cen z okna (do ostatniego wpisu, ≥ 3 punkty, inaczej cena stała) daje **tylko roczne tempo** `r = nachylenie×12 / wartość prostej na końcu okna`. Poziom startowy = **ostatnia faktyczna cena** (prosta przez schodki zostaje w tyle za ostatnim skokiem — przedłużona dałaby cenę niższą od obowiązującej taryfy). Wzrost **skokiem w każdym grudniu** po ostatnim wpisie (`cena × (1+r)^k`, k = liczba grudni; rytm taryfy ECO — obowiązuje rok od 1 grudnia), zaokrąglony do 0,01 zł. Jawne ceny (raport, `import/taryfa.js`, wpis w M01) zawsze wygrywają. Założenie żyje w `P.state` (nie w `P.prices`), więc ponowne wczytanie importu go nie kasuje, a nowy raport z ceną automatycznie je „przesuwa".
- **Wydajność:** `P.getPrice` woła scenariusz bardzo często → `P.priceScenario` jest zapamiętywany; unieważnia go zmiana okna, podmiana obiektu `P.prices` (wczytanie pliku, reset) i `P.setPrice`.
- **Wykres** ([js/kz.render.m05.js](js/kz.render.m05.js)): cena schodkami (ciągła do ostatniego wpisu, przerywana dalej + kreska „założenie →" i lekkie tło), linia trendu na oknie z podpisem tempa, oś X = zakres M01 (wspólny helper `P._monthAxis`).
- **Wpływ:** koszt „ogona" i dobór stawek w M04 (nagłówek M04 dopisuje założenie przez `P.priceScenarioText()`), raport XLSX, metryka „Cena ciepła" w M02, podpowiedzi cen w M01. Zmiana selecta → pełne `P.update()`; edycja ceny w M01 odświeża M05 w `requestSimRefresh()`.
- Testy: sekcja 9 samotestu.

## Moduł 04 — Dobór zaliczek

M04 dobiera „ogon" zaliczek i porównuje narastająco koszt (fakt + prognoza, amber) z zaliczkami (ustalone + dobrane, fiolet). Skumulowane serie (widoki `co`/`cwu`) **resetują się na początku każdego okresu rozliczeniowego** → wykres ma kształt **„ząbków"** (w obrębie okresu rosną, na granicy spadają do zera i liczą od nowa); `out.cum.period[]` trzyma indeks okresu per miesiąc (render rozbija łamane i wypełnienie na segmenty per okres), a sumy globalne (`totalCost`/`totalAdv`/`overshoot`) liczone są osobno. `simulate()` działa **na zakresie miesięcy z M01** (`P.m01Months()`), nie na `planMonths()`. Logika stawek:

- **Ustalone** — wpisy z M03 do **ostatniej wpisanej** włącznie. Dziura między wpisanymi → uzupełniana stawką **wcześniejszą** (carry-forward).
- **Dobierane** — pusty „ogon" po ostatniej wpisanej: stawka dobierana **osobno dla każdego okresu rozliczeniowego** (CO rok / 12 mies., CWU półrocze / 6 mies.; start z `state.periodStartCO`/`periodStartCWU`). Cel: saldo → 0 **na końcu KAŻDEGO okresu**, nie tylko na końcu zakresu. Nowy okres może dostać inną stałą stawkę: `flat_okres = (Σkoszt_okresu − Σzaliczki_ustalone_okresu) / Σdriver_ogon_okresu`, ograniczona do ≥ 0 (gdy ustalone już przewyższają koszt okresu → 0, saldo zostaje dodatnie). Agregacja po `periodKey` (ten sam wzór co `P.isPeriodEnd`); bilansowanie obejmuje tylko miesiące z zakresu M01. `simulate` zwraca `flatRates` (lista kolejnych dobranych stawek) oraz `flatRate` (pierwsza z nich — zgodność wstecz).

`simulate(building, medium)` zwraca `{ months, totalCost, totalAdv, overshoot (saldo = adv − cost), nFixed, nComputed, firstComputed (indeks początku doboru lub −1), flatRate (pierwsza dobrana stawka lub null), flatRates (lista dobranych stawek per okres), periodLen, building, medium, cum:{cost,adv,labels,period} }` (`cum.*` resetują się per okres rozliczeniowy — „ząbki"). Budynek rozwiązuje `P.m04Building()` (własny select M04, `state.m04Building`); `P.renderM04(simCO, simCWU)` dostaje obie symulacje (CO i CWU) — w app.js liczy je `renderM04Both()`.

**Jednostka łączna** — select budynku M04 ma dodatkową pozycję „Łącznie (wszystkie budynki)" (sentinel `P.MERGED = '__laczne__'`, etykieta `P.MERGED_LABEL`, helper `P.unitLabel(b)` — wszystko w [js/kz.config.js](js/kz.config.js)): `simulate(P.MERGED, med)` bilansuje **sumę wszystkich budynków z M01**. Tryb to po prostu `state.m04Building === P.MERGED` (bez osobnego pola stanu; stary JSON wczytuje się bez zmian). Mechanika:
- **Koszt i driver** — `P.monthCell(P.MERGED, …)` ma gałąź sentinela: suma per-budynkowych komórek (fakt lub prognoza liczona **osobno per budynek** — rwane zakresy danych nie psują sumy; status `forecast` gdy choć jedna składowa jest prognozą, `none` gdy żaden budynek nic nie wnosi). Driver = `P.getArea(P.MERGED)` (Σ powierzchni, gałąź w [js/kz.data.js](js/kz.data.js)) lub Σ wody (qty zsumowanej komórki).
- **Część ustalona** — M03 zostaje per budynek; w `simulate` liczona jako **kwoty per miesiąc** (`fixedAmt[i]` = Σ po budynkach: stawka budynku z carry-forward × jego driver). Granica „ogona" = ostatnia stawka wpisana dla **któregokolwiek** budynku. `rate[]` miesięcy ustalonych to stawka **implikowana** (kwota / driver łączny) — tylko do wykresów `rate_*`; dla pojedynczego budynku ścieżka liczy dokładnie to co dawniej.
- **Guardy** — nazwa budynku nie może kolidować z sentinelem (`m01AddBuilding`/`m01RenameBuilding` zwracają `false`); sentinel bez `|` (format kluczy `P.advances`); `P.m04Building()` zachowuje wybór sentinela bez nadpisywania stanu. M01–M03 i M02 bez zmian (sentinel żyje tylko w M04). Testy w sekcji 7 samotestu.

Kontrolki M04:
- **Budynek** (`#kz-m04-building`) — własny select, jak w M02, z dodatkową ostatnią pozycją `P.MERGED_LABEL` (jednostka łączna; opcja dopinana w `fillBuildingSelect`, HTML bez zmian).
- **Okres rozliczeniowy** — dwa **chipy informacyjne** (`disabled`, tylko etykiety): `#kz-m04-period-co` = 12 mies./rok, `#kz-m04-period-cwu` = 6 mies./półrocze. Nie są przełącznikami; oba okresy są zawsze aktywne (CO roczny, CWU półroczny).
- **Na wykresie** (`<select id="kz-m04-view">`, stan `state.m04View`) wybiera treść wykresu — **6 widoków, każdy dla JEDNEGO medium**: `'adv_co'`/`'adv_cwu'` = **zebrane zaliczki** (miesięczne kwoty [zł]), `'rate_co'`/`'rate_cwu'` = **stawki zaliczek** (jednostkowe CO [zł/m²] / CWU [zł/m³]), `'co'`/`'cwu'` = skumulowany koszt vs zaliczki. Dispatch w `renderM04` wybiera jedną symulację (`sim`) z `simCO`/`simCWU` wg sufiksu widoku i woła `drawAdv(sim)` / `drawRate(sim)` / `drawCum(sim)` (wszystkie jednomedialne). W `adv`/`rate` część ustalona jest linią ciągłą, dobrany „ogon" przerywaną. Render znaczy pionowo początek doboru (`firstComputed`, helper `doborMark` — „dobór →"), cieniuje lekko tło na prawo od tej linii (helper `doborShade` — obszar dobieranego „ogona") i pokazuje dobraną stawkę w nagłówku (widoki `rate`/`cum`). Helper `dots` przyjmuje opcjonalne formatery `fmtVal`/`fmtTip` (widok `rate` używa `pl2` + jednostki).

Wykresy znaczą też **granice okresów rozliczeniowych** (helper `periodMarks` + `P.isPeriodEnd(medium,y,m)`): pionowa kreska kropkowana na prawej krawędzi miesiąca kończącego okres (CO co 12 mies., CWU co 6 mies.; start z `state.periodStartCO`/`periodStartCWU`). Każdy widok jest jednomedialny, więc rysuje granice **tylko swojego medium** (`periodMarks(fr, months, slot, sim.medium)`).

Górny pasek kontekstu zredukowany do przycisków stanu (Wczytaj/Zapisz/Wyczyść); dawne kontrolki „Teraz"/budynek/medium/horyzont oraz prawy sidebar zostały **usunięte**.

## Raport dla SM (forma oddawania stawek)

Stawki oddajemy SM jako **jeden plik XLSX** z wszystkimi grupami węzłów — generuje go
`node tools/raport-zbiorczy.js` (z importów `import/import-*.json`) do
`export/zaliczki_wszystkie_grupy_RRRR-MM-DD.xlsx`. Istniejącego pliku nie nadpisuje; każdy
wysłany raport zostaje w `export/` (commit) jako historia „co i kiedy proponowaliśmy".

- **Arkusz 1 „Podsumowanie"** — tekst pod pismo przewodnie: **kilka prostych akapitów, po kilka
  zdań, każdy z pogrubionym tytułem** — bez wypunktowań i bez żargonu („percentyl", „HDD",
  „OLS"; P50/P80 tylko jako nazwy kolumn z objaśnieniem). Odbiorca to SM, nie analityk.
  Akapity: **Cena ciepła** (obowiązująca taryfa i skok względem poprzedniej, założony dalszy
  wzrost i z ilu miesięcy policzony, dlaczego nie z samej ostatniej podwyżki, od kiedy następna
  zmiana); **Jak liczyliśmy zużycie** (CO w dwóch wariantach: P50 = zima przeciętna, P80 = zima
  chłodniejsza niż 80% zim, liczby w tekście dla P80; CWU ze zwykłego trendu); **Zaliczki na
  ogrzewanie (CO)** i **na ciepłą wodę (CWU)** (ile węzłów niżej / wyżej / bez zmian ±0,5%,
  największa obniżka i podwyżka, łączna kwota vs obecne stawki); **Jak dobraliśmy stawki**
  (bilans na koniec okresu, grupy ze wspólną stawką, co to „obecna stawka"); **Jak czytać
  arkusze**. Lata/miesiące wyliczane z danych (pierwszy dobrany miesiąc, ostatnia cena).
- **Arkusze grup** (jeden na grupę, nazwa np. „EA3-N04 ZP") — tabela CO, pod nią CWU:
  dokładnie to, co przycisk raportu XLSX w aplikacji dla tej grupy (`P.buildXLSX()`).
- **Ostatni arkusz „Szczegóły"** — dla nas, nie do pisma: tabela grup (niżej/wyżej/bez zmian
  per grupa) i założenia techniczne (zakres danych, metoda, cena i trend, wersja).
- **Uzgodnione ustawienia** (XII 2026; żyją w `state` configów importu, nie w narzędziu):
  prognoza CO `'hdd'` (Opole) z modelem IX/V, **stawka CO w dwóch wariantach P50 / P80**
  (statystyki i liczby w tekście — P80), CWU trend `'intensity'`, **trend cen 24 mies.** (`priceTrendMonths: 24`),
  tryb rozliczenia M04 per grupa z configu (wspólna stawka: OP, ZP, BKW, CC).
- **Co miesiąc:** nowy raport miesięczny → przebudować importy (`import/build-import.js`,
  walidacja „✓ identyczne" dla starych miesięcy; w PROBLEMACH sprawdzić wpisy „zapisany wynik
  formuły ≠ po przeliczeniu" — sygnał, że raport poprawiano bez przeliczenia) →
  `node tools/raport-zbiorczy.js` → przejrzeć „Podsumowanie" → commit pliku z `export/`.
  Statystyki „niższa/wyższa" porównują pierwszą dobraną stawkę (P80) z ostatnią ustaloną
  (carry-forward z M03).

## Pułapki

### Raporty xlsx: zapisany wynik formuły bywa nieaktualny

- xlsx trzyma obok formuły jej ostatni zapisany wynik; Excel przelicza go przy otwarciu,
  parser — nie. Raport poprawiony bez przeliczenia daje parserowi stare liczby (XI 2026, BZ-1:
  CO −15 298,66 zamiast 122,21 GJ → po klampowaniu 0). Dlatego importer **przelicza formuły
  sam** (`recalc`/`cellNum` w [import/build-import.js](import/build-import.js)), a rozjazd
  zgłasza w PROBLEMACH. Opis, audyt historii (czysta) i testy: [import/README.md](import/README.md),
  `node tests/import-selftest.js`.
- Formuły CO są różne (`R−R`, `MAX(0,R−R)`, `MAX(0,R−R−R)`, szacunki typu `116.43*0.83`) —
  przeliczać formułę z pliku, **nie zakładać `LC1−LC2`**. Ręcznie wpisane „Różnica" to korekty
  autora raportu — brać jak Excel.
- Kosztów z raportów nie czytamy i nie należy: zapisane „Koszty stałe"/„KOSZT" są zaniżone
  (godziny okresu L8 zapisane jako 0 w raportach z CeSiN). Koszt liczy kalkulator: GJ × cena.
- Osobna sprawa: zera z awarii licznika (GR-09 VII–X 2021, FI-4b I–II 2022, SS-68 IV 2021,
  BI-40 XII 2021–I 2022) — do rozważenia wyłączenie z uczenia modelu.

### Wersja zapisana w czterech miejscach

Wersja `1.3.0` jest zapisana w **czterech** miejscach, które trzeba synchronizować przy bumpie: `P.VERSION` w [js/kz.config.js](js/kz.config.js), nagłówek/stopka w [kalkulator-zaliczek.v1.3.html](kalkulator-zaliczek.v1.3.html), tytuł w README oraz **nazwa pliku HTML** (`…v1.3.html` — odzwierciedla wersję `major.minor`; przy bumpie zmienić nazwę i wszystkie linki do niej w README/CLAUDE). Uwaga: zmiana nazwy łamie istniejące zakładki/linki do starej nazwy.

## Konwencje

- Komentarze i UI po **polsku** (z pełnymi znakami diakrytycznymi). Identyfikatory kodu po angielsku/jak w istniejącym kodzie.
- W IIFE parametr nazywa się `P` (= `window.KZ`); w treści README ten sam namespace bywa pisany wprost jako `KZ`.
- Formatowanie liczb przez `P.fmt` (locale `pl-PL`), nie ręcznie.
- Klucze: cena i temperatura `"RRRR-MM"`, zaliczka `"budynek|medium|RRRR-MM"`, miesiąc bezwzględny `P.absM(y,m)` do porównań/okresów.

## TODO

- **Kalibracja temperatur: raporty vs klimatologia (Open-Meteo).** Temperatury z raportów (`P.temps` — uczą sygnaturę HDD i model IX/V) są średnio o **+0,8 °C wyższe** niż średnie miesięczne Open-Meteo, z których powstaje `P.CLIMATE` (porównanie 2020–2026, 76 miesięcy; per miesiąc od ok. +0,4 °C w IX–X do ok. +1,0 °C w I i III). Model uczy się więc na „cieplejszym termometrze", a prognozuje z „zimniejszego" → przy typowej pogodzie prognoza CO jest **zawyżona o ok. 7%** (zima: ok. 170 HDD/sezon × Σb ≈ 7 000 GJ/sezon w skali 12 grup SM Opole; IX/V: typowa temperatura niższa o 0,4–0,9 °C). Ślad w backteście (`tests/backtest-co.js`, decyzja grudniowa 2025: prognoza P50 wyżej niż z faktyczną pogodą, choć zima była chłodniejsza od przeciętnej); częściowo tłumaczy też zawyżenie P80 o 22–24% w latach 2022–2024.
  Pomysł: generator zapisuje w `kz.climate.js` także średnie miesięczne z ostatnich lat; aplikacja liczy offset per miesiąc kalendarzowy z miesięcy wspólnych z `P.temps` i przesuwa o niego klimatologię (HDD i `shoulderTemp`) przed prognozą. Zweryfikować backtestem; po wdrożeniu wrócić do pytania, jaki zapas (P80?) przyjąć na 2027.
