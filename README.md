# Kalkulator zaliczek CO/CWU — v1.3.0

Planowanie miesięcznych zaliczek na centralne ogrzewanie (CO) i ciepłą wodę
użytkową (CWU) dla budynków spółdzielni mieszkaniowej. Uruchamiany z `file://`
(bez serwera, bez frameworka).

## Uruchomienie

Otwórz `kalkulator-zaliczek.v1.3.html` w przeglądarce. Folder `css/` i `js/`
muszą leżeć obok pliku HTML.

## Architektura

- **Czysty HTML/CSS/JS** — bez buildu, bez `npm`, bez frameworka i bez zewnętrznych
  bibliotek JS. Wykresy to ręcznie generowany SVG; jedyna zależność zewnętrzna to
  font z Google Fonts (kosmetyka). Całość działa offline, prosto z dysku.
- **Brak ES modules** (Chrome blokuje `import/export` na `file://`) — zamiast tego
  każdy plik JS to IIFE rozszerzające jeden wspólny namespace `window.KZ`. Skrypty
  ładują się w **sztywnej kolejności** (`config → climate → data → estimate →
  persist → render → render.mXX → app`; zob. koniec pliku HTML).
- **Jedno źródło prawdy UI** — `KZ.state` trzyma wyłącznie ustawienia interfejsu;
  dane domenowe leżą osobno w magazynach `records`/`prices`/`temps`/`advances`/`areas`,
  dzięki czemu łatwo serializują się do JSON.
- **Przepływ danych** — każda zmiana w UI woła `KZ.update()`, które przelicza
  symulację i renderuje wszystkie moduły. Listenery podpięte przez delegację
  zdarzeń na stabilnych kontenerach (tabele przerysowywane przez `innerHTML`).

## Struktura

```
css/                            kolejność ładowania w HTML: tokens → layout → components
  kz.components.css             komponenty (macierze, wykresy, przyciski)
  kz.layout.css                 layout (nagłówek, moduły, kontrolki, stopka)
  kz.tokens.css                 zmienne (kolory, odstępy) — motyw jasny
js/                             kolejność ładowania w HTML: config → climate → data → estimate → persist → vendor/exceljs → xlsx → render → render.mXX → app
  kz.app.js                     orkiestracja: update(), init(), listenery
  kz.climate.js                 klimatologia HDD per miasto (plik GENEROWANY przez tools/hdd-climate.js)
  kz.config.js                  namespace KZ, stałe, P.state
  kz.data.js                    magazyny records/prices/temps/advances/areas + CRUD
  kz.estimate.js                prognoza zużycia (trend / sygnatura HDD), simulate(), metricMatrix()
  kz.persist.js                 eksport/import JSON + autosave
  kz.xlsx.js                    raport XLSX (exportXLSX): 2 arkusze zaliczek CO/CWU
  kz.render.js                  wspólne helpery (formatery, szkielet SVG)
  kz.render.m01.js              Moduł 01 — macierz danych
  kz.render.m02.js              Moduł 02 — zużycie (9 wielkości)
  kz.render.m03.js              Moduł 03 — macierz stawek zaliczek
  kz.render.m04.js              Moduł 04 — dobór zaliczek
  kz.render.m05.js              Moduł 05 — cena ciepła (scenariusz; na stronie przed M04)
docs/
  screenshot.png               zrzut ekranu (sekcja na końcu)
import/
  build-import.js              silnik importera (parser xlsx + preflight + build); zob. import/README.md
  config-*.js                  konfiguracje zadań — po jednej na grupę węzłów (12 grup SM Opole)
  import-*.json                dane produkcyjne 12 grup węzłów (EA1…EA4, 2020/2021-2026) do wczytania
  taryfa.js                    ceny ciepła z taryfy na miesiące bez raportu (wspólne dla wszystkich grup)
tests/
  hdd-selftest.js              samotest silnika sygnatury HDD i modelu IX/V (node tests/hdd-selftest.js)
  backtest-co.js               backtest prognozy CO na plikach importu (node tests/backtest-co.js)
tools/
  hdd-climate.js               generator js/kz.climate.js z archiwum Open-Meteo (Node, deweloperski)
vendor/
  exceljs.min.js               zvendorowana lokalnie kopia ExcelJS 4.4.0 (Apache-2.0) — raport XLSX
CLAUDE.md                        wskazówki dla Claude Code przy edycji repo
kalkulator-zaliczek.v1.3.html   strona główna (na końcu pliku — kolejność <script>)
README.md                        ten plik
```

## Model danych (serializowany do JSON)

Przykładowy plik (skrócony — po jednym wpisie na magazyn):

```jsonc
{
  // pomiary zużycia, po jednym na budynek×medium×miesiąc
  "records": [
    {
      "id": "GR-04|CO|2023|1",          // klucz: budynek|medium|rok|miesiąc
      "building": "GR-04",              // identyfikator budynku
      "medium": "CO",                   // CO = ogrzewanie, CWU = ciepła woda
      "year": 2023,                     // rok pomiaru
      "month": 1,                       // miesiąc pomiaru (1–12)
      "gj": 152.4,                      // zużyta energia [GJ]
      "qty": 3120                       // CO: powierzchnia [m²]
    },
    {
      "id": "GR-04|CWU|2023|1",         // klucz: budynek|medium|rok|miesiąc
      "building": "GR-04",              // identyfikator budynku
      "medium": "CWU",                  // CO = ogrzewanie, CWU = ciepła woda
      "year": 2023,                     // rok pomiaru
      "month": 1,                       // miesiąc pomiaru (1–12)
      "gj": 38.7,                       // zużyta energia [GJ]
      "qty": 410                        // CWU: zużycie wody [m³]
    }
  ],
  // cena ciepła [zł/GJ], klucz "RRRR-MM" (wspólna dla budynków)
  "prices": {
    "2023-01": 78.5                     // styczeń 2023 [zł/GJ]
  },
  // stawki jednostkowe zaliczek, klucz "budynek|medium|RRRR-MM"
  "advances": {
    "GR-04|CO|2023-01": 1.85,           // CO [zł/m²]
    "GR-04|CWU|2023-01": 22.4           // CWU [zł/m³]
  },
  // powierzchnia budynku [m²] (sync z qty rekordów CO)
  "areas": {
    "GR-04": 3120                       // GR-04 [m²]
  }
}
```

Dane wprowadza się w Module 01 jako **tabelę**: wiersze to kolejne miesiące,
kolumny to budynki. W każdej komórce podaje się trzy liczby — GJ‑CO, GJ‑CWU i m³
wody — które trafiają do magazynu `records`, a powierzchnię budynku (m²) wpisuje
się raz, w nagłówku jego kolumny, skąd zasila magazyn `areas`. Tabelę można
dowolnie rozszerzać: dodawać puste budynki i miesiące.

Pozostałe dwa magazyny wypełnia się gdzie indziej. **Cena ciepła** (`prices`)
jest jedna na miesiąc — wspólna dla wszystkich budynków — więc wpisuje się ją
raz na wiersz, również w Module 01. **Stawki zaliczek ustalonych** (`advances`)
podaje się w Module 03, w tabeli o tym samym układzie co Moduł 01 (wiersze =
miesiące, kolumny = budynki): w każdej komórce stawka jednostkowa CO [zł/m²]
i CWU [zł/m³]. To te stawki, których kalkulator **nie zmienia** — traktuje je
jako narzucone z góry i dobiera tylko brakujący „ogon" późniejszych miesięcy
(Moduł 04).

**Cena ciepła w przyszłości** (miesiące po ostatniej wpisanej cenie) to
założenie z **Modułu 05** — na stronie stoi przed Modułem 04, bo jest jego
wejściem. Cena zmienia się skokami (decyzje taryfowe), więc kalkulator jej nie
„prognozuje": domyślnie („Bez trendu") trzyma ostatnią cenę. Można wybrać okno
12–60 miesięcy — trend liniowy cen z tego okna daje roczne tempo, a cena rośnie
od ostatniej faktycznej **skokiem w każdym grudniu** (rytm taryfy, która
obowiązuje rok). Wykres pokazuje historię, linię trendu i przyjętą przyszłość,
bo wynik mocno zależy od okna. Ceny wpisane (z raportów, z `import/taryfa.js`,
ręcznie w Module 01) zawsze mają pierwszeństwo przed założeniem.

## Metody prognozy zużycia

Prognoza dotyczy pustego „ogona" miesięcy — od pierwszego miesiąca bez danych
do końca zakresu z Modułu 01. Metodę wybiera się **osobno per medium** (dwa
selecty w Module 02); wybór jest globalny i przestawia całą prognozę, więc
wpływa też na koszty i dobór zaliczek w Module 04.

**Wspólny fundament — trend per miesiąc.** Wartość dla prognozowanego miesiąca
liczy się z tego samego miesiąca kalendarzowego w poprzednich latach:

- 0 próbek → miesiąc pomijany (brak symulacji),
- 1 próbka → trend płaski równy tej wartości,
- ≥2 próbki → regresja liniowa względem **roku** i ekstrapolacja.

### CO (`state.m02Method`)

- **Trend per miesiąc (GJ)** — `'trend'`, domyślna. Trend jak wyżej, liczony
  wprost na zużyciu GJ. Zakłada, że „przyszły styczeń będzie jak poprzednie
  stycznie (plus trend wieloletni)" — nie wie nic o pogodzie.
- **Sygnatura energetyczna (HDD)** — `'hdd'`. Model fizyczny
  `E = a + b·HDD + c·t`, gdzie `a` to baza niezależna od pogody [GJ], `b` —
  czułość pogodowa [GJ/stopniodzień], `c` — trend międzysezonowy (np. efekt
  termomodernizacji), a `HDD` to stopniodni grzania: `max(0, 15 − T_śr) ×
  liczba dni miesiąca`. Model uczy się jedną regresją na wszystkich miesiącach
  grzewczych (paź–kwi) budynku, które mają wpisaną temperaturę zewnętrzną
  (Moduł 01). HDD prognozowanego miesiąca bierze się z jawnej temperatury
  (jeśli wpisana — scenariusz „wiem lepiej") albo z wbudowanej klimatologii
  miasta: rok typowy × trend klimatu × wybrany **percentyl surowości zimy**
  (P50–P90, domyślnie P80 — zaliczki z marginesem na zimę chłodniejszą niż
  zwykle; nadwyżka wraca przy rozliczeniu). Sygnatura obejmuje tylko paź–kwi,
  ale **prognoza i zaliczki obejmują cały rok**:
  - **wrzesień i maj** (rozruch i wygaszanie ogrzewania — zużycie potrafi
    sięgać kilku tysięcy GJ w skali spółdzielni i wyraźnie zależy od pogody)
    mają własny prosty model per budynek: `E = a + b·T_śr` (im cieplej, tym
    mniej). Temperatura prognozy: wpisana albo **typowa** dla miasta — bez
    percentyla, bo zapas na chłodny rok jest już w zimie. Przy krótkiej
    historii (< 4 lat z temperaturą) — średnia z ostatnich 5 lat;
  - **czerwiec–sierpień** (śladowe straty na instalacji) i przypadki bez
    danych — cichy fallback na trend per miesiąc.

  Wszystko to normalnie wchodzi do kosztów oraz doboru stawek. Założenie
  pogodowe widać wprost na wykresie: metryka „Temperatura zewn." pokazuje
  w prognozowanym „ogonie" temperatury z klimatologii i percentyla (paź–kwi)
  oraz typowe dla IX/V; VI–VIII zostaje puste, bo trend nie zakłada żadnej
  temperatury. Trafność modelu na historii sprawdza `node tests/backtest-co.js`.

### CWU (`state.cwuBasis`)

- **Trend per miesiąc (GJ/m³ i m³)** — `'intensity'`, domyślna. Dwa osobne
  trendy mnożone przez siebie: `trend(GJ/m³) × trend(m³)`. Rozdziela część
  fizyczną (ile energii kosztuje podgrzanie m³ wody — zależy od instalacji
  i strat) od zachowania mieszkańców (ile wody zużywają).
- **Trend per miesiąc (GJ i m³)** — `'gj'`. Trend liczony wprost na zużyciu
  GJ, bez rozdzielania; woda [m³] prognozowana osobno (potrzebna jako driver
  zaliczki CWU).

## Algorytm zaliczek

Zaliczki liczone są **per budynek i medium**, na zakresie miesięcy z Modułu 01,
osobno dla każdego **okresu rozliczeniowego** (CO = rok / 12 mies., CWU =
półrocze / 6 mies.).

1. **Prognoza zużycia** dla pustego „ogona" miesięcy — wybraną metodą
   (zob. [Metody prognozy zużycia](#metody-prognozy-zużycia)).
2. **Koszt miesiąca** = zużycie_GJ × cena_GJ(rok, miesiąc). Cena bez wpisu
   dziedziczy ostatnią znaną wcześniejszą (carry-forward; ECO ogłasza taryfy
   z wyprzedzeniem — można je wpisać).
3. **Zaliczki ustalone (Moduł 03).** Stawka **jednostkowa** wpisana ręcznie
   w macierzy M03 (CO: zł/m², CWU: zł/m³). Miesięczna zaliczka = `stawka × driver`,
   gdzie driver to powierzchnia budynku (CO) lub zużycie wody danego miesiąca (CWU).
   Dziura między wpisanymi stawkami dziedziczy stawkę wcześniejszą (carry-forward).
4. **Zaliczki dobierane (Moduł 04).** Pusty „ogon" po ostatniej wpisanej stawce
   dostaje **jedną stałą stawkę na każdy okres rozliczeniowy**, tak by saldo
   (zaliczki − koszt) zeszło do zera **na końcu KAŻDEGO okresu**:
   `stawka_okresu = max(0, (Σkoszt_okresu − Σzaliczki_ustalone_okresu) / Σdriver_ogona_okresu)`.
   Nadwyżka z okresów historycznych (gdy ustalone zaliczki przewyższały koszt)
   **nie jest odrabiana** w kolejnych okresach — wraca do lokatorów jako zwrot
   za dany okres. Skumulowany wykres koszt vs zaliczki (Moduł 04) **resetuje się
   na granicy każdego okresu** → kształt „ząbków".

**Rozliczenie łączne.** Gdy kilka budynków nie jest rozliczanych indywidualnie,
select budynku w Module 04 ma dodatkową pozycję **„Łącznie (wszystkie
budynki)"** — zaliczki liczone są wtedy dla **sumy** wszystkich budynków
z Modułu 01: koszt to suma kosztów per budynek (fakt lub prognoza liczona
osobno dla każdego, więc różne zakresy danych budynków nie psują sumy), driver
to suma powierzchni (CO) lub suma wody (CWU), a zaliczki ustalone to suma kwot
wynikających z wpisów per budynek w Module 03 (granicą dobieranego „ogona" jest
ostatnia stawka wpisana dla któregokolwiek budynku; stawka na wykresie „Stawki
zaliczek" to w części ustalonej stawka implikowana = kwota / suma driverów).
Moduły 01–03 pozostają per budynek.

## Raport XLSX

Przycisk **Raport ⤓** w górnym pasku (obok Wczytaj/Zapisz/Wyczyść) pobiera plik
`raport_zaliczki_RRRR-MM-DD.xlsx` z dwoma arkuszami: **Zaliczki CO** i **Zaliczki
CWU**. Układ każdego arkusza:

- **Wiersze = budynki** — kolejne kolumny M01, zawsze per budynek (gdy w Module 04
  wybrano jednostkę łączną, raport i tak rozbija ją na osobne wiersze; każdy budynek
  bilansuje własny okres niezależnie).
- **Kolumny = nazwa budynku + stawki zaliczek pogrupowane w przedziały** (jednostkowe:
  CO [zł/m²], CWU [zł/m³]) z `P.simulate()` (część ustalona z M03 + dobrany „ogon").
  Kolejne miesiące o **tej samej stawce** (i tym samym statusie ustalona/dobrana) dla
  **wszystkich** budynków scalają się w jedną kolumnę: nagłówek `RRRR.MM` (jeden miesiąc)
  lub `RRRR.MM - RRRR.MM` (zakres). Nowa kolumna powstaje, gdy którykolwiek budynek zmienia
  stawkę/status albo na granicy okresu rozliczeniowego (kolumna nie przekracza okresu).
  **Dobrane (oszacowane) stawki „ogona" mają lekko zielone tło**; stawki ustalone
  w M03 zostają bez tła.
- **Wariant P50/P80 (tylko CO, metoda HDD):** gdy prognoza CO używa sygnatury
  energetycznej (`m02Method = 'hdd'`), wyliczona stawka zależy od percentyla surowości
  zimy — każda kolumna z dobraną stawką rozbija się wtedy na dwie: `P50` (mediana)
  i `P80` (zalecany margines), policzone osobną symulacją na każdym percentylu.
  Nagłówek jest wtedy **dwuwierszowy**: górny wiersz to data (scalona poziomo nad parą
  `P50`/`P80`), dolny to `P50`/`P80`; kolumny pojedyncze mają datę scaloną pionowo przez
  oba wiersze. Kolumny ustalone (M03) i cały arkusz CWU pozostają pojedyncze.
- **Okno miesięcy:** od początku **obecnie trwającego okresu rozliczeniowego**
  (okresu zawierającego **dziś** — realną bieżącą datę) do ostatniego miesiąca M01
  włącznie. Ponieważ CO ma okres 12 mies., a CWU 6 mies., **początek bywa różny dla
  CO i CWU**, koniec jest wspólny. Początek jest przycinany do zakresu M01.

Implementacja: [js/kz.xlsx.js](js/kz.xlsx.js) (`P.exportXLSX` / `P.buildXLSX`), jedyny
konsument biblioteki `window.ExcelJS` (zvendorowana lokalnie kopia
`vendor/exceljs.min.js`, ExcelJS 4.4.0, Apache-2.0 — bundle UMD ładowany zwykłym
`<script>`, bez CDN/fetch, działa offline z `file://`).

## Założenia (łatwe do zmiany)

- **Okres rozliczeniowy:** CO = 12 mies., CWU = 6 mies. Start okresu konfigurowalny
  w `state.periodStartCO` / `periodStartCWU` (domyślnie styczeń → CO: I–XII;
  CWU: I–VI / VII–XII). Bilansowanie jest **per okres** — każdy okres domyka saldo
  osobno (zob. krok 4 algorytmu).
- **Przeszłość vs przyszłość:** miesiąc bez rekordu to „ogon" prognozy (liczony
  trendem); zaliczki ustalone (M03) są nienaruszalne, dobierany jest tylko pusty
  ogon po ostatniej wpisanej stawce.
- **Zaliczka per budynek** (nie per lokal). Alokacja na lokale (CWU wg m³, CO wg m²)
  do dodania w kolejnej iteracji.
- **Sposób prognozy:** CO domyślnie `'trend'`, CWU domyślnie `'intensity'`;
  selecty w Module 02 (zob. [Metody prognozy zużycia](#metody-prognozy-zużycia)).
  Sygnatura HDD wymaga temperatur zewnętrznych w Module 01 i klimatologii miasta
  (wbudowane: Opole).
- **Trwałość:** główny mechanizm to eksport/import pliku JSON (Wczytaj/Zapisz/Wyczyść
  w górnym pasku); dodatkowo best-effort autosave w `localStorage`.

## Świadomie pominięte

Alokacja na poszczególne lokale, margines bezpieczeństwa (%) inny niż percentyl
surowości zimy. Wszystko łatwe do dołożenia w architekturze KZ.

## Zrzut ekranu

![Zrzut ekranu kalkulatora zaliczek](docs/screenshot.png)
