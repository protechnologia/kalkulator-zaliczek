'use strict';
/*
 * build-import.js — generyczny importer raportów ZWM (ECO) → plik JSON kalkulatora.
 *
 * Użycie:
 *   node import/build-import.js <config> [--check]
 *     <config>   — ścieżka do configu, np. config-ea1-n01-gr.js (WYMAGANY; bez niego lista dostępnych)
 *     --check    — sam PREFLIGHT (mapowanie budynków + kotwice), bez zapisu pliku
 *   Konwencja nazw: config-<eaX-nYY>-<skrót>.js (config-ea1-n01-gr.js, config-ea2-n01-br.js, …) — jeden plik per grupa węzłów.
 *
 * Działa OFFLINE, bez zależności (własny mini-czytnik xlsx). Node tylko do tego skryptu;
 * aplikacja go nie referuje — wynik wczytuje się ręcznie w UI (Wczytaj).
 *
 * KLUCZOWE: identyfikator budynku (`id` w configu) to DOKŁADNA wartość z wiersza 13 raportu
 * (np. "4", "14a", "05") — różna w każdej grupie węzłów, alfanumeryczna, z lukami. Preflight wypisuje
 * wszystkie dostępne id i PRZERYWA, gdy któregoś z Twoich brak (ochrona przed literówką).
 */
const fs = require('fs'), zlib = require('zlib'), path = require('path');

/* ───────────────────────── mini-czytnik xlsx (store + deflate) ───────────────────────── */
function zipEntries(buf){let p=buf.length-22;while(p>=0&&buf.readUInt32LE(p)!==0x06054b50)p--;if(p<0)throw new Error('brak EOCD');const n=buf.readUInt16LE(p+10);let off=buf.readUInt32LE(p+16);const out={};for(let i=0;i<n;i++){if(buf.readUInt32LE(off)!==0x02014b50)throw new Error('zły wpis CD');const method=buf.readUInt16LE(off+10);const csize=buf.readUInt32LE(off+20);const nameLen=buf.readUInt16LE(off+28);const extraLen=buf.readUInt16LE(off+30);const cmtLen=buf.readUInt16LE(off+32);const lho=buf.readUInt32LE(off+42);const name=buf.toString('utf8',off+46,off+46+nameLen);const lnl=buf.readUInt16LE(lho+26),lel=buf.readUInt16LE(lho+28);const dStart=lho+30+lnl+lel;out[name]={method,raw:buf.slice(dStart,dStart+csize)};off+=46+nameLen+extraLen+cmtLen;}return out;}
const entryText=e=>(e.method===8?zlib.inflateRawSync(e.raw):e.raw).toString('utf8');
function parseShared(xml){const out=[];let m;const re=/<si>([\s\S]*?)<\/si>/g;while((m=re.exec(xml))){let t='',tm;const tr=/<t[^>]*>([\s\S]*?)<\/t>/g;while((tm=tr.exec(m[1])))t+=tm[1];out.push(t.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&'));}return out;}
// Komórki arkusza: ref → zapisana wartość (<v>). Dodatkowo NIEWYLICZALNA (for…in jej nie widzi)
// właściwość `_f`: ref → tekst formuły; formuły współdzielone (t="shared", w komórce tylko si=)
// rozwijane z formuły głównej z przesunięciem względnych odwołań — potrzebne do przeliczania (recalc).
function parseCells(xml,shared){
  const cells={},form={},master={},pend=[];let m;const re=/<c ([^>]*?)\/>|<c ([^>]*)>([\s\S]*?)<\/c>/g;
  while((m=re.exec(xml))){if(m[1]!==undefined)continue;const attrs=m[2],inner=m[3];const rm=attrs.match(/r="([A-Z]+\d+)"/);if(!rm)continue;const ref=rm[1];
    const fm=inner.match(/<f([^>]*)>([\s\S]*?)<\/f>|<f([^>]*)\/>/);
    if(fm){const fa=fm[1]!==undefined?fm[1]:fm[3],ft=fm[2]!==undefined?unxml(fm[2]):'';const si=(fa.match(/si="(\d+)"/)||[])[1];
      if(ft){form[ref]=ft;if(si!==undefined)master[si]=ref;}else if(si!==undefined)pend.push([ref,si]);}
    const tm=attrs.match(/t="(\w+)"/);const vm=inner.match(/<v>([\s\S]*?)<\/v>/);if(!vm)continue;let v=vm[1];if(tm&&tm[1]==='s')v=shared[parseInt(v,10)];cells[ref]=v;}
  for(const [ref,si] of pend){const mr=master[si];if(!mr)continue;const a=mr.match(/^([A-Z]+)(\d+)$/),b=ref.match(/^([A-Z]+)(\d+)$/);form[ref]=shiftRefs(form[mr],colNum(b[1])-colNum(a[1]),+b[2]-+a[2]);}
  Object.defineProperty(cells,'_f',{value:form});
  return cells;
}
function loadCells(file){const e=zipEntries(fs.readFileSync(file));const shared=parseShared(entryText(e['xl/sharedStrings.xml']));return parseCells(entryText(e['xl/worksheets/sheet1.xml']),shared);}

/* ───────────────────────── przeliczanie formuł ─────────────────────────
 * Plik xlsx przechowuje obok formuły jej OSTATNI ZAPISANY wynik (<v>). Excel przelicza formuły przy
 * otwarciu, więc pokazuje dobrze — ale zapisany wynik bywa nieaktualny (plik zapisany bez pełnego
 * przeliczenia). Przypadek XI 2026, EA3/N02, BZ-1: stan końcowy LC1 wpisany (15420,87), a zapisane
 * „Różnica" = −15267,24 i CO = −15298,66 (jak przy pustym stanie) → importer dawał 0 zamiast 122,21 GJ.
 * Dlatego liczby czytamy „jak Excel": formułę przeliczamy rekurencyjnie od wartości wpisanych
 * (pusta komórka = 0). Obsługiwane: odwołania, liczby, + − * / ^, ( ), porównania, SUM/MAX/MIN/
 * ABS/ROUND/IF (także na zakresach). Formuła spoza tego zestawu (albo odwołanie do tekstu) →
 * null → wołający bierze zapisany wynik (jak dawniej). Audyt raportów 2020-01…2026-11: wszystkie
 * formuły „Różnica" (R-R, MAX(0,R-R), MAX(0,R-R-R), szacunki typu 116.43*0.83) są przeliczalne. */
const unxml=s=>s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');
const colNum=c=>c.split('').reduce((s,ch)=>s*26+ch.charCodeAt(0)-64,0);
const colLet=n=>{let s='';while(n>0){const r=(n-1)%26;s=String.fromCharCode(65+r)+s;n=Math.floor((n-1)/26);}return s;};
const REF_RE=/(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\d(])/g;
const shiftRefs=(f,dc,dr)=>f.replace(REF_RE,(m,ac,c,ar,r)=>(ac?ac+c:colLet(colNum(c)+dc))+(ar?ar+r:String(+r+dr)));
const FN={__sum:(...a)=>a.flat().reduce((s,x)=>s+x,0),__max:(...a)=>Math.max(...a.flat()),__min:(...a)=>Math.min(...a.flat()),
          __abs:x=>Math.abs(x),__round:(x,d)=>{const p=10**(d||0);return Math.sign(x)*Math.round(Math.abs(x)*p)/p;},__if:(c,a,b)=>c?a:(b===undefined?false:b)};
// Przeliczona wartość komórki z formułą albo null (brak formuły / nieprzeliczalna).
function recalc(cells,ref){
  const F=cells._f;if(!F||!(ref in F))return null;
  if(!cells._m)Object.defineProperty(cells,'_m',{value:{}});
  const memo=cells._m;
  const val=r=>{r=r.replace(/\$/g,'');if(r in memo)return memo[r];memo[r]=NaN;              // NaN chwilowo = ochrona przed cyklem
    let v;if(r in F)v=evalF(F[r]);else{const x=cells[r];v=(x===undefined||x==='')?0:Number(x);}
    return memo[r]=Number.isFinite(v)?v:NaN;};
  const rng=(a,b)=>{const p=a.replace(/\$/g,'').match(/^([A-Z]+)(\d+)$/),q=b.replace(/\$/g,'').match(/^([A-Z]+)(\d+)$/);const out=[];
    for(let c=colNum(p[1]);c<=colNum(q[1]);c++)for(let r=+p[2];r<=+q[2];r++)out.push(val(colLet(c)+r));return out;};
  function evalF(f){
    if(!/^[A-Z0-9$+\-*/^().,:<>=\s]*$/i.test(f))return NaN;
    const js=f.replace(/(\$?[A-Z]{1,3}\$?\d+):(\$?[A-Z]{1,3}\$?\d+)/g,(m,a,b)=>'['+rng(a,b).join(',')+']')
      .replace(REF_RE,m=>'('+val(m)+')')
      .replace(/\b(SUM|MAX|MIN|ABS|ROUND|IF)\(/gi,(m,n)=>'__'+n.toLowerCase()+'(')
      .replace(/\^/g,'**').replace(/<>/g,'!=').replace(/([^<>!=])=(?!=)/g,'$1==');
    if(/[A-Za-z_]/.test(js.replace(/__(sum|max|min|abs|round|if)\(|NaN|\d[eE][+-]?\d+/g,'')))return NaN;   // nieobsługiwana funkcja/nazwa
    try{return Number(Function(...Object.keys(FN),'return ('+js+');')(...Object.values(FN)));}catch(e){return NaN;}
  }
  const v=val(ref);return Number.isFinite(v)?v:null;
}
// Liczba z komórki „jak w Excelu": formuła → przeliczona (gdy się da), inaczej zapisana wartość.
// onDiff(cached, calc, formula) — gdy zapisany wynik różni się od przeliczonego (> 0,005).
function cellNum(cells,ref,onDiff){const cached=num(cells[ref]);const calc=recalc(cells,ref);if(calc===null)return cached;
  if(onDiff&&(cached===null||Math.abs(calc-cached)>0.005))onDiff(cached,calc,cells._f[ref]);return calc;}

/* ───────────────────────── helpery ───────────────────────── */
const rowNum=ref=>+ref.match(/\d+$/)[0];
const colLetter=ref=>ref.match(/^[A-Z]+/)[0];
const num=v=>{if(v===undefined||v===null)return null;const n=Number(v);return Number.isFinite(n)?n:null;};
const round2=x=>Math.round(x*100)/100;
const round1=x=>Math.round(x*10)/10;
function findRowByLabel(cells,cols,test){for(const ref in cells){if(!cols.includes(colLetter(ref)))continue;if(test(String(cells[ref])))return rowNum(ref);}return null;}
// mapa id(R13)->kolumna; pomija "Razem". UWAGA: id NIE jest unikalne w obrębie grupy węzłów —
// np. EA3/N02 ma „Bat. Zoś. 3" i „Sz. Szer. 3" (oba R13=3, różne R12). Ta mapa nadpisuje
// kolizje (ostatnia kolumna wygrywa) — używaj jej tylko gdy id na pewno unikalne. Do
// rozróżniania budynków stosuj r13List + resolveCols (uwzględniają ulicę z R12).
function r13Map(cells){const out={};for(const ref in cells){if(rowNum(ref)!==13)continue;const v=String(cells[ref]).trim();if(!v||/^razem$/i.test(v))continue;out[v]=colLetter(ref);}return out;}
// pełna lista kolumn budynków: {id (R13), col, street (R12)}; pomija "Razem". Zachowuje
// WSZYSTKIE kolumny, także o powtórzonym id — disambiguacja po ulicy w resolveCols.
function r13List(cells){const out=[];for(const ref in cells){if(rowNum(ref)!==13)continue;const id=String(cells[ref]).trim();if(!id||/^razem$/i.test(id))continue;const col=colLetter(ref);out.push({id,col,street:cells[col+'12']!=null?String(cells[col+'12']).trim():''});}return out.sort((a,b)=>a.col<b.col?-1:a.col>b.col?1:0);}
// kolumny pasujące do budynku: filtruj po id, a gdy >1 i podano b.street — zawęź ulicą (substring).
// Zwraca tablicę (0 = brak, 1 = OK, >1 = niejednoznaczne → wołający zgłasza błąd).
function resolveCols(list,b){let c=list.filter(e=>e.id===String(b.id));if(c.length>1&&b.street)c=c.filter(e=>e.street&&e.street.includes(b.street));return c;}
// "Różnica" licznika: wiersz+2 (Różnica), fallback końcowy-początkowy (legalizacja → tekst w +0/+1).
// get(ref) → liczba|null: domyślnie zapisana wartość; build podaje cellNum (formuły przeliczone).
function meterDiff(cells,anchorRow,col,get){get=get||(r=>num(cells[r]));const v2=get(col+(anchorRow+2));if(v2!==null)return v2;const v0=get(col+anchorRow),v1=get(col+(anchorRow+1));if(v0!==null&&v1!==null)return v1-v0;return null;}

// kotwice wspólne dla wszystkich grup węzłów ZWM/ECO (zweryfikowane: EA1/N01, EA2/N01, EA3/N03, EA4/N06)
function anchors(cells){
  return {
    pow:  findRowByLabel(cells,['C'], s=>s.includes('Powierzchnia budynku')),
    cwu:  findRowByLabel(cells,['B'], s=>s.includes('(LC2)')),       // +2 = Różnica CWU [GJ]
    co:   findRowByLabel(cells,['B'], s=>s.includes('(LC1-LC2)')),   // +2 = Różnica CO  [GJ]
    // wodomierz zimnej wody: GR(EA1/N01) ma "(LC3)", pozostałe grupy "(W2)" — kotwiczymy po
    // wspólnym "wody zimn" (NIE łapie "Wodomierz uzupełnienia zładu CO"). +2 = Różnica woda [m3]
    woda: findRowByLabel(cells,['B'], s=>s.includes('wody zimn')),
    temp: findRowByLabel(cells,['C'], s=>s.includes('Średnia temperatura zewnętrzna')),
    advCO:findRowByLabel(cells,['C'], s=>s.includes('Stawka za zmienny składnik CO')),
    advCWU:findRowByLabel(cells,['C'], s=>s.includes('Stawka za zmienny składnik CWU')),
    cena: findRowByLabel(cells,['I','J','K','A','B','C'], s=>s.includes('Cena ciepła zmienna')),
  };
}
// Kotwice OPCJONALNE: stawki zaliczek pojawiły się w raportach dopiero od 2020-07
// (wcześniejsze raporty to czyste zużycie/koszty). Ich brak NIE jest błędem — wtedy
// po prostu nie emitujemy advances dla danego miesiąca. Reszta kotwic jest wymagana.
const OPTIONAL_ANCHORS=new Set(['advCO','advCWU']);

/* ───────────────────────── ścieżki/iteracja ───────────────────────── */
function parseYM(s){const m=String(s).match(/^(\d{4})-(\d{1,2})$/);if(!m)throw new Error('zła data: '+s);return{y:+m[1],m:+m[2]};}
function monthsBetween(from,to){const a=parseYM(from),b=parseYM(to);const out=[];let y=a.y,m=a.m;while(y<b.y||(y===b.y&&m<=b.m)){out.push({y,m,key:`${y}-${String(m).padStart(2,'0')}`});m++;if(m>12){m=1;y++;}}return out;}
// node "EA1/N01" → { ea:"EA1", prefix:"raport_pracy_ea1_n01" }
function nodeParts(node){const ea=node.split('/')[0];const prefix='raport_pracy_'+node.toLowerCase().replace(/\//g,'_');return{ea,prefix};}
function reportDir(root,node,y,m){const{ea}=nodeParts(node);const mm=String(m).padStart(2,'0');return `${root}/Raporty za ${y}.${mm}/ZWM/${ea}`;}
// Nazwa pliku zmieniała się w czasie: ≥2023 „raport_pracy_ea1_n01_RRRR_MM.xlsx";
// ≤2022 „Raport pracy węzłów - EA1-N01-GR - RRRR.MM.xlsx" (+ narastające „… RRRR.01-MM.xlsx" — POMIJAĆ).
// Rozwiązujemy po LISTINGU folderu: bierzemy plik kończący się na RRRR_MM.xlsx lub RRRR.MM.xlsx
// (oba jednoznacznie wskazują pojedynczy miesiąc; zakres „01-07" kończy się inaczej, więc odpada),
// z pominięciem _ytd. Zwraca pełną ścieżkę albo null (brak pliku).
function reportPath(root,node,y,m){
  const dir=reportDir(root,node,y,m);
  if(!fs.existsSync(dir))return null;
  const mm=String(m).padStart(2,'0');
  const sufNew=`_${y}_${mm}.xlsx`, sufOld=`${y}.${mm}.xlsx`;
  // Katalog ZWM/EA<x> zawiera pliki WIELU grup węzłów (n01..n04) na ten sam miesiąc —
  // filtruj po konkretnej grupie: nowy format „..._ea2_n02_...", stary „...-EA2-N02-...".
  const tokNew=node.toLowerCase().replace(/\//g,'_'); // ea2_n02
  const tokOld=node.toLowerCase().replace(/\//g,'-'); // ea2-n02
  const files=fs.readdirSync(dir).filter(f=>{
    const lf=f.toLowerCase();
    if(!lf.endsWith('.xlsx')||lf.includes('ytd'))return false;
    if(!(f.endsWith(sufNew)||f.endsWith(sufOld)))return false;
    return lf.includes(tokNew)||lf.includes(tokOld);
  });
  return files.length?dir+'/'+files[0]:null;
}

/* ───────────────────────── PREFLIGHT ───────────────────────── */
// Sprawdza na próbce miesięcy: czy każdy żądany `id` jest w R13, czy kotwice istnieją.
// Wypisuje WSZYSTKIE dostępne id (żebyś zobaczył literówkę/brak). Zwraca liczbę błędów twardych.
function preflight(cfg){
  const months=monthsBetween(cfg.from,cfg.to);
  const sample=[months[0],months[months.length-1]].filter((v,i,a)=>a.indexOf(v)===i);
  let hard=0;
  console.log('═══ PREFLIGHT ═══');
  console.log('Zakres:',cfg.from,'…',cfg.to,'  ('+months.length+' mies.)   Plik wynikowy:',cfg.outFile);
  if(cfg.tariffPrices)console.log('Taryfa (tariffPrices, cena ciepła [zł/GJ]):',Object.entries(cfg.tariffPrices).map(([k,v])=>k+' → '+v).join(', ')||'—');
  // globalna unikalność nazw
  const names=cfg.sources.flatMap(s=>s.buildings.map(b=>b.name));
  const dup=names.filter((n,i)=>names.indexOf(n)!==i);
  if(dup.length){console.log('  ✗ Zduplikowane nazwy budynków:',[...new Set(dup)].join(', '));hard++;}
  for(const n of names){
    if(n.includes('|')){console.log('  ✗ Nazwa zawiera "|" (kolizja z kluczem advances):',n);hard++;}
    if(n==='__laczne__'){console.log('  ✗ Nazwa koliduje z sentinelem jednostki łącznej:',n);hard++;}
  }
  for(const src of cfg.sources){
    console.log('\n— źródło: grupa węzłów '+src.node+' —');
    for(const sm of sample){
      const f=reportPath(cfg.root,src.node,sm.y,sm.m);
      if(!f){console.log('  ['+sm.key+'] ✗ BRAK PLIKU w: '+reportDir(cfg.root,src.node,sm.y,sm.m));hard++;continue;}
      const cells=loadCells(f);
      const list=r13List(cells);
      const a=anchors(cells);
      const missReq=Object.entries(a).filter(([k,v])=>v==null&&!OPTIONAL_ANCHORS.has(k)).map(([k])=>k);
      const missOpt=Object.entries(a).filter(([k,v])=>v==null&&OPTIONAL_ANCHORS.has(k)).map(([k])=>k);
      console.log('  ['+sm.key+'] dostępne kolumny w R13: '+list.map(e=>e.col+'→id"'+e.id+'"'+(e.street?' ['+e.street+']':'')).join('  '));
      // ostrzeż o powtórzonych id (wymagają pola `street` w configu do rozróżnienia)
      const idCount={};list.forEach(e=>idCount[e.id]=(idCount[e.id]||0)+1);
      const dupIds=Object.keys(idCount).filter(id=>idCount[id]>1);
      if(dupIds.length)console.log('           ⚠ powtórzone id (rozróżnij polem street): '+dupIds.map(id=>'"'+id+'" ×'+idCount[id]).join(', '));
      if(missReq.length){console.log('           ✗ brak kotwic wymaganych: '+missReq.join(', '));hard++;}
      if(missOpt.length){console.log('           ⚠ brak kotwic opcjonalnych (stawki — pominę te miesiące): '+missOpt.join(', '));}
      for(const b of src.buildings){
        const cands=resolveCols(list,b);
        if(cands.length===1){console.log('           ✓ '+b.name+'  id="'+b.id+'"'+(b.street?' ['+b.street+']':'')+'  → '+cands[0].col);}
        else if(cands.length===0){console.log('           ✗ '+b.name+'  id="'+b.id+'"'+(b.street?' ['+b.street+']':'')+'  → BRAK W RAPORCIE!');hard++;}
        else{console.log('           ✗ '+b.name+'  id="'+b.id+'"  → NIEJEDNOZNACZNE ('+cands.map(c=>c.col+(c.street?' ['+c.street+']':'')).join(', ')+') — dodaj `street` w configu');hard++;}
      }
    }
  }
  console.log('\nPREFLIGHT:',hard?('✗ '+hard+' błąd(ów) twardych — przerwij i popraw config'):'✓ OK');
  return hard;
}

/* ───────────────────────── BUILD ───────────────────────── */
function build(cfg){
  const months=monthsBetween(cfg.from,cfg.to);
  const records=[], prices={}, temps={}, advances={}, areas={};
  const issues=[];
  let recalcTiny=0; // formuły, których zapisany wynik różnił się od przeliczonego o ≤ 0,1 (zaokrąglenia)
  const order=[]; // kolejność budynków (źródło-major) do sortowania i m01Cols
  for(const src of cfg.sources) for(const b of src.buildings) order.push(b.name);

  for(const mo of months){
    const tCollect=[]; // temperatury wszystkich żądanych budynków (do wspólnej średniej)
    let priceSet=false;
    for(const src of cfg.sources){
      const f=reportPath(cfg.root,src.node,mo.y,mo.m);
      if(!f){issues.push(`${mo.key} [${src.node}]: BRAK PLIKU`);continue;}
      const cells=loadCells(f);
      const list=r13List(cells);
      const a=anchors(cells);
      const missReq=Object.entries(a).filter(([k,v])=>v==null&&!OPTIONAL_ANCHORS.has(k)).map(([k])=>k);
      if(missReq.length) issues.push(`${mo.key} [${src.node}]: brak wymaganych kotwic: ${missReq.join(', ')}`);
      // liczby „jak w Excelu" (formuły przeliczone); nieaktualny zapisany wynik > 0,1 → PROBLEMY
      const cn=ref=>cellNum(cells,ref,(cached,calc,fx)=>{
        if(cached!==null&&Math.abs(calc-cached)<=0.1){recalcTiny++;return;}
        issues.push(`${mo.key} [${src.node}] ${ref}: zapisany wynik formuły ${cached} ≠ po przeliczeniu ${Math.round(calc*1000)/1000} (=${fx}) — wzięto przeliczony (${path.basename(f)})`);
      });

      // cena (wspólna na miesiąc) — z pierwszego źródła, które ją ma
      if(!priceSet && a.cena!=null){
        let cv=null;for(const c of ['L','K','J','M','N','G','H','I']){const x=cn(c+a.cena);if(x!==null){cv=x;break;}}
        if(cv!==null){prices[mo.key]=round2(cv);priceSet=true;}
      }
      for(const b of src.buildings){
        const cands=resolveCols(list,b);
        if(cands.length===0){issues.push(`${mo.key} [${src.node}]: brak kolumny dla ${b.name} (id="${b.id}"${b.street?', street="'+b.street+'"':''})`);continue;}
        if(cands.length>1){issues.push(`${mo.key} [${src.node}]: NIEJEDNOZNACZNE id="${b.id}" dla ${b.name} (${cands.map(c=>c.col).join(',')}) — dodaj street`);continue;}
        const col=cands[0].col;
        if(a.temp!=null){const t=cn(col+a.temp);if(t!==null)tCollect.push(t);}
        const area = a.pow!=null?cn(col+a.pow):null;
        const coGj = a.co!=null?meterDiff(cells,a.co,col,cn):null;
        const cwuGj= a.cwu!=null?meterDiff(cells,a.cwu,col,cn):null;
        const woda = a.woda!=null?meterDiff(cells,a.woda,col,cn):null;
        const advCO = a.advCO!=null?cn(col+a.advCO):null;
        const advCWU= a.advCWU!=null?cn(col+a.advCWU):null;
        if(area!==null)areas[b.name]=round2(area); // ostatni miesiąc nadpisze → wartość bieżąca
        if(coGj!==null||area!==null) records.push({building:b.name,medium:'CO', year:mo.y,month:mo.m,gj:round2(Math.max(0,coGj??0)), qty:area!==null?round2(area):0});
        if(cwuGj!==null||woda!==null) records.push({building:b.name,medium:'CWU',year:mo.y,month:mo.m,gj:round2(Math.max(0,cwuGj??0)),qty:woda!==null?round2(woda):0});
        if(advCO!==null) advances[`${b.name}|CO|${mo.key}`]=round2(advCO);
        if(advCWU!==null)advances[`${b.name}|CWU|${mo.key}`]=round2(advCWU);
      }
    }
    if(tCollect.length) temps[mo.key]=round1(tCollect.reduce((p,c)=>p+c,0)/tCollect.length);
  }
  if(recalcTiny) issues.push(`przeliczone formuły z zapisanym wynikiem różnym o ≤ 0,1 (zaokrąglenia; wzięto przeliczone): ${recalcTiny}`);

  // Przeniesienie ostatniej stawki na miesiące PO `to` (np. trwający miesiąc bez raportu).
  // Spółdzielnia nie zmienia stawki w trwającym miesiącu, a raportu jeszcze nie ma → kopiujemy
  // ostatnią dostępną stawkę per budynek|medium. Dotyczy TYLKO advances (brak rekordów/cen/temp
  // dla tych miesięcy). Czyni build w pełni odtwarzalnym (koniec ręcznego dopisywania 2026-06).
  if(cfg.carryAdvanceTo){
    const extra=monthsBetween(cfg.to,cfg.carryAdvanceTo).slice(1); // miesiące ściśle po `to`
    for(const b of order) for(const med of ['CO','CWU']){
      let last=null;
      for(const mo of months){const k=`${b}|${med}|${mo.key}`;if(k in advances)last=advances[k];}
      if(last===null)continue; // brak jakiejkolwiek stawki (np. stare miesiące) → nie wymyślamy
      for(const mo of extra){const k=`${b}|${med}|${mo.key}`;if(!(k in advances))advances[k]=last;}
    }
  }

  // Ceny ciepła z taryfy (`tariffPrices: {'RRRR-MM': zł/GJ}`) — zmiana taryfy znana z góry, zanim
  // przyjdzie raport (np. od 2026-12). Wpis uzupełnia cenę TYLKO tam, gdzie raport jej nie dał
  // (w praktyce miesiące po `to`); gdy raport ma cenę, raport wygrywa, a rozbieżność trafia do
  // PROBLEMÓW (taryfa w configu nieaktualna albo raport błędny). W aplikacji cena ma carry-forward
  // (P.getPrice), więc wystarczy wpis miesiąca zmiany — obowiązuje do następnego wpisu.
  if(cfg.tariffPrices){
    const abs=ym=>{const p=parseYM(ym);return p.y*12+p.m;};
    for(const [k,v] of Object.entries(cfg.tariffPrices)){
      if(!/^\d{4}-\d{2}$/.test(k)||typeof v!=='number'||!(v>0)){issues.push(`tariffPrices: zły wpis ${k}=${v} (oczekiwane 'RRRR-MM': liczba > 0)`);continue;}
      if(abs(k)<abs(cfg.from))continue; // przed zakresem — nie dotyczy tego importu
      if(!(k in prices))prices[k]=round2(v);
      else if(prices[k]!==round2(v))issues.push(`${k}: cena z raportu ${prices[k]} ≠ taryfa w configu ${round2(v)} — wzięto raport`);
    }
  }

  // sort: źródło/budynek-major, miesiąc rosnąco, CO przed CWU; przenumerowanie id
  const medOrd={CO:0,CWU:1};
  records.sort((x,y)=>{
    if(x.building!==y.building)return order.indexOf(x.building)-order.indexOf(y.building);
    const xm=x.year*12+x.month, ym=y.year*12+y.month;
    if(xm!==ym)return xm-ym;
    return medOrd[x.medium]-medOrd[y.medium];
  });
  const recordsOut=records.map((r,i)=>({id:'r'+(i+1),building:r.building,medium:r.medium,year:r.year,month:r.month,gj:r.gj,qty:r.qty}));
  const sortObj=o=>Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]]));

  const lastY=parseYM(cfg.to).y;
  // Jednostka łączna w M04: grupy rozliczane WSPÓLNĄ stawką (kalkulator → Budynek = „Łącznie").
  // `mergedAdvances:true` w configu ustawia domyślny wybór M04 na sentinel P.MERGED ('__laczne__').
  // cfg.state.m04Building (jeśli podane) i tak ma pierwszeństwo (Object.assign niżej).
  const MERGED='__laczne__';
  const m04Default=cfg.mergedAdvances?MERGED:order[0];
  const out={
    app:'kalkulator-zaliczek', version:'1.0.0', savedAt:new Date().toISOString(),
    state:Object.assign({
      medium:'CO', building:order[0], asOfYear:lastY, asOfMonth:parseYM(cfg.to).m, horizon:'current',
      periodStartCO:1, periodStartCWU:1,
      m01Cols:order.slice(),
      m01From:{year:parseYM(cfg.from).y,month:parseYM(cfg.from).m},
      m01To:{year:lastY+1,month:12},
      m02Metric:'co_gj', m02Building:order[0], m02Method:'hdd', hddCity:'opole', m02HddP:80, cwuBasis:'intensity',
      m04Building:m04Default, m04View:'co',
      priceTrendMonths:0          // M05: okno trendu ceny (0 = bez trendu); configi nadpisują przez `state`
    }, cfg.state||{}),
    records:recordsOut, prices:sortObj(prices), temps:sortObj(temps), advances:sortObj(advances),
    areas:Object.fromEntries(order.filter(b=>b in areas).map(b=>[b,areas[b]]))
  };
  return {out,issues,order};
}

/* ───────────────────────── WALIDACJA (regresja względem istniejącego JSON) ───────────────────────── */
function validate(out,old,oldLabel){
  if(!old){console.log('Walidacja pominięta (brak referencji '+oldLabel+')');return;}
  let diffs=0;const cmp=(l,a,b)=>{if(JSON.stringify(a)!==JSON.stringify(b)){if(diffs<40)console.log('  DIFF',l,'old=',a,'new=',b);diffs++;}};
  const common=Object.keys(out.areas).filter(b=>old.areas&&b in old.areas);
  for(const b of common)cmp('areas.'+b,old.areas[b],out.areas[b]);
  for(const k of Object.keys(old.prices||{}))cmp('price '+k,old.prices[k],out.prices[k]);
  for(const k of Object.keys(old.temps||{}))cmp('temp '+k,old.temps[k],out.temps[k]);
  for(const k of Object.keys(old.advances||{})){const b=k.split('|')[0];if(common.includes(b))cmp('adv '+k,old.advances[k],out.advances[k]);}
  const idx=m=>{const o={};for(const r of m)o[`${r.building}|${r.medium}|${r.year}|${r.month}`]=r;return o;};
  const ni=idx(out.records);
  for(const r of (old.records||[])){if(!common.includes(r.building))continue;const k=`${r.building}|${r.medium}|${r.year}|${r.month}`;const n=ni[k];if(!n){cmp('rec MISSING '+k,r,undefined);continue;}cmp('rec gj '+k,r.gj,n.gj);cmp('rec qty '+k,r.qty,n.qty);}
  console.log('Walidacja vs '+oldLabel+' (budynki: '+(common.join(', ')||'—')+'):',diffs===0?'✓ identyczne':('✗ '+diffs+' różnic'));
}

/* ───────────────────────── main ───────────────────────── */
function main(){
  const args=process.argv.slice(2);
  const checkOnly=args.includes('--check');
  const cfgArg=args.find(a=>!a.startsWith('--'));
  if(!cfgArg){
    const avail=fs.readdirSync(__dirname).filter(f=>/^config-.*\.js$/.test(f));
    console.log('⛔ Podaj config, np.:  node import/build-import.js config-ea1-n01-gr.js [--check]');
    console.log('Dostępne configi:'+(avail.length?'\n  '+avail.join('\n  '):' (brak — utwórz config-<eaX-nYY>-<skrót>.js)'));
    process.exit(1);
  }
  // config szukany najpierw w import/ (sama nazwa), potem jako podana ścieżka
  const local=path.join(__dirname,cfgArg);
  const cfgPath=fs.existsSync(local)?local:path.resolve(cfgArg);
  const cfg=require(cfgPath);

  const hard=preflight(cfg);
  if(hard>0){console.log('\n⛔ Przerwano — popraw config i uruchom ponownie.');process.exit(1);}
  if(checkOnly){console.log('\n(--check) Preflight OK, plik NIE zapisany.');return;}

  // referencja do walidacji wczytana PRZED nadpisaniem (może wskazywać outFile → regresja vs poprzedni build)
  let refSnap=null, refLabel=null;
  if(cfg.validateAgainst){
    refLabel=path.basename(cfg.validateAgainst);
    const refPath=path.isAbsolute(cfg.validateAgainst)?cfg.validateAgainst:path.join(__dirname,cfg.validateAgainst);
    try{refSnap=JSON.parse(fs.readFileSync(refPath,'utf8'));}catch(e){refLabel+=' (brak/nieczytelny)';}
  }

  const {out,issues,order}=build(cfg);
  const outFile=path.isAbsolute(cfg.outFile)?cfg.outFile:path.join(__dirname,cfg.outFile);
  fs.writeFileSync(outFile,JSON.stringify(out,null,2),'utf8');

  console.log('\n═══ BUILD ═══');
  console.log('Zapisano:',outFile);
  console.log('budynki:',order.length,' records:',out.records.length,' prices:',Object.keys(out.prices).length,' temps:',Object.keys(out.temps).length,' advances:',Object.keys(out.advances).length);
  console.log('areas:',JSON.stringify(out.areas));
  const cov={};for(const r of out.records)(cov[r.building]=cov[r.building]||new Set()).add(r.year+'-'+r.month);
  for(const b of order)console.log('   ',b,'mies.:',cov[b]?cov[b].size:0);
  if(issues.length){console.log('\nPROBLEMY ('+issues.length+'):');issues.slice(0,30).forEach(s=>console.log('  -',s));if(issues.length>30)console.log('  … +'+(issues.length-30));}else console.log('\nBrak problemów.');
  if(cfg.validateAgainst){console.log();validate(out,refSnap,refLabel);}
}
if(require.main===module)main();
else module.exports={loadCells,parseCells,recalc,cellNum,meterDiff,anchors,r13Map,r13List,resolveCols,colLetter,findRowByLabel,reportPath,reportDir,monthsBetween};
