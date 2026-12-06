'use strict';
/*
 * Config importu — SM Opole, grupa węzłów EA3/N02 („BZ").
 * Ulice: Bat. Zośki, Szarych Szeregów.  Budynków: 9.
 * Uruchom:  node import/build-import.js config-ea3-n02-bz.js              (build + walidacja)
 *           node import/build-import.js config-ea3-n02-bz.js --check       (sam preflight)
 *
 * Każdy `id` to DOKŁADNA wartość z wiersza 13 raportu (wiersz 12 = ulica). Preflight wypisze dostępne id.
 * UWAGA: id NIE jest unikalne w tej grupie — „Bat. Zoś. 3" i „Sz. Szer. 3" mają oba R13=3.
 * Dlatego budynki mają pole `street` (substring z R12) rozróżniające kolizję; preflight ostrzega
 * o powtórzonych id i wymusza `street`. Lokale użytkowe (R12 = „Lok. uż.") są pomijane automatycznie.
 */
module.exports = {
  outFile: 'import-ea3-n02-bz.json',
  root: 'C:/_GDrive/Dokumenty/eGIE/Wdrożenia/SM Opole/Dokumenty/Backup raportów miesiecznych',
  from: '2020-01',
  to:   '2026-11',
  carryAdvanceTo: '2026-12', // powiel ostatnią stawkę na trwający miesiąc bez raportu (odtwarzalność)
  tariffPrices: require('./taryfa.js'), // ceny ciepła z taryfy na miesiące bez raportu (wspólne dla SM Opole)
  state: { priceTrendMonths: 24 }, // M05: cena po ostatniej taryfie rośnie o tempo trendu cen z 24 mies. (założenie SM Opole)
  validateAgainst: 'import-ea3-n02-bz.json', // regresja: nowy build vs wersja na dysku (pomijane przy 1. buildzie)
  sources: [
    {
      node: 'EA3/N02',
      buildings: [
        { name: 'BZ-1',  id: '1',  street: 'Bat. Zoś.' }, // Bat. Zośki 1
        { name: 'BZ-2',  id: '2',  street: 'Bat. Zoś.' }, // Bat. Zośki 2
        { name: 'BZ-3',  id: '3',  street: 'Bat. Zoś.' }, // Bat. Zośki 3 (kolizja id z SS-3 → street)
        { name: 'BZ-4',  id: '4',  street: 'Bat. Zoś.' }, // Bat. Zośki 4
        { name: 'BZ-5',  id: '5',  street: 'Bat. Zoś.' }, // Bat. Zośki 5
        { name: 'BZ-6',  id: '6',  street: 'Bat. Zoś.' }, // Bat. Zośki 6
        { name: 'SS-3',  id: '3',  street: 'Sz. Szer.' }, // Szarych Szeregów 3 (kolizja id z BZ-3 → street)
        { name: 'SS-13', id: '13', street: 'Sz. Szer.' }, // Szarych Szeregów 13
        { name: 'SS-15', id: '15', street: 'Sz. Szer.' }, // Szarych Szeregów 15
      ],
    },
  ],
};
