'use strict';
/*
 * Config importu — SM Opole, grupa węzłów EA3/N04 („ZP").
 * Ulice: Zawiszaków, Bat. Parasol.  Budynków: 10.
 * Uruchom:  node import/build-import.js config-ea3-n04-zp.js              (build + walidacja)
 *           node import/build-import.js config-ea3-n04-zp.js --check       (sam preflight)
 *
 * Każdy `id` to DOKŁADNA wartość z wiersza 13 raportu (wiersz 12 = ulica). Preflight wypisze dostępne id.
 * UWAGA: id NIE jest unikalne w tej grupie — „Zawiszaków 7" i „Bat. Parasol 7" mają oba R13=7.
 * Dlatego budynki mają pole `street` (substring z R12) rozróżniające kolizję; preflight ostrzega
 * o powtórzonych id i wymusza `street`. (Importy sprzed 2026-12 nie zawierały ZA-7 — stary resolver
 * id→kolumna po cichu nadpisywał kolizję.) Lokale użytkowe (R12 = „Lok. uż.") są pomijane automatycznie.
 */
module.exports = {
  outFile: 'import-ea3-n04-zp.json',
  root: 'C:/_GDrive/Dokumenty/eGIE/Wdrożenia/SM Opole/Dokumenty/Backup raportów miesiecznych',
  from: '2020-01',
  to:   '2026-11',
  carryAdvanceTo: '2026-12', // powiel ostatnią stawkę na trwający miesiąc bez raportu (odtwarzalność)
  tariffPrices: require('./taryfa.js'), // ceny ciepła z taryfy na miesiące bez raportu (wspólne dla SM Opole)
  state: { priceTrendMonths: 24 }, // M05: cena po ostatniej taryfie rośnie o tempo trendu cen z 24 mies. (założenie SM Opole)
  validateAgainst: 'import-ea3-n04-zp.json', // regresja: nowy build vs wersja na dysku (pomijane przy 1. buildzie)
  mergedAdvances: true, // grupa rozliczana WSPÓLNĄ stawką → M04 domyślnie „Łącznie (wszystkie budynki)"
  sources: [
    {
      node: 'EA3/N04',
      buildings: [
        { name: 'ZA-1',  id: '1',  street: 'Zawiszaków'   }, // Zawiszaków 1
        { name: 'ZA-2',  id: '2',  street: 'Zawiszaków'   }, // Zawiszaków 2
        { name: 'ZA-3',  id: '3',  street: 'Zawiszaków'   }, // Zawiszaków 3
        { name: 'ZA-4',  id: '4',  street: 'Zawiszaków'   }, // Zawiszaków 4
        { name: 'ZA-7',  id: '7',  street: 'Zawiszaków'   }, // Zawiszaków 7 (kolizja id z BP-7 → street)
        { name: 'ZA-10', id: '10', street: 'Zawiszaków'   }, // Zawiszaków 10
        { name: 'ZA-14', id: '14', street: 'Zawiszaków'   }, // Zawiszaków 14
        { name: 'BP-7',  id: '7',  street: 'Bat. Parasol' }, // Bat. Parasol 7 (kolizja id z ZA-7 → street)
        { name: 'BP-11', id: '11', street: 'Bat. Parasol' }, // Bat. Parasol 11
        { name: 'BP-19', id: '19', street: 'Bat. Parasol' }, // Bat. Parasol 19
      ],
    },
  ],
};
