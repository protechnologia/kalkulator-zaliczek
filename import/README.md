# Importer raportów ZWM/ECO → JSON kalkulatora

Generyczne narzędzie (Node, bez zależności, offline) budujące plik importu kalkulatora
z miesięcznych raportów `raport_pracy_<ea>_<n0x>_RRRR_MM.xlsx`. Wynik wczytuje się
ręcznie w UI przyciskiem **Wczytaj** — aplikacja nie referuje tych plików.

**Terminologia:** *węzeł* = pojedyncza pozycja raportu (jedna kolumna: ulica w R12, numer w R13),
np. Zawiszaków 7 → w kalkulatorze „budynek" `ZA-7`. *Grupa węzłów* = jednostka raportowana jednym
plikiem `raport_pracy_<ea>_<n0x>`, np. EA3/N04 · ZP. W configu grupie odpowiada obiekt w `sources`
(jej identyfikator to klucz `node` — nazwa historyczna), a węzłom — wpisy w `buildings`.

## Pliki

| Plik | Rola |
|------|------|
| `build-import.js`      | Silnik: parser xlsx, preflight, build, walidacja regresji. **Nie wymaga edycji przy nowej grupie węzłów.** |
| `config-<eaX-nYY>-<skrót>.js` | Konfiguracja zadania (co zbudować). Jeden plik per grupa węzłów. |
| `import-<eaX-nYY>-<skrót>.json` | Wynik produkcyjny (wczytywany ręcznie w UI). |
| `taryfa.js` | Ceny ciepła z taryfy na miesiące bez raportu — wspólne dla wszystkich grup (`tariffPrices`). |

**12 grup węzłów SM Opole** (komplet; nazwa węzła w kalkulatorze = skrót ulicy + numer z R13):

| Grupa węzłów | Węzły (ulice) | Zakres | Stawki od |
|---|---|---|---|
| EA1/N01 · GR  | GR-04…GR-11 (Gen. Roweckiego) | 2020-01…2026-11 | 2020-07 |
| EA2/N01 · BR  | BR-14a…21b + HU-17a/17b (B. Rudego, Hubala) | 2020-01…2026-11 | 2020-07 |
| EA2/N02 · FH  | FI-4a…14, HU-25/27 (Fieldorfa, Hubala) — 8 | 2020-01…2026-11 | 2020-07 |
| EA2/N03 · HP  | HU-01…20b, PU-24a…46a (Hubala, Pużaka) — 17 | 2020-01…2026-11 | 2020-07 |
| EA2/N04 · H04 | HU-04 (Hubala) — 1 | 2020-01…2026-11 | 2020-07 |
| EA3/N01 · SS  | SS-10…70 (Szarych Szeregów) — 14 | 2020-01…2026-11 | 2020-07 |
| EA3/N02 · BZ  | BZ-1…6, SS-3/13/15 (Bat. Zośki, Szar. Szer.) — 9 | 2020-01…2026-11 | 2020-07 |
| EA3/N03 · OP  | SK-1…17, SS-25 (Skautów Opolskich, Szar. Szer.) — 11 | 2020-01…2026-11 | 2020-07 |
| EA3/N04 · ZP  | ZA-1…14, BP-7/11/19 (Zawiszaków, Bat. Parasol) — 10 | 2020-01…2026-11 | 2020-07 |
| EA4/N02 · BKW | BI-22…54, CH-24, KI-1/6, WI-18 (Bielska, Chełmska, Kielecka, Witosa) — 11 | **2021-12**…2026-11 | od początku |
| EA4/N03 · CC  | CH-11, CI-10/20/24 (Chełmska, Cieszyńska) — 4 | **2021-12**…2026-11 | od początku |
| EA4/N06 · B5  | BI-05 (Bielska) — 1 | **2021-12**…2026-11 | od początku |

Raporty sięgają `to: 2026-11`. Stawkę zaliczki za **2026-12** (trwający miesiąc, brak raportu)
silnik powiela automatycznie z ostatniej dostępnej przez `carryAdvanceTo: '2026-12'` w configu
(spółdzielnia nie zmienia stawki w trwającym miesiącu) — bez ręcznego dopisywania.

## Użycie

```sh
node import/build-import.js config-ea1-n01-gr.js            # build + walidacja
node import/build-import.js config-ea1-n01-gr.js --check     # SAM preflight (nie zapisuje pliku)
node import/build-import.js                                 # bez configu → wypisze dostępne config-*.js
```

Config jest **wymagany** (brak argumentu → lista dostępnych `config-*.js` i wyjście). Konwencja nazw:
`config-<eaX-nYY>-<skrót>.js` (np. `config-ea1-n01-gr.js`, `config-ea2-n01-br.js`) — jeden plik per grupa węzłów.
Na Windowsie: `& "C:\Program Files\nodejs\node.exe" import/build-import.js config-ea1-n01-gr.js`.

## Preflight — ZAWSZE pierwszy krok (ochrona przed literówką w nazwach budynków)

Każde uruchomienie zaczyna się od preflightu, który na pierwszym i ostatnim miesiącu zakresu:
- wypisuje **wszystkie dostępne `id` budynków** w raporcie (z wiersza 13) wraz z ich kolumną,
- potwierdza, że każdy `id` z Twojego configu istnieje (✓/✗),
- sprawdza obecność wszystkich kotwic (cena, powierzchnia, liczniki, temperatura, stawki).

Przy jakimkolwiek braku (zły `id`, brak pliku, brak kotwicy) **przerywa bez zapisu**.
Uruchom `--check`, zerknij na listę dostępnych `id` i dopiero potem buduj.

## Config

```js
module.exports = {
  outFile: 'import-xxx.json',          // względem import/ lub ścieżka absolutna
  root: 'C:/.../Backup raportów miesiecznych',
  from: '2023-01', to: '2026-11',
  carryAdvanceTo: '2026-12',           // opcjonalnie: powiel ostatnią stawkę na miesiące po `to`
                                       // (trwający miesiąc bez raportu) — tylko advances
  tariffPrices: require('./taryfa.js'), // opcjonalnie: ceny ciepła z taryfy na miesiące bez raportu
  state: { priceTrendMonths: 24 },     // opcjonalnie: nadpisania stanu UI — tu okno trendu ceny (M05)
  validateAgainst: 'import-xxx.json',  // opcjonalnie: regresja nowego buildu vs wersja na dysku
  mergedAdvances: true,                // opcjonalnie: grupa rozliczana WSPÓLNĄ stawką →
                                       // domyślny wybór M04 = „Łącznie (wszystkie budynki)"
  sources: [                            // można łączyć kilka grup węzłów w jeden plik
    { node: 'EA1/N01', buildings: [
        { name: 'GR-04', id: '4' },     // name = etykieta w aplikacji; id = DOKŁADNA wartość z R13
        { name: 'GR-05', id: '5' },
        // { name: 'ZA-7', id: '7', street: 'Zawiszaków' }, // street = fragment R12, gdy id się powtarza
    ]},
  ],
};
```

**`mergedAdvances`** (opcjonalna, domyślnie `false`): gdy grupa węzłów ma **wspólną stawkę zaliczki**
liczoną dla sumy wszystkich budynków, ustaw `mergedAdvances: true`. Silnik zapisze w stanie
`m04Building: '__laczne__'` (sentinel `P.MERGED`), więc po wczytaniu Moduł 04 od razu pokazuje
jednostkę łączną i dobiera **jedną** stawkę „ogona" dla całej grupy (zamiast per budynek).
Macierze M01–M03 zostają per budynek — flaga dotyczy tylko domyślnego widoku/doboru w M04.
Równoważnik ręczny: `state: { m04Building: '__laczne__' }` (`cfg.state` ma pierwszeństwo).

**`carryAdvanceTo`** (opcjonalna): po zbudowaniu zakresu `from…to` silnik powiela **ostatnią
dostępną stawkę** każdego budynku (per medium CO/CWU) na każdy miesiąc **ściśle po `to`** aż do
wskazanego (np. `'2026-06'`). Dotyka **tylko `advances`** — żadnych rekordów/cen/temperatur dla
tych miesięcy (raportu jeszcze nie ma). Dzięki temu build jest w pełni odtwarzalny i nie trzeba
ręcznie dopisywać stawki za trwający miesiąc. Budynek bez żadnej stawki w zakresie → pomijany
(nie wymyślamy wartości).

**`tariffPrices`** (opcjonalna): `{ 'RRRR-MM': zł/GJ }` — cena ciepła z taryfy znanej z góry,
zanim przyjdzie raport (np. zmiana taryfy od 2026-12). Wpis uzupełnia cenę **tylko tam, gdzie
raport jej nie dał** (w praktyce miesiące po `to`); gdy raport ma cenę, raport wygrywa, a
rozbieżność trafia do PROBLEMÓW. W aplikacji cena ma carry-forward, więc wystarczy miesiąc zmiany
— obowiązuje do kolejnego wpisu. Taryfa jest wspólna dla SM Opole, dlatego trzymamy ją w jednym
pliku [`taryfa.js`](taryfa.js), a configi robią `tariffPrices: require('./taryfa.js')`. Nowa
taryfa = nowy wpis w `taryfa.js` + przebudowa importów. Kalkulator dobiera tylko **składnik
zmienny** zaliczek (koszt = GJ × cena ciepła); opłata za moc i nośnik są poza nim — w
`taryfa.js` zapisane tylko informacyjnie.

**`state`** (opcjonalna): nadpisania stanu UI zapisywanego w pliku importu (`Object.assign` na
domyślnym stanie silnika). Wszystkie 12 configów SM Opole ustawiają `state: { priceTrendMonths: 24 }`
— założenie cenowe Modułu 05: po ostatniej cenie (raport/taryfa) cena rośnie skokiem co grudzień
o roczne tempo trendu cen z ostatnich 24 miesięcy (domyślnie silnika: 0 = bez trendu). Okno
24 mies. obejmuje lata po kryzysie (2025–2026), bez szczytu 2023 i skoku 2022. Użytkownik może
je zmienić w aplikacji (select w M05); ponowne wczytanie importu przywraca wartość z configu.

### Kluczowe zasady

- **`id` to dokładny ciąg z wiersza 13 raportu**, różny w każdej grupie i NIE liczony po kolei:
  GR → `4,5,6…`; BR → `14a,15c,16d…`; OP → `1,2,3,4,5,7,9,11…` (z lukami); B5 → `05`.
  Nie zgaduj — uruchom `--check`, skopiuj `id` z listy.
- **`id` NIE musi być unikalne w obrębie grupy** — węzły z różnych ulic mogą mieć ten sam numer
  (BZ: „Bat. Zoś. 3" i „Sz. Szer. 3"; ZP: „Zawiszaków 7" i „Bat. Parasol 7"). Wtedy dodaj
  `street` (fragment nazwy ulicy z wiersza 12) — silnik zawęża kolumny po ulicy. Preflight
  wypisuje ulicę przy każdej kolumnie, ostrzega o powtórzonych `id` (⚠) i przerywa (✗
  NIEJEDNOZNACZNE), gdy budynek z powtórzonym `id` nie ma `street`. Uwaga: przed wprowadzeniem
  `street` kolizja była cicha (wygrywała ostatnia kolumna) — tak z importów wypadły BZ-3 i ZA-7.
- **`name`** musi być unikalny globalnie, bez `|`, różny od sentinela `__laczne__`.
- Kolumna „Razem" i lokale użytkowe (np. `Gr6`, `SkOp7a`) są pomijane automatycznie.
- Inna grupa węzłów = dopisanie obiektu do `sources`. Silnik kotwiczy po etykietach, więc te same
  wiersze działają dla wszystkich grup ZWM/ECO (zweryfikowane: **wszystkie 12 grup** SM Opole,
  zob. tabela wyżej). Jedyna znana różnica — wodomierz: GR ma `(LC3)`, reszta `(W2)` —
  jest już obsłużona (kotwica „wody zimn").

## Co silnik liczy

- **records** (CO: gj=Różnica CO, qty=powierzchnia; CWU: gj=Różnica CWU, qty=Różnica woda),
  CO klampowane do ≥ 0 (letnie artefakty licznika).
- **prices** (wspólna na miesiąc, z „Cena ciepła zmienna", zaokr. 2),
  **temps** (wspólna, średnia po wszystkich żądanych budynkach, zaokr. 1),
  **advances** (`name|CO|RRRR-MM` i `…|CWU|…`, stawki zmienne, zaokr. 2),
  **areas** (powierzchnia bieżąca per budynek).
- Pułapka „Różnica": przy legalizacji licznika stan jest tekstem — wartość brana z wiersza
  Różnica (+2), z fallbackiem `koniec − początek`.
- **Formuły są przeliczane („jak Excel")**: xlsx trzyma obok formuły jej ostatni ZAPISANY wynik,
  a Excel przelicza go przy otwarciu. Zapisany wynik bywa nieaktualny — plik poprawiony bez
  przeliczenia (XI 2026, EA3/N02, BZ-1: stan końcowy LC1 wpisany, a zapisane „Różnica"
  −15 267,24 i CO −15 298,66 → po klampowaniu 0 zamiast 122,21 GJ). Dlatego silnik każdą
  czytaną liczbę z formułą przelicza sam (`recalc`/`cellNum`: odwołania, + − * / ^, porównania,
  SUM/MAX/MIN/ABS/ROUND/IF, formuły współdzielone), od wartości wpisanych. Rozjazd zapisany ≠
  przeliczony > 0,1 → wpis w **PROBLEMY** (komórka, formuła, plik); drobne (zaokrąglenia) →
  jedna linia zbiorcza. Formuła nieprzeliczalna (inna funkcja, odwołanie do tekstu) → zapisany
  wynik, jak dawniej. Audyt 2020-01…2026-11 (925 raportów): jedyny istotny rozjazd to BZ-1 XI 2026.
  Silnik NIE czyta kosztów, „Koszty stałe", „KOSZT" ani sum „razem" (koszt liczy kalkulator:
  GJ × cena) — m.in. dlatego nie dotyczy go zapisane 0 godzin (L8) w raportach z CeSiN.
  Testy: `node tests/import-selftest.js`.

## Dwa formaty raportów w czasie (obsłużone automatycznie)

- **Nazwa pliku**: ≤2022 `Raport pracy węzłów - EA1-N01-GR - RRRR.MM.xlsx`, ≥2022/23
  `raport_pracy_ea1_n01_RRRR_MM.xlsx` (przełączenie nastąpiło w trakcie 2022). Silnik rozwiązuje
  plik po **listingu folderu** (bierze nazwę kończącą się na `RRRR_MM.xlsx` lub `RRRR.MM.xlsx`),
  pomijając narastające `… RRRR.01-MM.xlsx` i `_ytd`. Nie trzeba nic ustawiać.
- **Wiele grup w jednym katalogu**: `…/ZWM/EA<x>/` zawiera pliki wszystkich grup węzłów danego EA
  (`…_ea2_n01_…`, `…_ea2_n02_…`, …). Resolver filtruje po konkretnej grupie (token `ea2_n02`
  nowy / `ea2-n02` stary), więc nie myli np. N02 z N01. Bez tego brałby pierwszy plik z listy.
- **Stawki zaliczek** (`advCO`/`advCWU`) to kotwice **opcjonalne** — w starszych raportach ich nie
  ma (dla EA1/N01 pojawiają się od **2020-07**). Brak → preflight ostrzega (⚠, nie błąd), a build
  importuje zużycie/ceny/temperatury i **pomija advances** tych miesięcy. Pozostałe kotwice
  (powierzchnia, LC2, LC1-LC2, woda, temperatura, cena) są wymagane — ich brak przerywa build.

## Walidacja regresji

`validateAgainst` może wskazywać **ten sam** plik co `outFile` — referencja wczytywana jest
przed nadpisaniem, więc po zmianie silnika od razu widać, czy budynki obecne w obu wersjach
dają identyczne liczby (mapowanie po `budynek|medium|rok|mies`).
