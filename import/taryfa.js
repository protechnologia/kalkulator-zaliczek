'use strict';
/*
 * Taryfa ciepła SM Opole — wspólna dla wszystkich 12 grup węzłów (jeden dostawca).
 * Configi wczytują ją przez `tariffPrices: require('./taryfa.js')`.
 *
 * Wpis = cena ciepła [zł/GJ] od danego miesiąca, znana z góry (zanim przyjdzie raport).
 * Silnik uzupełnia nią cenę tylko tam, gdzie raport jej nie dał (miesiące po `to`); gdy raport
 * ma cenę, raport wygrywa, a rozbieżność zgłasza w PROBLEMACH. W aplikacji cena ma carry-forward,
 * więc wystarczy miesiąc zmiany — obowiązuje do kolejnego wpisu (lub ceny z raportu).
 *
 * Kalkulator dobiera tylko SKŁADNIK ZMIENNY zaliczek (importer czyta „Stawka za zmienny składnik
 * CO/CWU"), a koszt liczy jako GJ × cena ciepła („Cena ciepła zmienna" w raporcie). Opłata za moc
 * zamówioną trafia w raporcie do „Koszty stałe (moc)" i jest pokrywana „Stawką za stały składnik"
 * — poza kalkulatorem, podobnie jak nośnik. Te dwie pozycje zapisane tylko informacyjnie.
 *
 * Taryfa od 2026-12:  ciepło 137,93 zł/GJ          (wcześniej 127,39)     → kalkulator
 *                     moc    16 254,72 zł/MW/mies. (wcześniej 15 336,92)  → poza kalkulatorem
 *                     nośnik 26,21 zł/m³           (bez zmian)            → poza kalkulatorem
 */
module.exports = {
  '2026-12': 137.93,
};
