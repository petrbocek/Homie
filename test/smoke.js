/*
 * Smoke test appky – Chromium + Playwright, Supabase je kompletně mockovaný.
 *
 *   node test/smoke.js
 *
 * Nepotřebuje síť ani živou databázi. Ověřuje přihlašovací hradbu,
 * escapování výstupu, CRUD peněženek a model deníku (skutečnost + plán).
 */
const {chromium}=require('playwright');

const SB='https://fcycbzbzhuslmkfbgryb.supabase.co';
const CHROME=process.env.CHROME_PATH||'/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const APP='file://'+require('path').resolve(__dirname,'..','index.html');
const M=new Date().toISOString().slice(0,7);
const d=n=>`${M}-${String(n).padStart(2,'0')}`;
// jiný měsíc, ale vždy ve stejném roce – v prosinci se vrací na leden
const M2=(()=>{const y=+M.slice(0,4),m=+M.slice(5,7);return `${y}-${String(m===12?1:m+1).padStart(2,'0')}`;})();
const d2=n=>`${M2}-${String(n).padStart(2,'0')}`;

// Data schválně obsahují HTML, uvozovky a nesmyslnou barvu – nic z toho
// se nesmí dostat do DOM jako kód.
const DB={
  osnova:[
    {id:1,nazev:'Mzda <script>alert(1)</script>',parent_id:null,typ:'prijem',kod:'1',poradi:0},
    {id:11,nazev:'Peta',parent_id:1,typ:null,kod:'1.1',poradi:0},
    {id:9,nazev:'Jídlo & <b>pití</b>',parent_id:null,typ:'vydaj',kod:'9',poradi:1},
    {id:91,nazev:'Albert "levně"',parent_id:9,typ:null,kod:'9.1',poradi:0},
    {id:10,nazev:'Ostatni',parent_id:null,typ:'vydaj',kod:'10',poradi:2},
    // Kategorie, kam patří obojí — vklad i výběr. Musí se nabídnout
    // u příjmu i u výdaje; v datech schválně nemá záznam, ať nerozhodí
    // součty v Přehledu a v matici Rok.
    {id:7,nazev:'Sporeni',parent_id:null,typ:'obe',kod:'7',poradi:3},
    // Odtud bere Energie zaplacené částky. Internet je pod Zálohami taky,
    // ale do energií nepatří — kdyby se sčítal celý strom, bylo by to vidět.
    {id:20,nazev:'Zalohy',parent_id:null,typ:'vydaj',kod:'20',poradi:4},
    {id:21,nazev:'Elektrina',parent_id:20,typ:null,kod:'20.1',poradi:0},
    {id:22,nazev:'Vodne',parent_id:20,typ:null,kod:'20.2',poradi:1},
    {id:23,nazev:'Internet',parent_id:20,typ:null,kod:'20.3',poradi:2},
  ],
  penezenky:[{id:1,nazev:'Ucet <img src=x onerror=alert(2)>',pocatecni_zustatek:'10000.00',
              barva:'red;background:url(javascript:alert(3))'},
             {id:2,nazev:'Kreditka',pocatecni_zustatek:'0.00',barva:'#f0a860'},
             // Skrytá a prázdná — nesmí být v nabídkách ani v tabulce zůstatků.
             {id:3,nazev:'Stravenka',pocatecni_zustatek:'0.00',barva:'#a860f0',skryta:true}],
  zaznamy:[
    {id:100,datum:d(3),castka:'90000.00',typ:'prijem',typ_polozky:'skutecnost',kategorie_id:11,kde:'Demos',poznamka:null,penezenka_id:1},
    {id:101,datum:d(5),castka:'1200.00',typ:'vydaj',typ_polozky:'skutecnost',kategorie_id:91,kde:'Albert & <i>spol</i>',poznamka:'pozn "x" <hr>',penezenka_id:1},
    {id:102,datum:d(6),castka:'800.00',typ:'vydaj',typ_polozky:'skutecnost',kategorie_id:10,kde:'Action',poznamka:null,penezenka_id:1,pravidelna:true},
    // Příjem ve výdajové kategorii — Ostatni v reálných datech mívá obojí.
    // Bez toho projde i součet, který znaménko ignoruje a sčítá absolutní
    // hodnoty (za 9/2026 to dávalo 131 366 místo −17 326).
    {id:104,datum:d(2),castka:'3000.00',typ:'prijem',typ_polozky:'skutecnost',kategorie_id:10,kde:'Vratka',poznamka:null,penezenka_id:1},
    {id:200,datum:d(15),castka:'88000.00',typ:'prijem',typ_polozky:'plan',kategorie_id:11,kde:'Demos',poznamka:'Plat',penezenka_id:1},
    {id:201,datum:d(20),castka:'5000.00',typ:'vydaj',typ_polozky:'plan',kategorie_id:91,kde:'NA',poznamka:null,penezenka_id:1},
    {id:202,datum:d(25),castka:'3300.00',typ:'vydaj',typ_polozky:'plan',kategorie_id:null,kde:'Colliery',poznamka:'Bez kategorie',penezenka_id:1},
    // Jiný měsíc téhož roku, kvůli matici v záložce Rok: skutečnost přetáhla
    // plán, takže musí zčervenat. Bez peněženky, ať to nerozhodí zůstatek,
    // a mimo aktuální měsíc, ať to nerozhodí oddíly počítané po měsíci.
    {id:103,datum:d2(10),castka:'4000.00',typ:'vydaj',typ_polozky:'skutecnost',kategorie_id:10,kde:'Přetah',poznamka:null,penezenka_id:null},
    {id:203,datum:d2(12),castka:'1000.00',typ:'vydaj',typ_polozky:'plan',kategorie_id:10,kde:'Přetah plán',poznamka:null,penezenka_id:null},
    // Převod: splátka kreditky 2 000 Kč z Účtu. Obě nohy mají stejnou skupinu.
    // Do výdajů ani příjmů měsíce se počítat nesmí, do zůstatků peněženek ano.
    {id:300,datum:d(7),castka:'2000.00',typ:'vydaj',typ_polozky:'skutecnost',kategorie_id:10,
     kde:'Kreditka',poznamka:'splátka',penezenka_id:1,prevod_skupina:'u-test'},
    {id:301,datum:d(7),castka:'2000.00',typ:'prijem',typ_polozky:'skutecnost',kategorie_id:10,
     kde:'Ucet',poznamka:'splátka',penezenka_id:2,prevod_skupina:'u-test'},
    // Zaplacené energie. Datumy jsou fixní jako odečty, ne podle aktuálního
    // měsíce, a bez peněženky — jinak by rozhodily zůstatky i oddíly počítané
    // po měsíci. Elektřina měsíčně, voda jen jednou za čtvrtletí: prázdný
    // měsíc u vody je skutečná nula, ne chybějící údaj. Internet je pod
    // Zálohami taky a do energií se počítat nesmí.
    {id:400,datum:'2026-01-15',castka:'2000.00',typ:'vydaj',typ_polozky:'skutecnost',
     kategorie_id:21,kde:'Elektrina',poznamka:null,penezenka_id:null},
    {id:401,datum:'2026-02-15',castka:'2000.00',typ:'vydaj',typ_polozky:'skutecnost',
     kategorie_id:21,kde:'Elektrina',poznamka:null,penezenka_id:null},
    {id:402,datum:'2026-02-20',castka:'900.00',typ:'vydaj',typ_polozky:'skutecnost',
     kategorie_id:22,kde:'Vodarny',poznamka:'čtvrtletní faktura',penezenka_id:null},
    {id:403,datum:'2026-02-21',castka:'500.00',typ:'vydaj',typ_polozky:'skutecnost',
     kategorie_id:23,kde:'Internet',poznamka:null,penezenka_id:null},
    {id:404,datum:'2026-03-15',castka:'2000.00',typ:'vydaj',typ_polozky:'skutecnost',
     kategorie_id:21,kde:'Elektrina',poznamka:null,penezenka_id:null},
    {id:405,datum:'2026-04-15',castka:'2000.00',typ:'vydaj',typ_polozky:'skutecnost',
     kategorie_id:21,kde:'Elektrina',poznamka:null,penezenka_id:null},
    {id:406,datum:'2026-05-15',castka:'2000.00',typ:'vydaj',typ_polozky:'skutecnost',
     kategorie_id:21,kde:'Elektrina',poznamka:null,penezenka_id:null},
    {id:407,datum:'2026-06-15',castka:'2000.00',typ:'vydaj',typ_polozky:'skutecnost',
     kategorie_id:21,kde:'Elektrina',poznamka:null,penezenka_id:null},
  ],
  // Účtenky: vážené zboží, balení, sleva, HTML v názvu a nezařazená položka.
  uctenky:[
    {id:1,obchod:'Tesco',pobocka:'<b>Futurum</b>',datum:d(8),cas:'12:56:46',celkem:'150.00',sleva:'20.00',doklad:'A1',foto:null},
    {id:2,obchod:'Penny',pobocka:null,datum:d(9),cas:null,celkem:'30.00',sleva:'0.00',doklad:'B2',foto:'2026/2.jpg'},
  ],
  uctenky_polozky:[
    {id:1,uctenka_id:1,poradi:1,zbozi_id:1,kategorie_id:91,mnozstvi:'0.500',jednotka:'kg',cena:'120.00',sleva:'20.00',zaplaceno:'100.00',dph:'12.0'},
    {id:2,uctenka_id:1,poradi:2,zbozi_id:2,kategorie_id:91,mnozstvi:'2.000',jednotka:'ks',cena:'50.00',sleva:'0.00',zaplaceno:'50.00',dph:'12.0'},
    {id:3,uctenka_id:2,poradi:1,zbozi_id:3,kategorie_id:91,mnozstvi:'1.000',jednotka:'ks',cena:'30.00',sleva:'0.00',zaplaceno:'30.00',dph:'12.0'},
  ],
  zbozi:[
    {id:1,obchod:'Tesco',text_uctenky:'SUNKA',nazev:'Šunka <img src=x onerror=alert(5)>',druh_id:1,baleni:null,baleni_jednotka:null},
    {id:2,obchod:'Tesco',text_uctenky:'SALAM 100G',nazev:'Salám',druh_id:1,baleni:'100.000',baleni_jednotka:'g'},
    {id:3,obchod:'Penny',text_uctenky:'NECO',nazev:'Něco',druh_id:null,baleni:null,baleni_jednotka:null},
  ],
  druhy:[{id:1,nazev:'Uzeniny',kategorie_id:91}],
  // Odečty měřidel (#9). Datumy jsou schválně fixní — záložka Energie se
  // neváže na aktuální měsíc, bere posledních N odečtů. Třetí řádek je výměna
  // vodoměru: stav spadne ze 110 na 5 m³ a naivní odčítání by vyrobilo −105.
  energie_odecty:[
    {id:1,datum:'2026-01-31',voda:'100.00',t1:'1000.00',t2:'5000.00',
     vymena_vodomer:false,vymena_elektromer:false,poznamka:null,zdroj_radek:2},
    {id:2,datum:'2026-02-28',voda:'110.00',t1:'1050.00',t2:'5200.00',
     vymena_vodomer:false,vymena_elektromer:false,poznamka:null,zdroj_radek:3},
    {id:3,datum:'2026-03-31',voda:'5.00',t1:'1100.00',t2:'5400.00',
     vymena_vodomer:true,vymena_elektromer:false,poznamka:'nový vodoměr',zdroj_radek:4},
    {id:4,datum:'2026-04-30',voda:'12.00',t1:'1150.00',t2:'5600.00',
     vymena_vodomer:false,vymena_elektromer:false,poznamka:null,zdroj_radek:5},
  ],
  // Snímky čistého jmění (#10). Mezi 2021-02 a 2021-04 schválně chybí měsíc —
  // v reálných datech chybí prosinec 2022 a změna je pak za dvě období.
  sporeni:[
    {id:1,datum:'2021-01-01',penzijko:'100000.00',uniqua:'200000.00',amundi:'300000.00',
     garant:'0.00',hypoteka:'-2000000.00',pujcky:'-100000.00',
     akarta:null,ucet:null,rezerva:null,projekce:false,poznamka:null,zdroj_radek:2},
    {id:2,datum:'2021-02-01',penzijko:'110000.00',uniqua:'210000.00',amundi:'310000.00',
     garant:'0.00',hypoteka:'-1990000.00',pujcky:'-95000.00',
     akarta:'5000.00',ucet:'45000.00',rezerva:'20000.00',projekce:false,poznamka:null,zdroj_radek:3},
    {id:3,datum:'2021-04-01',penzijko:'120000.00',uniqua:'220000.00',amundi:'320000.00',
     garant:'0.00',hypoteka:'-1980000.00',pujcky:'-90000.00',
     akarta:'1000.00',ucet:'29000.00',rezerva:'20000.00',projekce:false,poznamka:null,zdroj_radek:4},
    {id:4,datum:'2021-05-01',penzijko:'130000.00',uniqua:'230000.00',amundi:'330000.00',
     garant:'0.00',hypoteka:'-1970000.00',pujcky:'-85000.00',
     akarta:'0.00',ucet:'40000.00',rezerva:'20000.00',projekce:true,poznamka:null,zdroj_radek:5},
  ],
  // Fondy pod sloupcem Investice. Součty za měsíc musí sedět na `uniqua` +
  // `amundi` ze snímku (500 000 / 520 000 / 540 000) — rozpad pod kliknutím
  // nemá být přibližný. Projekce 2021-05 fondy nemá, takže se nesmí stát
  // klikací. „Starý fond" končí v 2021-02 a „Nový fond" ve 2021-04 začíná,
  // takže 2021-04 je přesunový měsíc a změna se v něm nepočítá nikomu.
  // Půjčka sám sobě není investice: nemá výnos, jen splácení.
  fondy:[
    {id:1,nazev:'Akciovy fond',mesicni_vklad:'1000.00',poradi:1,druh:'fond',
     aktivni:true,barva:null,poznamka:null},
    {id:2,nazev:'Stary fond',mesicni_vklad:'0.00',poradi:2,druh:'fond',
     aktivni:false,barva:null,poznamka:null},
    {id:3,nazev:'Novy fond',mesicni_vklad:'0.00',poradi:3,druh:'fond',
     aktivni:true,barva:null,poznamka:null},
    {id:4,nazev:'Pujcka sam sobe',mesicni_vklad:'0.00',poradi:4,druh:'pujcka',
     aktivni:true,barva:null,poznamka:null},
    {id:5,nazev:'Fond bez stavu',mesicni_vklad:'0.00',poradi:5,druh:'fond',
     aktivni:true,barva:null,poznamka:null},
  ],
  fondy_stavy:[
    {id:1,fond_id:1,datum:'2021-01-01',hodnota:'290000.00'},
    {id:2,fond_id:2,datum:'2021-01-01',hodnota:'110000.00'},
    {id:3,fond_id:4,datum:'2021-01-01',hodnota:'100000.00'},
    {id:4,fond_id:1,datum:'2021-02-01',hodnota:'300000.00'},
    {id:5,fond_id:2,datum:'2021-02-01',hodnota:'120000.00'},
    {id:6,fond_id:4,datum:'2021-02-01',hodnota:'100000.00'},
    {id:7,fond_id:1,datum:'2021-04-01',hodnota:'310000.00'},
    {id:8,fond_id:3,datum:'2021-04-01',hodnota:'140000.00'},
    {id:9,fond_id:4,datum:'2021-04-01',hodnota:'90000.00'},
  ],
  // Půjčky pod sloupcem Půjčky. Součty sedí na `pujcky` ve snímku (−95 000 /
  // −90 000); 2021-01 rozpad nemá, takže se nesmí stát klikacím. Hodnoty jsou
  // v datech záporné, stejně jako součet ve snímku.
  zavazky:[
    {id:1,nazev:'Auto',veritel:'UniCredit',poradi:1,aktivni:true,poznamka:null},
    {id:2,nazev:'Konsolidace',veritel:'KB',poradi:2,aktivni:true,poznamka:null},
  ],
  zavazky_stavy:[
    {id:1,zavazek_id:1,datum:'2021-02-01',hodnota:'-65000.00'},
    {id:2,zavazek_id:2,datum:'2021-02-01',hodnota:'-30000.00'},
    {id:3,zavazek_id:1,datum:'2021-04-01',hodnota:'-60000.00'},
    {id:4,zavazek_id:2,datum:'2021-04-01',hodnota:'-30000.00'},
  ],
  // Druhé období je dávno skončené a nese HTML v datu „do" — nesmí se
  // vyrenderovat jako kód a nesmí se vybrat pro odečty z roku 2026.
  energie_cenik:[
    {id:2,platnost_od:'2015-01-01',platnost_do:'2015-11-30 <script>alert(9)</script>',
     vt:'4.00',nt:'2.00',mesicni_fix:'50.00',voda:'80.00',
     zaloha_elektrina:'1000.00',zaloha_voda:'300.00',poznamka:null},
    {id:1,platnost_od:'2015-12-01',platnost_do:null,
     vt:'6.00',nt:'3.00',mesicni_fix:'100.00',voda:'90.00',
     zaloha_elektrina:'2000.00',zaloha_voda:'500.00',poznamka:null},
  ],
};

const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');

// Strop PostgRESTu na počet řádků v jedné odpovědi (u Supabase bývá 1000).
const MAX_ROWS=1000;

const calls=[], fails=[];
let zpomal=false;          // zpomalit odpovědi na zaznamy (test souběžnosti)
let skryjPocet=false;      // neposlat expose-headers (test záložní cesty)
let dalsiId=900;           // id pro nově vytvořené řádky, unikátní napříč POSTy
const beh=[];              // [začátek, konec] každé zpomalené odpovědi
function check(name,ok,detail){
  if(!ok)fails.push(name);
  console.log((ok?'  ok   ':'  FAIL ')+name+((detail&&!ok)?('  << '+detail):''));
}
// toLocaleString('cs-CZ') odděluje tisíce pevnou mezerou
const txt=s=>String(s).replace(/[  ]/g,' ');

(async()=>{
const b=await chromium.launch({executablePath:CHROME});
const ctx=await b.newContext();
const pg=await ctx.newPage();
const errors=[];

// Zadávací formuláře jsou v dialogu. Před prací s polem si ho test otevře a
// před klikem mimo dialog ho zavře — stejně jako člověk, který se k tabulce
// pod otevřeným dialogem taky nedoklikne. Samotná mechanika dialogu (tlačítko
// otevře, ✕ / Escape / klik mimo zavřou, editace otevře) má vlastní sekci.
const vDlg=async sel=>{
  const akce=await pg.evaluate(s=>{
    const prekryv=()=>!!document.querySelector('.dlg-pozadi.open,.rozpad-pozadi.open');
    let el=null;
    // Playwright selektory jako .tab:text-is(…) nejsou platné CSS. Takové
    // míří vždy na stránku, ne na pole v dialogu, takže překryv patří zavřít.
    try{el=document.querySelector(s);}catch(e){return prekryv()?{zavri:true}:null;}
    if(!el)return prekryv()?{zavri:true}:null;
    const d=el.closest('.dlg-pozadi');
    if(d)return d.classList.contains('open')?null:{otevri:d.id};
    // Rozpad si jeho vlastní sekce řídí sama, do té se neplete.
    if(el.closest('.rozpad-pozadi'))return null;
    return prekryv()?{zavri:true}:null;
  },sel);
  if(!akce)return;
  if(akce.otevri)await pg.evaluate(i=>otevriDlg(i),akce.otevri);
  else await pg.evaluate(()=>{zavriDlg();zavriRozpad();});
  await pg.waitForTimeout(120);
};
const fill=async(sel,v)=>{await vDlg(sel);return pg.fill(sel,v);};
const klik=async(sel,opts)=>{await vDlg(sel);return pg.click(sel,opts);};
const vyber=async(sel,v)=>{await vDlg(sel);return pg.selectOption(sel,v);};
const zaskrtni=async sel=>{await vDlg(sel);return pg.check(sel);};
const odskrtni=async sel=>{await vDlg(sel);return pg.uncheck(sel);};
const hodnota=async sel=>{await vDlg(sel);return pg.inputValue(sel);};
const zaskrtnuto=async sel=>{await vDlg(sel);return pg.isChecked(sel);};
pg.on('pageerror',e=>errors.push('pageerror: '+e.message));
pg.on('dialog',async x=>{errors.push('DIALOG (XSS!): '+x.message);await x.dismiss();});
pg.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text());});

await pg.route(SB+'/**',async route=>{
  const req=route.request(), url=req.url(), method=req.method();
  calls.push({method,url:url.replace(SB,''),prefer:req.headers()['prefer']||null,
              auth:(req.headers()['authorization']||'').slice(0,20),body:req.postData()});
  if(url.includes('/auth/v1/token')){
    const body=JSON.parse(req.postData()||'{}');
    if(url.includes('grant_type=password')&&body.password!=='spravne')
      return route.fulfill({status:400,contentType:'application/json',
        body:JSON.stringify({error_description:'Invalid login credentials'})});
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(
      {access_token:'TOK.'+Date.now(),refresh_token:'REF',expires_in:3600,user:{email:'test@domacnost.cz'}})});
  }
  if(url.includes('/auth/v1/'))return route.fulfill({status:204,body:''});
  if(url.includes('/storage/v1/'))return route.fulfill(method==='GET'
    ?{status:200,contentType:'image/png',body:PNG}:{status:200,contentType:'application/json',body:'{}'});
  const t=url.replace(SB+'/rest/v1/','').split('?')[0];
  if(method==='GET'){
    // PostgREST vrací nejvýš `db-max-rows` řádků a nijak to nehlásí. Mock to
    // musí dělat taky, jinak by test neodhalil, že appka nestránkuje a tiše
    // pracuje jen s první tisícovkou záznamů.
    const rows=DB[t]||[];
    const q=new URL(url).searchParams;
    const od=parseInt(q.get('offset')||'0',10);
    const chce=parseInt(q.get('limit')||String(MAX_ROWS),10);
    const vysek=rows.slice(od,od+Math.min(chce,MAX_ROWS));
    const hlavicky={};
    // Na `Prefer: count=exact` vrací PostgREST počet v Content-Range. Appka
    // z něj počítá offsety dopředu, aby šly stránky stahovat paralelně.
    if((req.headers()['prefer']||'').includes('count=exact')){
      hlavicky['content-range']=`${od}-${Math.max(od,od+vysek.length-1)}/${rows.length}`;
      // Content-Range není mezi bezpečnými CORS hlavičkami: bez tohohle ji
      // prohlížeč před stránkou schová a appka spadne na sériové stahování.
      if(!skryjPocet)hlavicky['access-control-expose-headers']='content-range';
    }
    // Zpomalení se zapíná jen pro test souběžnosti; jinak by se vlekla celá sada.
    if(zpomal&&t==='zaznamy'){
      const zacatek=Date.now();
      await new Promise(r=>setTimeout(r,60));
      beh.push([zacatek,Date.now()]);
    }
    return route.fulfill({status:200,contentType:'application/json',
      headers:hlavicky,body:JSON.stringify(vysek)});
  }
  if(method==='POST'){const r=JSON.parse(req.postData());const a=Array.isArray(r)?r:[r];
    // Unikátní id napříč všemi POSTy. Dokud se vracelo 900+index, dostaly dva
    // samostatně zapsané záznamy totéž id a úprava pak sáhla na ten dřívější.
    return route.fulfill({status:201,contentType:'application/json',
      body:JSON.stringify(a.map(x=>({id:dalsiId++,...x})))});}
  if(method==='PATCH')return route.fulfill({status:200,contentType:'application/json',
    body:JSON.stringify([{id:1,...JSON.parse(req.postData())}])});
  return route.fulfill({status:204,body:''});
});

await pg.goto(APP);

console.log('\n== 1. přihlašovací hradba ==');
check('login je vidět',await pg.isVisible('#auth-screen'));
check('appka je skrytá',!(await pg.isVisible('main')));
check('před loginem žádné volání na data',!calls.some(c=>c.url.includes('/rest/v1/')));

console.log('\n== 2. špatné heslo ==');
await fill('#auth-email','test@domacnost.cz'); await fill('#auth-pass','blbe');
await klik('#btn-login'); await pg.waitForTimeout(400);
check('chyba se zobrazí',await pg.isVisible('#auth-err'));
check('chyba je česky',(await pg.textContent('#auth-err')).includes('Nesprávný'));
check('pořád zamčeno',await pg.isVisible('#auth-screen'));
check('tlačítko znovu aktivní',!(await pg.isDisabled('#btn-login')));

console.log('\n== 3. správné heslo ==');
await fill('#auth-pass','spravne'); await klik('#btn-login');
await pg.waitForSelector('main',{state:'visible',timeout:5000}); await pg.waitForTimeout(500);
check('appka odemčena',await pg.isVisible('main'));
check('loading zmizel',!(await pg.isVisible('#loading')));
check('e-mail v hlavičce',(await pg.textContent('#user-email'))==='test@domacnost.cz');
check('heslo vymazáno z pole',(await hodnota('#auth-pass'))==='');
const dc=calls.filter(c=>c.url.includes('/rest/v1/'));
check('data se tahají s user tokenem',dc.length>0&&dc.every(c=>c.auth.startsWith('Bearer TOK.')));
// Jen stará tabulka `plan`, ne `plan_polozky`.
check('tabulka plan se už netahá',!calls.some(c=>/\/rest\/v1\/plan(\?|$)/.test(c.url)));

console.log('\n== 4. escapování výstupu (XSS) ==');
check('žádný dialog/alert',errors.filter(e=>e.includes('DIALOG')).length===0,errors.join(' | '));
check('žádný vložený <script>',(await pg.locator('main script').count())===0);
check('žádný vložený <img onerror>',(await pg.locator('main img').count())===0);
check('název kategorie jako text',(await pg.textContent('#cat-tree')).includes('Jídlo & <b>pití</b>'));
check('žádný <b> z názvu',(await pg.locator('#cat-tree b').count())===0);
const ws=await pg.getAttribute('.wallet-dot','style');
check('nesmyslná barva sanitizována',/888888|rgb\(136, 136, 136\)/.test(ws),ws);

console.log('\n== 5. Přehled: plán se bere ze záznamů typu plán ==');
check('příjmy = jen skutečnost (93 000)',txt(await pg.textContent('#sum-prijmy')).includes('93 000'));
check('výdaje = jen skutečnost (2 000)',txt(await pg.textContent('#sum-vydaje')).includes('2 000'));
check('plán příjmů = 88 000',txt(await pg.textContent('#sum-prijmy-plan')).includes('88 000'));
check('plán výdajů = 8 300',txt(await pg.textContent('#sum-vydaje-plan')).includes('8 300'));
check('zbývá = 6 300',txt(await pg.textContent('#sum-zbyva')).includes('6 300'));
// 10000 + 90000 - 1200 - 800 = 98 000 (se započtením plánu by vyšlo 177 700)
check('zůstatek ignoruje plán (101 000)',txt(await pg.textContent('#sum-zustatek')).includes('101 000'),
  txt(await pg.textContent('#sum-zustatek')));
const tab=txt(await pg.textContent('#plan-vs-real-table'));
check('plán vs skutečnost: 5 000 / 1 200',tab.includes('5 000')&&tab.includes('1 200'),tab);
check('kategorie bez plánu má pomlčku',tab.includes('—'));
// Mrtvá kategorie v tabulce jen překáží. „Sporeni" je v osnově, ale nemá
// za celý rok jediný záznam ani plán — vypadnout musí; ostatní zůstat.
check('kategorie bez záznamu za celý rok se nevypisuje',
  !tab.includes('Sporeni')&&tab.includes('Jídlo'),tab);
// Ale jen za rok, ne za měsíc: s loňským záznamem se v letošku pořád schová,
// a jakmile dostane záznam v letošku, objeví se i v měsíci, kde nic nemá.
const zivaPoPridani=await pg.evaluate(()=>{
  const m=new Date().toISOString().slice(0,7);
  zaznamy.push({id:99902,datum:m+'-02',castka:'500.00',typ:'vydaj',typ_polozky:'skutecnost',
    kategorie_id:7,kde:'Conseq',poznamka:null,penezenka_id:1});
  renderPrehled();
  const t=document.getElementById('plan-vs-real-table').textContent;
  zaznamy=zaznamy.filter(z=>z.id!==99902); renderPrehled();
  return t.includes('Sporeni');
});
check('se záznamem v tomto roce se kategorie vrátí',zivaPoPridani);

// Kategorie Ostatni má tenhle měsíc výdaj 800 a příjem 3 000. Součet musí
// brát znaménko: 3 000 − 800 = +2 200. Dokud se sčítaly absolutní hodnoty,
// vycházelo 3 800 a nikdo si toho nevšiml, protože žádná kategorie v testech
// obojí neměla.
const ostatni=await pg.evaluate(()=>{
  const cis=t=>{const v=t.replace(/[^\d-]/g,'');return v?parseInt(v,10):0;};
  const tr=[...document.querySelectorAll('#plan-vs-real-table tr')]
    .find(r=>r.children[0].textContent.includes('Ostatni'));
  return tr?{plan:cis(tr.children[1].textContent),skut:cis(tr.children[2].textContent)}:null;
});
check('součet kategorie bere znaménko (+2 200, ne 3 800)',
  ostatni&&ostatni.skut===2200,JSON.stringify(ostatni));
// Výdajová kategorie musí vyjít záporně, ne jako kladné číslo bez znaménka.
const jidloCis=await pg.evaluate(()=>{
  const cis=t=>{const v=t.replace(/[^\d-]/g,'');return v?parseInt(v,10):0;};
  const tr=[...document.querySelectorAll('#plan-vs-real-table tr')]
    .find(r=>r.children[0].textContent.includes('Jídlo'));
  return {plan:cis(tr.children[1].textContent),skut:cis(tr.children[2].textContent)};
});
check('výdaje jsou se znaménkem mínus (−5 000 / −1 200)',
  jidloCis.plan===-5000&&jidloCis.skut===-1200,JSON.stringify(jidloCis));

// Tatáž kategorie a měsíc musí dát stejné číslo v Přehledu, v rozpadu pod
// kliknutím i v matici Roku. Rozpad to odhalil u 9/2026 (131 366 vs −17 326).
await klik('#plan-vs-real-table tr:has-text("Ostatni") td:nth-child(3)');
await pg.waitForTimeout(300);
const zRozpadu=await pg.evaluate(()=>{
  const v=document.getElementById('rozpad-soucet').textContent.replace(/[^\d-]/g,'');
  return v?parseInt(v,10):0;});
await pg.keyboard.press('Escape'); await pg.waitForTimeout(200);
check('rozpad dá stejné číslo jako Přehled',zRozpadu===ostatni.skut,
  `rozpad ${zRozpadu} vs přehled ${ostatni.skut}`);
await klik('.tab:text-is("Rok")'); await pg.waitForTimeout(500);
const zMatice=await pg.evaluate(()=>{
  const cis=t=>{const v=t.replace(/[^\d-]/g,'');return v?parseInt(v,10):0;};
  const tr=[...document.querySelectorAll('#rok-table tbody tr')]
    .find(r=>r.children[0].textContent.includes('Ostatni'));
  return cis(tr.children[2+2*new Date().getMonth()].textContent);
});
check('matice Roku dá stejné číslo jako Přehled',zMatice===ostatni.skut,
  `matice ${zMatice} vs přehled ${ostatni.skut}`);
await klik('.tab:text-is("Přehled")'); await pg.waitForTimeout(300);

console.log('\n== 6. Záznamy: odznak a filtr ==');
await klik('.tab:text-is("Záznamy")'); await pg.waitForTimeout(300);
check('kde/poznámka jako text',(await pg.textContent('#zaznamy-table')).includes('Albert & <i>spol</i>'));
check('žádný <i> ze záznamu',(await pg.locator('#zaznamy-table i').count())===0);
check('výchozí Vše = 9 řádků',(await pg.locator('#zaznamy-table tr').count())===9);
check('3 odznaky plán',(await pg.locator('#zaznamy-table .badge-plan').count())===3);
await vyber('#z-filtr','skutecnost'); await pg.waitForTimeout(200);
check('filtr skutečnost = 6 řádků bez odznaku',
  (await pg.locator('#zaznamy-table tr').count())===6&&(await pg.locator('#zaznamy-table .badge-plan').count())===0);
await vyber('#z-filtr','plan'); await pg.waitForTimeout(200);
check('filtr plán = 3 řádky s odznakem',
  (await pg.locator('#zaznamy-table tr').count())===3&&(await pg.locator('#zaznamy-table .badge-plan').count())===3);
await vyber('#z-filtr','prevody'); await pg.waitForTimeout(200);
check('filtr převody = obě nohy jednoho převodu',
  (await pg.locator('#zaznamy-table tr').count())===2&&(await pg.locator('#zaznamy-table .prevod').count())===2);
await vyber('#z-filtr','vse'); await pg.waitForTimeout(200);

console.log('\n== 7. editace peněženky ==');
await klik('.tab:text-is("Peněženky")'); await pg.waitForTimeout(300);
check('tlačítko upravit u každé peněženky',(await pg.locator('#penezenky-list .edit-btn').count())===3);
await klik('#penezenky-list .edit-btn'); await pg.waitForTimeout(300);
check('zůstatek předplněn',(await hodnota('#w-zustatek'))==='10000.00');
check('titulek = Upravit peněženku',(await pg.textContent('#form-penezenka-title'))==='Upravit peněženku');
await fill('#w-nazev','Ucet opraveny'); await fill('#w-zustatek','7777');
calls.length=0;
await klik('#btn-penezenka'); await pg.waitForTimeout(500);
const patch=calls.find(c=>c.method==='PATCH');
check('poslán PATCH, ne POST',!!patch&&!calls.some(c=>c.method==='POST'));
check('PATCH míří na id=eq.1',!!patch&&patch.url.includes('id=eq.1'));
check('formulář se resetoval',(await pg.textContent('#form-penezenka-title'))==='Přidat peněženku');

console.log('\n== 8. založení plánované položky ==');
// Záložka Plán byla zrušená: plán je vidět v Přehledu (součty a tabulka proti
// skutečnosti) i v Záznamech pod filtrem, tak se zapisuje přímo tam.
await klik('.tab:text-is("Záznamy")'); await pg.waitForTimeout(300);
await klik('#view-zaznamy .list-head .btn'); await pg.waitForTimeout(300);
await vyber('#z-polozka','plan');
await fill('#z-castka','1234'); await fill('#z-datum',d(28)); await fill('#z-kde','Test');
calls.length=0;
await klik('#btn-zaznam'); await pg.waitForTimeout(500);
const post=calls.find(c=>c.method==='POST');
check('POST posílá typ_polozky=plan',!!post&&JSON.parse(post.body).typ_polozky==='plan',post&&post.body);
await pg.evaluate(()=>zavriDlg('dlg-zaznam'));
await pg.waitForTimeout(200);

console.log('\n== 9. plán v Záznamech: filtr a editace ==');
await vyber('#z-filtr','plan'); await pg.waitForTimeout(300);
const planRadky=await pg.evaluate(()=>[...document.querySelectorAll('#zaznamy-table tr')]
  .map(tr=>tr.textContent.replace(/\s+/g,' ').trim()));
// Plánované položky z fixture (Mzda, pití, bez kategorie) + právě zapsaná.
check('filtr ukáže jen plánované položky',
  planRadky.length===4&&planRadky.every(r=>/plán/.test(r)),JSON.stringify(planRadky));
check('mezi nimi je i nově zapsaná',planRadky.some(r=>/Test/.test(r)),JSON.stringify(planRadky));
await klik('#zaznamy-table .edit-btn'); await pg.waitForTimeout(400);
check('editace plánované položky si drží typ',(await hodnota('#z-polozka'))==='plan');
await klik('#btn-cancel-zaznam'); await pg.waitForTimeout(200);
check('po zrušení zpět na skutečnost',(await hodnota('#z-polozka'))==='skutecnost');
await pg.evaluate(()=>zavriDlg('dlg-zaznam'));
await vyber('#z-filtr','vse'); await pg.waitForTimeout(200);

console.log('\n== 10. zrušená záložka Plán po sobě nic nenechala ==');
const zbytky=await pg.evaluate(()=>({
  zalozka:[...document.querySelectorAll('.tab')].map(t=>t.textContent.trim()),
  view:!!document.getElementById('view-plan'),
  funkce:['renderPlan','planRadek','novaPlanovanaPolozka'].filter(f=>typeof window[f]==='function'),
  // Osiřelý .view by se při showTab neschoval a prosvítal by pod jinou záložkou.
  viewy:[...document.querySelectorAll('.view')].map(v=>v.id)}));
check('záložka Plán je pryč',!zbytky.zalozka.includes('Plán'),JSON.stringify(zbytky.zalozka));
check('záložek je osm',zbytky.zalozka.length===8,JSON.stringify(zbytky.zalozka));
// showTab páruje .tab a .view podle pořadí — osiřelý view by posunul všechno za ním.
check('počet viewů sedí na počet záložek',zbytky.viewy.length===8,JSON.stringify(zbytky.viewy));
check('view-plan v markupu není',!zbytky.view);
check('funkce Plánu jsou pryč',zbytky.funkce.length===0,JSON.stringify(zbytky.funkce));

console.log('\n== 11. odhlášení a obnova session ==');
await klik('.signout-btn'); await pg.waitForTimeout(400);
check('zpět na login',await pg.isVisible('#auth-screen'));
check('session smazána',(await pg.evaluate(()=>localStorage.getItem('homie_session')))===null);
await fill('#auth-email','test@domacnost.cz'); await fill('#auth-pass','spravne');
await klik('#btn-login'); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(300);
await pg.reload(); await pg.waitForTimeout(800);
check('po reloadu přihlášen bez hesla',await pg.isVisible('main'));

console.log('\n== 12. pravidelné (mandatorní) platby ==');
await klik('.tab:text-is("Přehled")'); await pg.waitForTimeout(300);
check('souhrn ukazuje mandatorní výdaje',txt(await pg.textContent('#sum-vydaje-mand')).includes('800'),
  await pg.textContent('#sum-vydaje-mand'));
check('souhrn ukazuje podíl na výdajích',/%/.test(await pg.textContent('#sum-vydaje-mand')),
  await pg.textContent('#sum-vydaje-mand'));
await klik('.tab:text-is("Záznamy")'); await pg.waitForTimeout(300);
check('pravidelná platba má odznak',(await pg.locator('#zaznamy-table .badge-pravidelna').count())===1,
  String(await pg.locator('#zaznamy-table .badge-pravidelna').count()));
await vyber('#z-filtr','pravidelne'); await pg.waitForTimeout(300);
check('filtr Jen pravidelné nechá 1 řádek',(await pg.locator('#zaznamy-table tr').count())===1,
  String(await pg.locator('#zaznamy-table tr').count()));
await vyber('#z-filtr','vse'); await pg.waitForTimeout(300);
// Stejná dvojice kde+kategorie jako u označeného záznamu → appka ji navrhne sama,
// aby označení nezůstalo jen na historii.
await fill('#z-kde','Action'); await vyber('#z-kategorie','10'); await pg.waitForTimeout(300);
check('u shodné dvojice se pravidelná navrhne',await zaskrtnuto('#z-pravidelna'));
await fill('#z-kde','Neznámý obchod'); await pg.waitForTimeout(200);
await odskrtni('#z-pravidelna');
await vyber('#z-kategorie','91'); await pg.waitForTimeout(300);
check('u neznámé dvojice se nenavrhuje',!(await zaskrtnuto('#z-pravidelna')));
await fill('#z-castka','123'); await fill('#z-datum',d(14));
await zaskrtni('#z-pravidelna');
calls.length=0;
await klik('#btn-zaznam'); await pg.waitForTimeout(500);
const postP=calls.find(c=>c.method==='POST');
check('POST posílá pravidelna=true',!!postP&&JSON.parse(postP.body).pravidelna===true,postP&&postP.body);
// Uložený záznam zůstává v paměti appky a posunul by čísla v dalších oddílech,
// tak načteme čistý stav z mocku – stejně jako to dělá oddíl 11.
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(900);

console.log('\n== 13. zůstatky peněženek ==');
await klik('.tab:text-is("Peněženky")'); await pg.waitForTimeout(400);
check('tabulka zůstatků je vidět',await pg.isVisible('#zustatky-table'));
const zu=await pg.evaluate(()=>{
  const cis=t=>{const v=t.textContent.replace(/[^\d+-]/g,'');return v?parseInt(v,10):0;};
  const radek=tr=>{const td=[...tr.querySelectorAll('td')];return{
    nazev:td[0].textContent.trim(),poc:cis(td[1]),pohyby:cis(td[2]),
    zust:cis(td[3]),zaplaceno:cis(td[4]),plan:cis(td[5]),vyhled:cis(td[6])};};
  return {
    radky:[...document.querySelectorAll('#zustatky-table tbody tr:not(.soucet)')].map(radek),
    celkem:radek(document.querySelector('#zustatky-table tr.soucet')),
  };
});
check('řádek na každou peněženku',zu.radky.length===2,JSON.stringify(zu.radky));
// Invarianty, ne konkrétní čísla: mock datuje záznamy dny v aktuálním měsíci,
// takže „je to v budoucnu" závisí na tom, kolikátého test běží.
check('zůstatek = počáteční + pohyby',zu.radky.every(r=>r.zust===r.poc+r.pohyby),JSON.stringify(zu.radky));
check('výhled = zůstatek + plán dopředu',zu.radky.every(r=>r.vyhled===r.zust+r.plan),JSON.stringify(zu.radky));
check('součtový řádek sedí',zu.celkem.zust===zu.radky.reduce((a,r)=>a+r.zust,0)
  &&zu.celkem.vyhled===zu.celkem.zust+zu.celkem.plan,JSON.stringify(zu.celkem));
// 10 000 + 90 000 − 1 200 − 800 − 2 000 (odchozí noha převodu)
check('zůstatek Účtu je 99 000 (plán ne, převod ano)',zu.radky[0].zust===99000,JSON.stringify(zu.radky[0]));
check('příchozí noha převodu je na cílové peněžence (2 000)',zu.radky[1].zust===2000,JSON.stringify(zu.radky[1]));
const zpozn=txt(await pg.textContent('#zustatky-pozn'));
check('poznámka vysvětluje vztah k Pivotu',zpozn.includes('Pivot'),zpozn);
check('poznámka vysvětluje zaplaceno dopředu',/zaplaceno dopředu/.test(zpozn),zpozn);

console.log('\n== 14. záložka Rok: matice plán vs. skutečnost ==');
await klik('.tab:text-is("Rok")'); await pg.waitForTimeout(400);
check('pohled Rok je vidět',await pg.isVisible('#view-rok'));
check('hlavička má 12 měsíců',(await pg.locator('#rok-table th.mesic').count())===12);
const rRadky=pg.locator('#rok-table tbody tr');
// Kategorie bez jediného čísla za rok se nevypisuje; data mají Mzda, Jídlo,
// Ostatni a Zálohy (zaplacené energie).
check('4 kategorie + součet',(await rRadky.count())===5,String(await rRadky.count()));
const rTxt=async sel=>txt(await pg.locator(sel).textContent());
const mzda=await rTxt('#rok-table tbody tr:nth-child(1)');
check('Mzda: plán 88 000 a skutečnost 90 000',mzda.includes('88 000')&&mzda.includes('90 000'),mzda);
const jidlo=await rTxt('#rok-table tbody tr:nth-child(2)');
check('Jídlo: plán −5 000 a skutečnost −1 200',jidlo.includes('-5 000')&&jidlo.includes('-1 200'),jidlo);
// Součet bere i plán bez kategorie (−3 300), takže NENÍ součtem vypsaných řádků:
// plán 88 000 − 5 000 − 3 300 = 79 700, skutečnost 90 000 − 1 200 − 800 = 88 000
const soucet=await rTxt('#rok-table tr.soucet');
check('součet 79 700 / 91 000 (včetně položky bez kategorie)',
  soucet.includes('79 700')&&soucet.includes('91 000'),soucet);
check('překročení plánu je červené',(await pg.locator('#rok-table td.diff-over').count())>=1,
  'diff-over: '+(await pg.locator('#rok-table td.diff-over').count()));
check('nepřekročené je zelené',(await pg.locator('#rok-table td.diff-ok').count())>=2);
check('buňka bez plánu nic neradí',
  (await pg.locator('#rok-table tbody tr:nth-child(3) td.diff-over, #rok-table tbody tr:nth-child(3) td.diff-ok').count())<24);
check('názvy kategorií jako text',mzda.includes('<script>'),mzda);
check('žádný <script> z názvu',(await pg.locator('#view-rok script').count())===0);

await klik('#rok-table tbody tr:nth-child(1) td.kat'); await pg.waitForTimeout(300);
check('rozklik ukáže podkategorii',(await rTxt('#rok-table')).includes('Peta'));
check('po rozkliku je o řádek víc',(await rRadky.count())===6,String(await rRadky.count()));
await klik('#rok-table tbody tr:nth-child(1) td.kat'); await pg.waitForTimeout(300);
check('druhý klik zabalí',!(await rTxt('#rok-table')).includes('Peta'));

// --- souhrn za kvartály, pololetí a rok (#6) ---
const sou=await pg.evaluate(()=>{
  const tds=[...document.querySelectorAll('#rok-souhrn tr.soucet td')].slice(1);
  const cis=t=>{const v=t.textContent.replace(/[^\d+-]/g,'');return v?parseInt(v,10):0;};
  const out={};
  ['Q1','Q2','Q3','Q4','H1','H2','Rok'].forEach((k,i)=>{
    out[k]={plan:cis(tds[i*3]),skut:cis(tds[i*3+1]),rozdil:cis(tds[i*3+2])};
  });
  return out;
});
check('souhrn má 7 skupin × 3 sloupce',
  (await pg.locator('#rok-souhrn tr.soucet td').count())===22,
  String(await pg.locator('#rok-souhrn tr.soucet td').count()));
// Kritérium z #6: kvartály i pololetí musí dát totéž co roční sloupec.
check('Q1+Q2+Q3+Q4 = Rok (plán)',sou.Q1.plan+sou.Q2.plan+sou.Q3.plan+sou.Q4.plan===sou.Rok.plan,JSON.stringify(sou));
check('Q1+Q2+Q3+Q4 = Rok (skutečnost)',sou.Q1.skut+sou.Q2.skut+sou.Q3.skut+sou.Q4.skut===sou.Rok.skut,JSON.stringify(sou));
check('H1+H2 = Rok (plán)',sou.H1.plan+sou.H2.plan===sou.Rok.plan,JSON.stringify(sou));
check('H1+H2 = Rok (skutečnost)',sou.H1.skut+sou.H2.skut===sou.Rok.skut,JSON.stringify(sou));
check('rozdíl = skutečnost − plán',sou.Rok.rozdil===sou.Rok.skut-sou.Rok.plan,JSON.stringify(sou.Rok));
// a totéž proti měsíční matici z #5
const mesicniSoucet=await pg.evaluate(()=>{
  const tds=[...document.querySelectorAll('#rok-table tr.soucet td')].slice(1);
  const cis=t=>{const v=t.textContent.replace(/[^\d+-]/g,'');return v?parseInt(v,10):0;};
  let plan=0,skut=0;
  for(let i=0;i<12;i++){plan+=cis(tds[i*2]);skut+=cis(tds[i*2+1]);}
  return {plan,skut};
});
check('součet 12 měsíců = roční sloupec',
  mesicniSoucet.plan===sou.Rok.plan&&mesicniSoucet.skut===sou.Rok.skut,
  JSON.stringify({mesicni:mesicniSoucet,rok:sou.Rok}));
// plán 88 000 − 5 000 − 3 300 − 1 000 = 78 700
// skutečnost 90 000 − 1 200 − 800 − 4 000 − 13 400 (zaplacené energie
// a internet pod Zálohami) = 73 600
check('roční čísla sedí na data (78 700 / 73 600)',
  sou.Rok.plan===78700&&sou.Rok.skut===73600,JSON.stringify(sou.Rok));

const letos=await pg.textContent('#rok-label');
await klik('#view-rok .month-nav button:first-child'); await pg.waitForTimeout(400);
check('přepnutí roku zpět',(await pg.textContent('#rok-label'))===String(+letos-1));
check('rok bez dat má prázdný stav',await pg.isVisible('#rok-empty'));
check('v prázdném roce se souhrn schová',!(await pg.isVisible('#rok-souhrn-blok')));
await klik('#view-rok .month-nav button:last-child'); await pg.waitForTimeout(400);
check('zpět na letošek',(await pg.textContent('#rok-label'))===letos);

console.log('\n== 15. energie: odečty, spotřeba, výměna měřidla (#9) ==');
await klik('.tab:text-is("Energie")'); await pg.waitForTimeout(300);
check('záložka Energie je vidět',await pg.isVisible('#view-energie'));
check('prázdný stav se neukazuje',!(await pg.isVisible('#energie-empty')));

const en=await pg.evaluate(()=>{
  const r={};
  for(const tr of document.querySelectorAll('#energie-mesice tbody tr')){
    const td=[...tr.children].map(x=>x.textContent.replace(/[\s\u00a0\u202f]+/g,' ').trim());
    r[td[0].slice(0,7)]=td;
  }
  return r;
});
// 2026-02: voda 110−100=10 m³, VT 1050−1000=50, NT 5200−5000=200 kWh
// náklad el. 50×6 + 200×3 + 100 fix = 1 000, voda 10×90 = 900, celkem 1 900
// zaplaceno 2 000 (elektřina) + 900 (čtvrtletní voda) = 2 900 → přeplatek 1 000.
// Internet 500 Kč je pod Zálohami taky, ale do energií nepatří — kdyby se
// sčítal celý strom, vyšlo by 3 400.
check('spotřeba je rozdíl proti předchozímu odečtu (10 / 50 / 200)',
  en['2026-02'] && en['2026-02'][1]==='10' && en['2026-02'][2]==='50' && en['2026-02'][3]==='200',
  JSON.stringify(en['2026-02']));
check('náklad sazbou platnou k odečtu (1 000 / 900 / 1 900)',
  en['2026-02'] && en['2026-02'][4]==='1 000' && en['2026-02'][5]==='900' && en['2026-02'][6]==='1 900',
  JSON.stringify(en['2026-02']));
check('zaplaceno se bere z osnovy, ne z ceníku (2 900)',
  en['2026-02'] && en['2026-02'][7]==='2 900',JSON.stringify(en['2026-02']));
check('sourozenec pod Zálohami se nepřičítá (ne 3 400)',
  en['2026-02'] && en['2026-02'][7]!=='3 400',JSON.stringify(en['2026-02']));
check('rozdíl proti zaplacenému (2 900 − 1 900 = 1 000)',
  en['2026-02'] && en['2026-02'][8]==='1 000',JSON.stringify(en['2026-02']));
// Výměna vodoměru: 5 − 110 = −105 m³ je nesmysl, ten řádek se nesmí započítat.
check('měsíc s výměnou měřidla je označený',
  en['2026-03'] && /\u26a0/.test(en['2026-03'][0]),JSON.stringify(en['2026-03']));
// Odznaky .badge se v .rok-table na mobilu schovávají (v Roku je typ vidět ze
// znaménka). Tady je značka jediný signál, že měsíc není celý — musí zůstat.
await pg.setViewportSize({width:390,height:800}); await pg.waitForTimeout(200);
check('značka neúplného měsíce je vidět i na mobilu',
  await pg.isVisible('#energie-mesice .vymena'));
await pg.setViewportSize({width:1280,height:720}); await pg.waitForTimeout(200);

// Vodoměr se v březnu měnil a konečný stav starého nikdo nezapsal, takže
// spotřeba vody za ten měsíc není nula, ale neznámo. Naivní odčítání by tam
// vyrobilo −105 m³, nula by se zase čtla jako „nic jsme nespotřebovali".
check('výměna nevyrobí negativní ani nulovou spotřebu vody, ale neznámo',
  en['2026-03'] && en['2026-03'][1]==='—',JSON.stringify(en['2026-03']));
check('elektřina se přes výměnu vodoměru počítá dál (50 / 200)',
  en['2026-03'] && en['2026-03'][2]==='50' && en['2026-03'][3]==='200',JSON.stringify(en['2026-03']));
check('první odečet v historii nemá od čeho odečítat',
  en['2026-01'] && /\u26a0/.test(en['2026-01'][0]) && en['2026-01'][1]==='—'
  && en['2026-01'][2]==='—',JSON.stringify(en['2026-01']));
check('nikde negativní spotřeba',
  Object.values(en).every(r=>!r.slice(1,4).some(v=>v.startsWith('-')||v.startsWith('−'))),
  JSON.stringify(en));

const ekarty=txt(await pg.textContent('#energie-karty'));
// VT 3×50 = 150, NT 3×200 = 600 → 750 kWh; voda 10 + 0 + 7 = 17 m³
check('karta elektřiny sečte celé okno (750 kWh)',ekarty.includes('750 kWh'),ekarty);
check('karta vody sečte celé okno (17 m³)',ekarty.includes('17 m³'),ekarty);
check('karta ukazuje poslední odečet',ekarty.includes('2026-04-30'),ekarty);

const ecen=await pg.evaluate(()=>[...document.querySelectorAll('#energie-cenik tbody tr')]
  .map(tr=>[...tr.children].map(x=>x.textContent.replace(/[\s\u00a0\u202f]+/g,' ').trim())));
check('ceník má obě období',ecen.length===2,JSON.stringify(ecen));
check('platné období je první (nejnovější nahoře)',
  ecen[0][0].startsWith('2015-12-01')&&ecen[0][1]==='—',JSON.stringify(ecen[0]));
check('HTML v ceníku se vypíše jako text',
  ecen[1][1]==='2015-11-30 <script>alert(9)</script>',JSON.stringify(ecen[1]));

// Graf je dvanáct měsíců a v každém tři roky vedle sebe. Data jsou jen z 2026,
// takže 2024 a 2025 musí zůstat prázdné — ne nulové, prostě bez odečtu.
const egraf=await pg.evaluate(()=>{
  const cols=[...document.querySelectorAll('#energie-graf .bar-col')];
  return {sloupcu:cols.length,
    bar:cols.map(c=>c.querySelectorAll('.bar-par>div').length),
    popisky:cols.map(c=>c.querySelector('.bar-col-label').textContent.trim()),
    tipy:cols.flatMap(c=>[...c.querySelectorAll('.bar-par>div')].map(d=>d.title)),
    legenda:[...document.querySelectorAll('#energie-graf-legenda span')]
      .map(x=>x.textContent.replace(/[\s\u00a0\u202f]+/g,' ').trim())};
});
check('graf má sloupec za každý měsíc v roce',egraf.sloupcu===12,String(egraf.sloupcu));
check('v každém měsíci jsou tři roky',egraf.bar.every(n=>n===3),JSON.stringify(egraf.bar));
check('popisky jsou měsíce, ne měsíc/rok',
  egraf.popisky[0]==='Led'&&egraf.popisky[11]==='Pro',JSON.stringify(egraf.popisky));
check('tooltip řekne měsíc, rok a kWh',
  egraf.tipy.includes('02/2026: 250 kWh'),
  egraf.tipy.filter(t=>t.includes('2026')).join(' | '));
check('měsíc bez odečtu je prázdný, ne nulový',
  egraf.tipy.includes('02/2024: bez odečtu'),
  egraf.tipy.filter(t=>t.includes('2024')).slice(0,3).join(' | '));
check('legenda má tři roky se součtem',
  egraf.legenda.length===3&&egraf.legenda[2].startsWith('2026 ·')
  &&egraf.legenda[0].startsWith('2024 ·'),JSON.stringify(egraf.legenda));

console.log('\n== 15b. energie: zápis a úprava odečtu ==');
await klik('.tab:text-is("Energie")'); await pg.waitForTimeout(300);
check('tabulka zapsaných odečtů je vidět',
  (await pg.locator('#energie-odecty tbody tr').count())===4);
check('řádek nabízí úpravu i smazání',
  (await pg.locator('#energie-odecty tbody tr:first-child .edit-btn').count())===1
  &&(await pg.locator('#energie-odecty tbody tr:first-child .del-btn').count())===1);

// Zápis nového odečtu
calls.length=0;
await fill('#od-datum','2026-05-31');
await fill('#od-voda','20'); await fill('#od-t1','1200'); await fill('#od-t2','5800');
await fill('#od-poznamka','kontrolní');
await klik('#btn-odecet'); await pg.waitForTimeout(500);
const postOd=calls.find(c=>c.method==='POST'&&c.url.includes('energie_odecty'));
check('odečet se pošle POSTem',!!postOd,calls.map(c=>c.method+' '+c.url).join(' | '));
check('posílá se stav měřidla, ne spotřeba',
  postOd&&JSON.parse(postOd.body).voda===20&&JSON.parse(postOd.body).t1===1200,
  postOd&&postOd.body);
check('přibyl řádek',(await pg.locator('#energie-odecty tbody tr').count())===5);
const odRadky=async()=>pg.evaluate(()=>[...document.querySelectorAll('#energie-odecty tbody tr')]
  .map(tr=>[...tr.children].map(td=>td.textContent.replace(/[\s\u00a0\u202f]+/g,' ').trim())));
// 20 − 12 = 8 m³ proti dubnovému odečtu
const poZapisu=await odRadky();
check('spotřeba se dopočítá z pořadí (8 m³)',
  poZapisu[0][0].startsWith('2026-05-31')&&poZapisu[0][4]==='8',JSON.stringify(poZapisu[0]));

// Klesající stav bez zaškrtnuté výměny je přesně ta chyba, co v sheetu
// vyrobila −757 m³. Nesmí projít.
calls.length=0;
await fill('#od-datum','2026-06-30');
await fill('#od-voda','5'); await fill('#od-t1','1300'); await fill('#od-t2','5900');
await klik('#btn-odecet'); await pg.waitForTimeout(400);
check('klesající stav bez výměny neprojde',
  !calls.some(c=>c.method==='POST'),calls.map(c=>c.method+' '+c.url).join(' | '));
check('appka řekne proč',/klesl/.test(await pg.textContent('.toast')),
  await pg.textContent('.toast'));
// Se zaškrtnutou výměnou je to legitimní.
await zaskrtni('#od-vym-voda');
await klik('#btn-odecet'); await pg.waitForTimeout(500);
check('se zaškrtnutou výměnou projde',calls.some(c=>c.method==='POST'));
await odskrtni('#od-vym-voda');

// Úprava existujícího
calls.length=0;
const predUpravou=await odRadky();
check('nejnovější nahoře je odečet s výměnou',predUpravou[0][0].startsWith('2026-06-30'),
  JSON.stringify(predUpravou[0]));
await klik('#energie-odecty tbody tr:first-child .edit-btn'); await pg.waitForTimeout(300);
check('úprava předvyplní stav',(await hodnota('#od-voda'))==='5',
  await hodnota('#od-voda'));
check('úprava předvyplní zaškrtnutí výměny',await zaskrtnuto('#od-vym-voda'));
// Řádek s výměnou nemá spotřebu vody — jinak by vyšla −15.
check('u výměny se spotřeba vody nepočítá',predUpravou[0][4]==='—',JSON.stringify(predUpravou[0]));
await fill('#od-poznamka','opraveno');
await klik('#btn-odecet'); await pg.waitForTimeout(500);
const patchOd=calls.find(c=>c.method==='PATCH'&&c.url.includes('energie_odecty'));
check('úprava pošle PATCH',patchOd&&JSON.parse(patchOd.body).poznamka==='opraveno',
  patchOd?patchOd.body:'žádný PATCH');
check('formulář se vrátí do režimu zápisu',
  (await hodnota('#od-poznamka'))===''&&!(await zaskrtnuto('#od-vym-voda')));

// Dvakrát totéž datum nedává smysl
calls.length=0;
await fill('#od-datum','2026-04-30'); await fill('#od-voda','99');
await klik('#btn-odecet'); await pg.waitForTimeout(400);
check('dva odečty k témuž datu neprojdou',!calls.some(c=>c.method==='POST'));
await pg.evaluate(()=>zavriDlg());
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(800);

console.log('\n== 15c. energie: částka u odečtu a editace ceníku ==');
await klik('.tab:text-is("Energie")'); await pg.waitForTimeout(400);
const odC=await pg.evaluate(()=>[...document.querySelectorAll('#energie-odecty tbody tr')]
  .map(tr=>[...tr.children].map(td=>td.textContent.replace(/[\s\u00a0\u202f]+/g,' ').trim())));
// 2026-02-28: voda 10 m³ × 90 = 900, VT 50 × 6 + NT 200 × 3 = 900, celkem 1 800.
// Měsíční fix 100 se sem schválně nepočítá — je měsíční, ne za odečet.
const r0228=odC.find(r=>r[0].startsWith('2026-02-28'));
check('u odečtu je i částka za vodu (900)',r0228&&r0228[7]==='900',JSON.stringify(r0228));
check('u odečtu je i částka za elektřinu (900)',r0228&&r0228[8]==='900',JSON.stringify(r0228));
check('celkem je součet a bez měsíčního fixu (1 800)',r0228&&r0228[9]==='1 800',JSON.stringify(r0228));
const r0131=odC.find(r=>r[0].startsWith('2026-01-31'));
check('první odečet nemá spotřebu, tedy ani částku',
  r0131&&r0131[7]==='—'&&r0131[9]==='—',JSON.stringify(r0131));

// Ceník jde upravit
check('ceník nabízí úpravu i smazání',
  (await pg.locator('#energie-cenik tbody tr .edit-btn').count())===2);
// Tabulky jsou širší než obrazovka a scrollují do strany. Kdyby akce zůstaly
// v posledním sloupci, byly by mimo displej a řádky by nešlo upravit.
const vPrvnim=await pg.evaluate(()=>({
  odecty:!!document.querySelector('#energie-odecty tbody tr td:first-child .edit-btn'),
  cenik:!!document.querySelector('#energie-cenik tbody tr td:first-child .edit-btn'),
  prilepeny:getComputedStyle(
    document.querySelector('#energie-odecty tbody tr td:first-child')).position,
}));
check('✎/✕ jsou v prvním, přilepeném sloupci — ne mimo displej',
  vPrvnim.odecty&&vPrvnim.cenik&&vPrvnim.prilepeny==='sticky',JSON.stringify(vPrvnim));
calls.length=0;
await klik('#energie-cenik tbody tr:first-child .edit-btn'); await pg.waitForTimeout(300);
check('úprava ceníku předvyplní sazby',
  parseFloat(await hodnota('#ce-vt'))===6&&parseFloat(await hodnota('#ce-nt'))===3,
  (await hodnota('#ce-vt'))+'/'+(await hodnota('#ce-nt')));
await fill('#ce-vt','7');
// Zároveň uzavřeme otevřené období, ať jde níž otestovat navazující.
await fill('#ce-do','2026-12-31');
await klik('#btn-cenik'); await pg.waitForTimeout(500);
const patchC=calls.find(c=>c.method==='PATCH'&&c.url.includes('energie_cenik'));
check('úprava ceníku pošle PATCH',patchC&&JSON.parse(patchC.body).vt===7,
  patchC?patchC.body:'žádný PATCH');
// Změna sazby se musí hned promítnout do částek: VT 50 × 7 + NT 200 × 3 = 950.
const poZmene=await pg.evaluate(()=>[...document.querySelectorAll('#energie-odecty tbody tr')]
  .map(tr=>[...tr.children].map(td=>td.textContent.replace(/[\s\u00a0\u202f]+/g,' ').trim())))
  .then(rs=>rs.find(r=>r[0].startsWith('2026-02-28')));
check('změna sazby se hned projeví v částce (950)',poZmene&&poZmene[8]==='950',
  JSON.stringify(poZmene));

// Překrývající se období by znamenalo, že sazba k datu je nejednoznačná.
calls.length=0;
await fill('#ce-od','2026-01-01'); await fill('#ce-do','2026-06-30');
await fill('#ce-vt','9'); await fill('#ce-nt','4');
await klik('#btn-cenik'); await pg.waitForTimeout(400);
check('překrývající se období neprojde',!calls.some(c=>c.method==='POST'),
  calls.map(c=>c.method+' '+c.url).join(' | '));
check('appka řekne s čím se překrývá',/překrývá/i.test(await pg.textContent('.toast')),
  await pg.textContent('.toast'));
// Navazující období (po uzavřeném konci) už projít musí.
await fill('#ce-od','2027-01-01'); await fill('#ce-do','');
await klik('#btn-cenik'); await pg.waitForTimeout(500);
check('navazující období projde',calls.some(c=>c.method==='POST'&&c.url.includes('energie_cenik')));
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(800);

console.log('\n== 15d. výměna měřidla se zapsaným konečným stavem ==');
// Reálný případ z 3/2026: 4. 3. se měnil elektroměr, zapsal se jen vynulovaný
// nový stav a 1 132 kWh zmizelo — měsíc vyšel na 118 kWh. Když se k témuž dni
// zapíše i konečný stav starého měřidla, nemá se co ztratit.
await klik('.tab:text-is("Energie")'); await pg.waitForTimeout(400);
const odRadky2=async()=>pg.evaluate(()=>[...document.querySelectorAll('#energie-odecty tbody tr')]
  .map(tr=>[...tr.children].map(td=>td.textContent.replace(/[\s  ]+/g,' ').trim())));
const mesRadek=async m=>pg.evaluate(mm=>{
  const tr=[...document.querySelectorAll('#energie-mesice tbody tr')]
    .find(x=>x.children[0].textContent.trim().startsWith(mm));
  return tr?{bunky:[...tr.children].map(td=>td.textContent.replace(/[\s  ]+/g,' ').trim()),
             vymena:!!tr.querySelector('.vymena')}:null;
},m);

// 1) konečný stav starého elektroměru
await fill('#od-datum','2026-05-31');
await fill('#od-voda','20'); await fill('#od-t1','1200'); await fill('#od-t2','5800');
await klik('#btn-odecet'); await pg.waitForTimeout(500);
// 2) vynulovaný nový elektroměr k TÉMUŽ dni. Vodoměr se nemění, zůstává na 20.
calls.length=0;
await fill('#od-datum','2026-05-31');
await fill('#od-voda','20'); await fill('#od-t1','0'); await fill('#od-t2','0');
await zaskrtni('#od-vym-elektro');
await klik('#btn-odecet'); await pg.waitForTimeout(500);
check('druhý odečet k témuž dni projde, když je to výměna',
  calls.some(c=>c.method==='POST'&&c.url.includes('energie_odecty')),
  await pg.textContent('.toast').catch(()=>''));
await odskrtni('#od-vym-elektro');

const paru=await odRadky2();
check('vynulovaný řádek je v dni až za konečným stavem',
  paru[0][0].startsWith('2026-05-31')&&paru[1][0].startsWith('2026-05-31')
  &&paru[0][2]==='0'&&paru[1][2]==='1 200',JSON.stringify([paru[0],paru[1]]));
check('u výměny se zapsaným koncem je spotřeba nula, ne neznámo',
  paru[0][5]==='0'&&paru[0][6]==='0'&&paru[0][4]==='0',JSON.stringify(paru[0]));
check('konečný stav starého měřidla se započítá (50 / 200)',
  paru[1][5]==='50'&&paru[1][6]==='200',JSON.stringify(paru[1]));

// 3) další běžný odečet na novém měřidle
calls.length=0;
await fill('#od-datum','2026-06-30');
await fill('#od-voda','26'); await fill('#od-t1','40'); await fill('#od-t2','60');
await klik('#btn-odecet'); await pg.waitForTimeout(500);
check('odečet na novém měřidle nehlásí pokles proti starému',
  calls.some(c=>c.method==='POST'),await pg.textContent('.toast').catch(()=>''));
const poNovem=await odRadky2();
check('spotřeba na novém měřidle se počítá od nuly (40 / 60)',
  poNovem[0][0].startsWith('2026-06-30')&&poNovem[0][5]==='40'&&poNovem[0][6]==='60',
  JSON.stringify(poNovem[0]));

const kveten=await mesRadek('2026-05');
check('měsíc s výměnou sečte oba řádky (250 kWh)',
  kveten&&kveten.bunky[2]==='50'&&kveten.bunky[3]==='200',JSON.stringify(kveten));
check('měsíc s výměnou už není označený jako neúplný',kveten&&!kveten.vymena,
  JSON.stringify(kveten));
const vsechnyOd=await odRadky2();
check('nikde negativní spotřeba',
  !vsechnyOd.some(r=>r.slice(4,10).some(v=>v.startsWith('-')||v.startsWith('−'))),
  JSON.stringify(vsechnyOd.filter(r=>r.slice(4,10).some(v=>v.startsWith('-')))));

// Dvojí zápis k jednomu dni bez výměny je pořád překlep.
calls.length=0;
await fill('#od-datum','2026-04-30'); await fill('#od-voda','12');
await fill('#od-t1','1150'); await fill('#od-t2','5600');
await klik('#btn-odecet'); await pg.waitForTimeout(400);
check('dvojí zápis bez výměny pořád neprojde',!calls.some(c=>c.method==='POST'),
  calls.map(c=>c.method+' '+c.url).join(' | '));
await pg.evaluate(()=>zavriDlg());
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(800);

console.log('\n== 15e. vynechaný odečet se nepočítá jako nulová spotřeba ==');
// Reálný případ: v srpnu a září 2026 se odečetla jen voda a stav elektroměru
// se opsal z července, takže spotřeba vyšla 0 kWh. Prázdno musí zůstat
// prázdnem a další skutečný odečet se počítat proti poslednímu zapsanému.
await klik('.tab:text-is("Energie")'); await pg.waitForTimeout(400);
const odRadky3=async()=>pg.evaluate(()=>[...document.querySelectorAll('#energie-odecty tbody tr')]
  .map(tr=>({bunky:[...tr.children].map(td=>td.textContent.replace(/[\s  ]+/g,' ').trim()),
             tipy:[...tr.children].map(td=>td.getAttribute('title')||''),
             slito:[...tr.children].map(td=>!!td.querySelector('.vymena'))})));
const mesRadek3=async m=>pg.evaluate(mm=>{
  const tr=[...document.querySelectorAll('#energie-mesice tbody tr')]
    .find(x=>x.children[0].textContent.trim().startsWith(mm));
  return tr?{bunky:[...tr.children].map(td=>td.textContent.replace(/[\s  ]+/g,' ').trim()),
             vymena:!!tr.querySelector('.vymena')}:null;
},m);

await fill('#od-datum','2026-05-31');
await fill('#od-voda','20'); await fill('#od-t1','1200'); await fill('#od-t2','5800');
await klik('#btn-odecet'); await pg.waitForTimeout(500);
// Červen: odečetla se jen voda, elektroměr zůstal prázdný.
calls.length=0;
await fill('#od-datum','2026-06-30');
await fill('#od-voda','26'); await fill('#od-t1',''); await fill('#od-t2','');
await klik('#btn-odecet'); await pg.waitForTimeout(500);
const postJen=calls.find(c=>c.method==='POST'&&c.url.includes('energie_odecty'));
check('odečet jen s vodou projde',!!postJen,await pg.textContent('.toast').catch(()=>''));
check('nenaměřený stav se pošle jako prázdno, ne jako nula',
  postJen&&JSON.parse(postJen.body).t1===null&&JSON.parse(postJen.body).t2===null,
  postJen&&postJen.body);
let r3=await odRadky3();
check('vynechaná elektřina nedá nulovou spotřebu',
  r3[0].bunky[0].startsWith('2026-06-30')&&r3[0].bunky[5]==='—'&&r3[0].bunky[6]==='—',
  JSON.stringify(r3[0].bunky));
check('voda se počítá dál i bez elektřiny (6 m³)',r3[0].bunky[4]==='6',
  JSON.stringify(r3[0].bunky));

// Červenec: skutečný odečet. Počítá se proti květnu (1 200 / 5 800), ne proti
// prázdnému červnu — 1 300 − 1 200 = 100, 6 000 − 5 800 = 200.
await fill('#od-datum','2026-07-31');
await fill('#od-voda','32'); await fill('#od-t1','1300'); await fill('#od-t2','6000');
await klik('#btn-odecet'); await pg.waitForTimeout(500);
r3=await odRadky3();
check('další odečet se počítá proti poslednímu ZAPSANÉMU stavu (100 / 200)',
  r3[0].bunky[0].startsWith('2026-07-31')&&r3[0].bunky[5].startsWith('100')
  &&r3[0].bunky[6]==='200',JSON.stringify(r3[0].bunky));
check('u slité hodnoty je ⚠ a tooltip řekne odkud se měří',
  r3[0].slito[5]&&r3[0].tipy[5]==='spotřeba od 2026-05-31',
  JSON.stringify({slito:r3[0].slito[5],tip:r3[0].tipy[5]}));

const cerven=await mesRadek3('2026-06');
check('měsíc bez odečtu elektřiny nemá spotřebu',
  cerven&&cerven.bunky[2]==='—'&&cerven.bunky[3]==='—',JSON.stringify(cerven));
check('měsíc bez odečtu je označený ⚠',cerven&&cerven.vymena,JSON.stringify(cerven));
// Bez odečtu není náklad elektřiny jen měsíční fix — není vůbec. A dokud
// není celý náklad, nemá se co srovnávat se zálohou.
check('bez odečtu není náklad elektřiny ani rozdíl proti záloze',
  cerven&&cerven.bunky[4]==='—'&&cerven.bunky[8]==='—',JSON.stringify(cerven));
check('voda se vyúčtuje dál (6 × 90 = 540)',cerven&&cerven.bunky[5]==='540',
  JSON.stringify(cerven));
// V grafu musí takový měsíc zůstat prázdný, ne spadnout na nulu.
const grafCerven=await pg.evaluate(()=>{
  const c=[...document.querySelectorAll('#energie-graf .bar-col')][5];
  return [...c.querySelectorAll('.bar-par>div')].map(d=>d.title);
});
check('v grafu je měsíc bez odečtu prázdný, ne nulový',
  grafCerven.includes('06/2026: bez odečtu'),JSON.stringify(grafCerven));
const cervenec=await mesRadek3('2026-07');
check('slitý měsíc je taky označený ⚠ — není srovnatelný',
  cervenec&&cervenec.vymena&&cervenec.bunky[2]==='100',JSON.stringify(cervenec));
check('nikde negativní spotřeba',
  !r3.some(r=>r.bunky.slice(4,10).some(v=>v.startsWith('-')||v.startsWith('−'))),
  JSON.stringify(r3.map(r=>r.bunky)));
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(800);

console.log('\n== 15f. vynulované měřidlo bez stavu toho druhého ==');
// Reálný případ ze 7/2025: vodoměr se měnil hned po odečtu k 30. 6., takže
// k témuž dni patří i vynulovaný nový vodoměr — ale stav elektroměru se
// k výměně vody nezapisuje. Takový řádek o elektřině nic netvrdí a nesmí
// kvůli němu měsíc spadnout do ⚠.
await klik('.tab:text-is("Energie")'); await pg.waitForTimeout(400);
const mesRadek4=async m=>pg.evaluate(mm=>{
  const tr=[...document.querySelectorAll('#energie-mesice tbody tr')]
    .find(x=>x.children[0].textContent.trim().startsWith(mm));
  return tr?{bunky:[...tr.children].map(td=>td.textContent.replace(/[\s  ]+/g,' ').trim()),
             vymena:!!tr.querySelector('.vymena')}:null;
},m);

await fill('#od-datum','2026-05-31');
await fill('#od-voda','20'); await fill('#od-t1','1200'); await fill('#od-t2','5800');
await klik('#btn-odecet'); await pg.waitForTimeout(500);
// Vynulovaný vodoměr k témuž dni, elektroměr prázdný.
calls.length=0;
await fill('#od-datum','2026-05-31');
await fill('#od-voda','0'); await fill('#od-t1',''); await fill('#od-t2','');
await zaskrtni('#od-vym-voda');
await klik('#btn-odecet'); await pg.waitForTimeout(500);
check('vynulovaný vodoměr k témuž dni projde',
  calls.some(c=>c.method==='POST'&&c.url.includes('energie_odecty')),
  await pg.textContent('.toast').catch(()=>''));
await odskrtni('#od-vym-voda');

const kveten2=await mesRadek4('2026-05');
check('voda se počítá dál (8 m³) a výměna přidá nulu',
  kveten2&&kveten2.bunky[1]==='8',JSON.stringify(kveten2));
check('elektřina měsíce se vynulovaným vodoměrem nerozbije (50 / 200)',
  kveten2&&kveten2.bunky[2]==='50'&&kveten2.bunky[3]==='200',JSON.stringify(kveten2));
// Tohle je ta oprava: řádek bez stavu elektroměru o elektřině nic netvrdí.
check('měsíc není ⚠ jen proto, že řádek nenese druhé měřidlo',
  kveten2&&!kveten2.vymena,JSON.stringify(kveten2));

// A nový vodoměr se od nuly počítá dál.
await fill('#od-datum','2026-06-30');
await fill('#od-voda','6'); await fill('#od-t1','1250'); await fill('#od-t2','5900');
await klik('#btn-odecet'); await pg.waitForTimeout(500);
const cerven2=await mesRadek4('2026-06');
check('nový vodoměr se počítá od nuly (6 m³)',
  cerven2&&cerven2.bunky[1]==='6',JSON.stringify(cerven2));
check('následující měsíc je úplný, bez ⚠',cerven2&&!cerven2.vymena,JSON.stringify(cerven2));
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(800);

console.log('\n== 15g. zaplaceno z osnovy a zúčtovací období ==');
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(800);
await klik('.tab:text-is("Energie")'); await pg.waitForTimeout(400);
const enP=await pg.evaluate(()=>{
  const r={};
  for(const m of energieMesice())r[m.mesic]=m;
  return r;
});
// Ceník zálohy nedefinuje, bere se zaplacené z osnovy: 2 000 elektřina
// + 900 čtvrtletní voda. Internet 500 Kč je pod Zálohami taky a nepatří tam.
check('zaplaceno je součet obou energií (2 900)',enP['2026-02'].zaplaceno===2900,
  JSON.stringify(enP['2026-02']));
// Voda se platí čtvrtletně, takže měsíc bez její faktury je skutečná nula,
// ne chybějící údaj — jinak by se rozdíl přestal počítat ve třech měsících ze čtyř.
check('měsíc bez faktury za vodu je nula, ne neznámo',enP['2026-04'].zaplaceno===2000,
  JSON.stringify(enP['2026-04']));
check('rozdíl se počítá i tam (2 000 − 1 630 = 370)',enP['2026-04'].rozdil===370,
  JSON.stringify(enP['2026-04']));
// Měsíc, kde chybí jedno z měřidel, se srovnat nedá ani když se zaplatilo.
check('neúplný měsíc rozdíl nepředstírá',
  enP['2026-03'].zaplaceno===2000&&enP['2026-03'].rozdil===null,JSON.stringify(enP['2026-03']));
check('kumulace vynechaný měsíc přeskočí, ne vynuluje',
  enP['2026-04'].kumul===1370,JSON.stringify(enP['2026-04']));
check('období s nesrovnatelným měsícem je označené za neúplné',
  enP['2026-04'].kumulNeuplna===true,JSON.stringify(enP['2026-04']));

// Před první zapsanou platbou se nedopočítává nula: do 2026 ležely platby na
// společné kategorii Zálohy vedle telefonů a internetu.
const predPlatbou=await pg.evaluate(()=>{
  const puv=zaznamy.slice();
  zaznamy=zaznamy.filter(z=>z.datum!=='2026-01-15');
  const m={};
  for(const x of energieMesice())m[x.mesic]=x;
  zaznamy=puv;
  return {leden:m['2026-01'].zaplaceno,unor:m['2026-02'].zaplaceno};
});
check('měsíc před první platbou má neznámo, ne nulu',predPlatbou.leden===null,
  JSON.stringify(predPlatbou));
check('od první platby dál se počítá',predPlatbou.unor===2900,JSON.stringify(predPlatbou));

// Vyúčtování je k 30. 9., takže k 1. 10. kumulace začíná od nuly. Bez resetu
// by se nedoplatek táhl přes vyúčtování dál a období by se slila.
const obd=await pg.evaluate(()=>{
  const puvO=odecty.slice(), puvZ=zaznamy.slice();
  const od=(id,datum,voda,t1,t2)=>({id,datum,voda,t1,t2,vymena_vodomer:false,
    vymena_elektromer:false,poznamka:null,zdroj_radek:id});
  odecty=odecty.concat([od(9001,'2026-09-30','20','1200','5800'),
                        od(9002,'2026-10-31','25','1250','5900')]).sort(poradiOdectu);
  const pl=(id,datum)=>({id,datum,castka:'2000.00',typ:'vydaj',typ_polozky:'skutecnost',
    kategorie_id:21,kde:'Elektrina',poznamka:null,penezenka_id:null});
  zaznamy=zaznamy.concat([pl(9003,'2026-09-10'),pl(9004,'2026-10-10')]);
  const m={};
  for(const x of energieMesice())m[x.mesic]=x;
  odecty=puvO;zaznamy=puvZ;
  return {zari:m['2026-09'],rijen:m['2026-10']};
});
check('září patří do končícího období',obd.zari.obdobi===2025,JSON.stringify(obd.zari));
check('říjen už do nového',obd.rijen.obdobi===2026,JSON.stringify(obd.rijen));
// Tohle je ta podstata: nedoplatek ze září se do října nepřenese.
check('kumulace se k 1. 10. vynuluje',obd.rijen.kumul===obd.rijen.rozdil,
  JSON.stringify({rijen:obd.rijen.kumul,rozdil:obd.rijen.rozdil,zari:obd.zari.kumul}));
check('v září se ještě kumulovalo přes víc měsíců',obd.zari.kumul>obd.rijen.kumul,
  JSON.stringify({zari:obd.zari.kumul,rijen:obd.rijen.kumul}));
check('nové období už není označené za neúplné',obd.rijen.kumulNeuplna===false,
  JSON.stringify(obd.rijen));

// Ceník drží jen sazby — záloha se z něj přestěhovala do osnovy.
const ceHlav=await pg.evaluate(()=>[...document.querySelectorAll('#energie-cenik thead th')]
  .map(th=>th.textContent.trim()));
check('ceník už zálohy nenabízí',!ceHlav.some(h=>/zálo/i.test(h)),JSON.stringify(ceHlav));
check('pole zálohy ve formuláři ceníku nejsou',
  (await pg.locator('#ce-zal-el, #ce-zal-voda').count())===0);
const mesHlav=await pg.evaluate(()=>[...document.querySelectorAll('#energie-mesice thead th')]
  .map(th=>th.textContent.trim()));
check('tabulka měsíců má zaplaceno a kumulativně',
  mesHlav.includes('zaplaceno')&&mesHlav.includes('kumulativně')&&!mesHlav.includes('záloha'),
  JSON.stringify(mesHlav));
// Řádek, kde období začíná, to musí říct — jinak vypadá skok v kumulaci jako chyba.
const rijenZnacka=await pg.evaluate(()=>{
  const r=[...document.querySelectorAll('#energie-mesice tbody tr')]
    .find(tr=>tr.children[0].textContent.trim().startsWith('2026-01'));
  return r?r.children[9].innerHTML:null;
});
check('leden není začátek období, značku nemá',rijenZnacka!==null&&!/↺/.test(rijenZnacka),
  String(rijenZnacka));

console.log('\n== 16. spoření: čisté jmění, změna, projekce (#10) ==');
await klik('.tab:text-is("Spoření")'); await pg.waitForTimeout(300);
check('záložka Spoření je vidět',await pg.isVisible('#view-sporeni'));
check('prázdný stav se neukazuje',!(await pg.isVisible('#sporeni-empty')));

const sp=await pg.evaluate(()=>{
  const r={};
  for(const tr of document.querySelectorAll('#sporeni-table tbody tr')){
    const td=[...tr.children].map(x=>x.textContent.replace(/[\s\u00a0\u202f]+/g,' ').trim());
    r[td[0].slice(0,10)]=td;
  }
  return r;
});
// 2021-02: investice 210+310 = 520 000, aktiva +110 = 630 000,
// závazky −2 085 000 → čisté −1 455 000; změna proti lednu (−1 500 000) = +45 000;
// cashflow 5 000 + 45 000 − 20 000 = 30 000
check('UNIQUA a Amundi jsou jeden sloupec Investice (520 000)',
  sp['2021-02-01'] && sp['2021-02-01'][2]==='520 000',JSON.stringify(sp['2021-02-01']));
check('aktiva jsou penzijko + investice (630 000)',
  sp['2021-02-01'] && sp['2021-02-01'][3]==='630 000',JSON.stringify(sp['2021-02-01']));
check('závazky jsou hypotéka + půjčky (−2 085 000)',
  sp['2021-02-01'] && /^[-−]2 085 000$/.test(sp['2021-02-01'][6]),JSON.stringify(sp['2021-02-01']));
check('čisté jmění = aktiva + závazky (−1 455 000)',
  sp['2021-02-01'] && /^[-−]1 455 000$/.test(sp['2021-02-01'][7]),JSON.stringify(sp['2021-02-01']));
check('změna proti předchozímu snímku (+45 000)',
  sp['2021-02-01'] && sp['2021-02-01'][8]==='+45 000',JSON.stringify(sp['2021-02-01']));
check('cashflow = Áčkarta + Účet − rezerva (30 000)',
  sp['2021-02-01'] && sp['2021-02-01'][11]==='30 000',JSON.stringify(sp['2021-02-01']));
check('první snímek nemá s čím srovnat',
  sp['2021-01-01'] && sp['2021-01-01'][8]==='—',JSON.stringify(sp['2021-01-01']));
check('bez zůstatků zůstane cashflow prázdný, ne nula',
  sp['2021-01-01'] && sp['2021-01-01'][11]==='—',JSON.stringify(sp['2021-01-01']));
// Hlavička musí sedět na data, ne jen počtem sloupců.
const spHlav=await pg.evaluate(()=>[...document.querySelectorAll('#sporeni-table thead th')]
  .map(th=>th.textContent.trim()));
check('v hlavičce je Investice a žádná UNIQUA ani Amundi',
  spHlav.includes('Investice')&&!spHlav.includes('UNIQUA')&&!spHlav.includes('Amundi'),
  JSON.stringify(spHlav));
// Garant byl ve všech snímcích kromě tří nula; jeho historické zůstatky se
// slily do Půjček, takže se nesmí ztratit ani sloupec navíc nezůstat.
check('sloupec Garant je pryč',!spHlav.includes('Garant'),JSON.stringify(spHlav));
// Mezi únorem a dubnem chybí březen — změna je za dva měsíce a musí to být vidět.
check('díra v řadě je na řádku označená',
  sp['2021-04-01'] && /\u26a0/.test(sp['2021-04-01'][0]),JSON.stringify(sp['2021-04-01']));
check('měsíc bez díry označený není',
  sp['2021-02-01'] && !/\u26a0/.test(sp['2021-02-01'][0]),JSON.stringify(sp['2021-02-01']));
check('projekce je odlišená od skutečnosti',
  sp['2021-05-01'] && /odhad/.test(sp['2021-05-01'][0]),JSON.stringify(sp['2021-05-01']));
check('skutečné snímky se za projekci nevydávají',
  sp['2021-04-01'] && !/odhad/.test(sp['2021-04-01'][0]),JSON.stringify(sp['2021-04-01']));

// Stejná past jako u Energie: .badge se v .rok-table pod 640 px schovává a
// „tohle je odhad, ne skutečnost" je přesně to, co zmizet nesmí.
await pg.setViewportSize({width:390,height:800}); await pg.waitForTimeout(200);
check('označení projekce je vidět i na mobilu',
  await pg.isVisible('#sporeni-table .projekce'));
await pg.setViewportSize({width:1280,height:720}); await pg.waitForTimeout(200);

const skarty=txt(await pg.textContent('#sporeni-karty'));
// Karty berou poslední SKUTEČNÝ snímek (2021-04), ne projekci (2021-05).
check('karta čistého jmění bere poslední skutečný snímek',
  skarty.includes('2021-04-01')&&skarty.includes('1 410 000'),skarty);
check('karta nepočítá s projekcí',!skarty.includes('2021-05-01'),skarty);
check('karta spoření sečte aktiva (660 000)',skarty.includes('660 000 Kč'),skarty);
check('karta závazků ukazuje kladné číslo (2 070 000)',skarty.includes('2 070 000 Kč'),skarty);

const graf=await pg.evaluate(()=>{
  const sv=document.querySelector('#sporeni-graf svg');
  if(!sv)return null;
  return [...sv.querySelectorAll('polyline')].map(p=>({
    body:p.getAttribute('points').trim().split(/\s+/).length,
    carkovana:!!p.getAttribute('stroke-dasharray')}));
});
check('graf je spojnice, ne sloupce',graf&&graf.length===2,JSON.stringify(graf));
check('skutečnost je plná čára přes tři body',
  graf&&graf[0].body===3&&!graf[0].carkovana,JSON.stringify(graf));
// Projekce musí začít v posledním skutečném bodě, jinak je v čáře díra.
check('projekce je čárkovaná a navazuje na skutečnost',
  graf&&graf[1].body===2&&graf[1].carkovana,JSON.stringify(graf));

console.log('\n== 16b. fondy pod Investicemi ==');
await klik('.tab:text-is("Spoření")'); await pg.waitForTimeout(300);
check('blok výkonnosti fondů je vidět',await pg.isVisible('#fondy-blok'));
const fo=await pg.evaluate(()=>{
  const o={};
  for(const tr of document.querySelectorAll('#fondy-table tbody tr')){
    const td=[...tr.querySelectorAll('td')].map(x=>x.textContent.trim());
    o[td[0].replace(/\s+/g,' ')]=td;
  }
  return o;
});
const fk=Object.keys(fo);
check('fond bez jediného stavu se nevypisuje',!fk.some(k=>/Fond bez stavu/.test(k)),fk.join('|'));
check('fondy jsou v pořadí ze sheetu',
  fk[0].startsWith('Akciovy')&&fk[1].startsWith('Stary')&&fk[2].startsWith('Novy'),fk.join('|'));
const fAkc=fo[fk.find(k=>k.startsWith('Akciovy'))];
// 290 000 → 300 000 při vkladu 1 000 je zisk 9 000; druhý krok (do 2021-04) je
// přesunový měsíc a nepočítá se, jinak by se přičetlo i 10 000 z přeskládání.
check('hodnota fondu je poslední stav (310 000)',txt(fAkc[2])==='310 000',JSON.stringify(fAkc));
check('vložené se dopočte z měsíčního vkladu (1 000)',txt(fAkc[3])==='1 000',JSON.stringify(fAkc));
check('zisk je změna bez vkladu (+9 000)',txt(fAkc[4])==='+9 000',JSON.stringify(fAkc));
check('výnos je přepočtený na rok (+37,2 %)',txt(fAkc[5])==='+37,2 %',JSON.stringify(fAkc));
check('přesunový měsíc se do sledovaných nepočítá (1 m)',txt(fAkc[6])==='1 m',JSON.stringify(fAkc));
const fStary=fo[fk.find(k=>k.startsWith('Stary'))];
check('skončený fond je označený ⚠',/⚠/.test(fk.find(k=>k.startsWith('Stary'))),fk.join('|'));
check('fond bez vkladu má u vkladu pomlčku',txt(fStary[1])==='—',JSON.stringify(fStary));
check('zisk fondu bez vkladu je celá změna (+10 000)',txt(fStary[4])==='+10 000',JSON.stringify(fStary));
const fNovy=fo[fk.find(k=>k.startsWith('Novy'))];
check('fond s jediným snímkem nepředstírá výkonnost',
  txt(fNovy[4])==='—'&&txt(fNovy[5])==='—',JSON.stringify(fNovy));
const fPuj=fo[fk.find(k=>/Pujcka/.test(k))];
check('půjčka je označená jako půjčka',/půjčka/.test(fk.find(k=>/Pujcka/.test(k))),fk.join('|'));
check('u půjčky se výnos nepočítá',/splácím sám sobě/.test(fPuj.join(' ')),JSON.stringify(fPuj));
const fSoucet=await pg.evaluate(()=>[...document.querySelectorAll('#fondy-table tbody tr.soucet td')]
  .map(x=>x.textContent.trim()));
// Součet hodnot je jen za fondy, které se drží: 310 000 + 140 000. Půjčka
// (90 000) do investic nepatří a „Stary fond" (120 000) už v portfoliu není —
// jeho poslední stav by v součtu lhal.
check('součet nezahrnuje půjčku ani skončený fond (450 000)',
  txt(fSoucet[2])==='450 000',JSON.stringify(fSoucet));
// Zisk se naopak sčítá i za skončený fond: 9 000 + 10 000 vydělal.
check('součet zisků bere i skončený fond (+19 000)',
  txt(fSoucet[4])==='+19 000',JSON.stringify(fSoucet));

// Ztráta i procenta stojí v řádku vedle sebe a musí mít stejné mínus —
// toLocaleString sází spojovník, zbytek appky typografické −.
const ztrata=await pg.evaluate(()=>{
  const puv=JSON.parse(JSON.stringify(fondyStavy));
  fondyStavy.find(s=>s.fond_id===1&&s.datum==='2021-02-01').hodnota='270000.00';
  const tr=[...new DOMParser().parseFromString('<table>'+fondyTabulka()+'</table>','text/html')
    .querySelectorAll('tbody tr')][0];
  fondyStavy.length=0;fondyStavy.push(...puv);
  return [...tr.querySelectorAll('td')].map(x=>x.textContent.trim());
});
check('ztráta má typografické mínus, ne spojovník',
  txt(ztrata[4])==='\u221221 000'&&txt(ztrata[5]).startsWith('\u2212'),JSON.stringify(ztrata));

// Rozpad investic za snímek: součet fondů musí sedět na číslo ve sloupci.
const invKlik=await pg.evaluate(()=>{
  const o={};
  for(const tr of document.querySelectorAll('#sporeni-table tbody tr')){
    const td=[...tr.querySelectorAll('td')];
    o[td[0].textContent.trim().slice(0,10)]=
      {klik:td[2].classList.contains('klik'),hodnota:td[2].textContent.trim()};
  }
  return o;
});
check('snímek s fondy je klikací',invKlik['2021-04-01'].klik,JSON.stringify(invKlik));
check('projekce bez fondů klikací není',!invKlik['2021-05-01'].klik,JSON.stringify(invKlik));
await klik('#sporeni-table tbody tr:nth-child(2) td.klik');
await pg.waitForTimeout(200);
check('rozpad investic se otevřel',await pg.isVisible('#rozpad'));
const rozInv=await pg.evaluate(()=>({
  titulek:document.getElementById('rozpad-titulek').textContent,
  podtitulek:document.getElementById('rozpad-podtitulek').textContent,
  soucet:document.getElementById('rozpad-soucet').textContent,
  radky:[...document.querySelectorAll('#rozpad-telo .rozpad-radek')]
    .map(r=>r.textContent.replace(/\s+/g,' ').trim())}));
check('rozpad je za správný snímek',
  rozInv.titulek==='Investice'&&rozInv.podtitulek.includes('2021-04-01'),JSON.stringify(rozInv));
// 310 000 + 140 000 + 90 000 = 540 000 = uniqua 220 000 + amundi 320 000.
check('součet rozpadu sedí na sloupec Investice (540 000)',
  txt(rozInv.soucet)==='540 000 Kč',JSON.stringify(rozInv));
check('rozpad vypsal všechny tři fondy',rozInv.radky.length===3,JSON.stringify(rozInv));
check('rozpad je od největšího',/Akciovy/.test(rozInv.radky[0]),JSON.stringify(rozInv));
// 2021-03 ve snímcích chybí, takže pohyb je proti 2021-02 (90 000 − 100 000)
// a je za dva měsíce, ne za jeden. Dokud se hledal striktně předchozí měsíc,
// nezobrazil se u takového snímku pohyb vůbec.
check('rozpad ukazuje pohyb proti předchozímu snímku fondu',
  rozInv.radky.some(r=>txt(r).includes('−10 000 Kč za 2 měsíce')),JSON.stringify(rozInv));
check('nově vzniklý fond pohyb nepředstírá',
  rozInv.radky.some(r=>/Novy fond/.test(r)&&!/za \d+ měsíc/.test(r)),JSON.stringify(rozInv));
await pg.evaluate(()=>zavriRozpad());
await pg.waitForTimeout(150);

// Historie jednoho fondu — klikem na jeho řádek.
await klik('#fondy-table tbody tr:nth-child(1)');
await pg.waitForTimeout(200);
const rozF=await pg.evaluate(()=>({
  titulek:document.getElementById('rozpad-titulek').textContent,
  podtitulek:document.getElementById('rozpad-podtitulek').textContent,
  soucet:document.getElementById('rozpad-soucet').textContent,
  radky:[...document.querySelectorAll('#rozpad-telo .rozpad-radek')]
    .map(r=>r.textContent.replace(/\s+/g,' ').trim())}));
check('historie fondu se otevřela',rozF.titulek==='Akciovy fond',JSON.stringify(rozF));
check('v podtitulku je měsíční vklad i zisk',
  txt(rozF.podtitulek).includes('vklad 1 000 Kč/měs')&&txt(rozF.podtitulek).includes('+9 000'),
  JSON.stringify(rozF));
check('historie jde od nejnovějšího',txt(rozF.radky[0]).includes('2021-04'),JSON.stringify(rozF));
check('přesunový měsíc je v historii přiznaný',
  /přeskládání portfolia/.test(rozF.radky[0]),JSON.stringify(rozF));
check('běžný měsíc rozdělí pohyb na vklad a výnos',
  txt(rozF.radky[1]).includes('z toho vklad 1 000 Kč')&&txt(rozF.radky[1]).includes('výnos +9 000'),
  JSON.stringify(rozF));
check('první snímek nepředstírá pohyb',
  txt(rozF.radky[2]).includes('první snímek'),JSON.stringify(rozF));
await pg.evaluate(()=>zavriRozpad());
await pg.waitForTimeout(150);

console.log('\n== 17. převody mezi peněženkami (#11) ==');
await klik('.tab:text-is("Přehled")'); await pg.waitForTimeout(300);
const pr=await pg.evaluate(()=>{
  const c=s=>{const t=(document.getElementById(s)||{}).textContent||'';
    const v=t.replace(/[^\d-]/g,'');return v?parseInt(v,10):null;};
  return {vydaje:c('sum-vydaje'),prijmy:c('sum-prijmy'),zustatek:c('sum-zustatek'),
          mand:(document.getElementById('sum-vydaje-mand')||{}).textContent||''};
});
// Skutečné výdaje měsíce jsou 1 200 + 800. Odchozí noha převodu (2 000) se
// nepočítá — kdyby ano, vyšlo by 4 000 a podíl mandatorních by spadl na půlku.
check('odchozí noha převodu není výdaj (2 000, ne 4 000)',pr.vydaje===2000,JSON.stringify(pr));
// Příjem měsíce je mzda 90 000. Příchozí noha (2 000) není příjem domácnosti.
check('příchozí noha převodu není příjem (93 000, ne 95 000)',pr.prijmy===93000,JSON.stringify(pr));
// Zůstatek naopak obě nohy počítá: 10 000 + 90 000 − 1 200 − 800 − 2 000 + 2 000.
check('zůstatek obě nohy započítá (101 000)',pr.zustatek===101000,JSON.stringify(pr));
// 800 z 2 000 je 40 %; se započítaným převodem by to bylo 20 %.
check('podíl mandatorních se počítá z výdajů bez převodů (40 %)',
  /40 % výdajů/.test(pr.mand),pr.mand);

await klik('.tab:text-is("Rok")'); await pg.waitForTimeout(400);
const rokPrevod=await pg.evaluate(()=>{
  const tr=document.querySelector('#rok-table tr.soucet');
  return tr?[...tr.children].map(x=>x.textContent.replace(/[\s\u00a0\u202f]+/g,' ').trim()):null;
});
// Buňka aktuálního měsíce: sloupec 0 je kategorie, pak 12× dvojice plán|skut.
// 90 000 − 1 200 − 800 = 88 000. S převodem by to bylo 86 000 a v rozpadu po
// kategoriích by u Ostatni seděly 2 000 navíc; obě nohy by se v součtu
// vyrušily, takže na celkovém čísle by to nebylo vidět.
const mIdx=new Date().getMonth();
check('matice Rok převod ignoruje (91 000 za aktuální měsíc)',
  rokPrevod&&rokPrevod[2+2*mIdx]==='91 000',JSON.stringify(rokPrevod&&rokPrevod[2+2*mIdx]));
const katOstatni=await pg.evaluate(()=>{
  for(const tr of document.querySelectorAll('#rok-table tbody tr')){
    if(tr.children[0].textContent.includes('Ostatni'))
      return [...tr.children].map(x=>x.textContent.replace(/[\s\u00a0\u202f]+/g,' ').trim());
  }
  return null;
});
check('kategorie převodu nesebrala jeho částku',
  katOstatni&&!katOstatni.some(v=>v==='-2 800'||v==='−2 800'),JSON.stringify(katOstatni));

// Zápis převodu: dvě nohy, jedna skupina, obě bez kategorie.
await klik('.tab:text-is("Peněženky")'); await pg.waitForTimeout(300);
calls.length=0;
await vyber('#pr-z','1'); await vyber('#pr-do','2');
await fill('#pr-castka','1500'); await fill('#pr-datum',d(9));
await fill('#pr-pozn','test převod');
await klik('#btn-prevod'); await pg.waitForTimeout(500);
const postPr=calls.find(c=>c.method==='POST'&&c.url.includes('/rest/v1/zaznamy'));
const telo=postPr?JSON.parse(postPr.body):null;
check('převod posílá dvě nohy najednou',Array.isArray(telo)&&telo.length===2,JSON.stringify(telo));
check('nohy mají opačný typ',telo&&telo[0].typ==='vydaj'&&telo[1].typ==='prijem',JSON.stringify(telo));
check('nohy jsou na různých peněženkách',telo&&telo[0].penezenka_id===1&&telo[1].penezenka_id===2,
  JSON.stringify(telo));
check('nohy sdílí jednu skupinu',telo&&telo[0].prevod_skupina&&telo[0].prevod_skupina===telo[1].prevod_skupina,
  JSON.stringify(telo));
check('převod nedostane kategorii',telo&&telo[0].kategorie_id===null&&telo[1].kategorie_id===null,
  JSON.stringify(telo));

// Pojistky ve formuláři. Stejná peněženka na obou stranách není převod.
calls.length=0;
await vyber('#pr-do','1'); await fill('#pr-castka','100');
await klik('#btn-prevod'); await pg.waitForTimeout(300);
check('převod na sebe sama neprojde',
  !calls.some(c=>c.method==='POST'),calls.map(c=>c.method+' '+c.url).join(' | '));
await vyber('#pr-do','2'); await fill('#pr-castka','-50');
await klik('#btn-prevod'); await pg.waitForTimeout(300);
check('záporná částka neprojde',
  !calls.some(c=>c.method==='POST'),calls.map(c=>c.method+' '+c.url).join(' | '));
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(800);

console.log('\n== 18. osnova bez omezení na příjem/výdaj ==');
await klik('.tab:text-is("Osnova")'); await pg.waitForTimeout(300);
// Kategorie mívaly typ, který rozhodoval, kdy se nabídnou. Vratka nebo doplatek
// ale může přijít kdekoli, takže by všude muselo stát „obojí" a filtr by jen
// překážel — pole i odznaky jsou pryč.
check('ve formuláři osnovy už typ není',(await pg.locator('#o-typ').count())===0);
const strom=txt(await pg.textContent('#cat-tree'));
check('v osnově nezůstaly odznaky typu',
  !/příjem|výdaj/i.test(strom),strom);

await klik('.tab:text-is("Záznamy")'); await pg.waitForTimeout(300);
const nabidka=async typ=>{
  await vyber('#z-typ',typ); await pg.waitForTimeout(200);
  return pg.evaluate(()=>[...document.querySelectorAll('#z-kategorie option, #z-kategorie optgroup')]
    .map(o=>o.label||o.textContent.trim()));
};
const uVydaje=await nabidka('vydaj'), uPrijmu=await nabidka('prijem');
// Jádro věci: nabídka je u obou směrů stejná.
check('nabídka kategorií je u příjmu i výdaje stejná',
  JSON.stringify(uVydaje)===JSON.stringify(uPrijmu),JSON.stringify({uVydaje,uPrijmu}));
check('dřív jen výdajová kategorie je i u příjmu',uPrijmu.includes('Ostatni'),
  JSON.stringify(uPrijmu));
check('dřív jen příjmová kategorie je i u výdaje',uVydaje.some(x=>x.includes('Mzda')),
  JSON.stringify(uVydaje));
check('podkategorie se nabízejí taky',uPrijmu.includes('Elektrina'),JSON.stringify(uPrijmu));

// Přepnutí příjem/výdaj nesmí shodit už vybranou kategorii — dřív se nabídka
// přestavěla a výběr zmizel, teď se měnit nemá co.
await vyber('#z-typ','vydaj'); await pg.waitForTimeout(150);
const katId=await pg.evaluate(()=>{
  const o=[...document.querySelectorAll('#z-kategorie option')].find(x=>x.textContent.includes('Albert'));
  return o?o.value:null;
});
await vyber('#z-kategorie',katId); await pg.waitForTimeout(150);
await vyber('#z-typ','prijem'); await pg.waitForTimeout(200);
check('vybraná kategorie přežije přepnutí typu',
  (await hodnota('#z-kategorie'))===katId,
  await hodnota('#z-kategorie'));

// Úprava kategorie musí dál fungovat, jen bez typu.
await klik('.tab:text-is("Osnova")'); await pg.waitForTimeout(300);
calls.length=0;
await klik('#cat-tree .cat-item.top:has-text("Ostatni") .edit-btn'); await pg.waitForTimeout(300);
check('úprava předvyplní název',(await hodnota('#o-nazev'))==='Ostatni');
check('úroveň se při úpravě nedá přepnout',await pg.isDisabled('#o-uroven'));
await fill('#o-nazev','Ostatni jinak');
await klik('#btn-osnova'); await pg.waitForTimeout(500);
const patchO=calls.find(c=>c.method==='PATCH'&&c.url.includes('/rest/v1/osnova'));
check('uložení pošle PATCH s názvem',
  patchO&&JSON.parse(patchO.body).nazev==='Ostatni jinak',patchO?patchO.body:'žádný PATCH');
check('PATCH už typ neposílá',patchO&&!('typ' in JSON.parse(patchO.body)),
  patchO?patchO.body:'');
check('po uložení se formulář vrátí do režimu přidání',
  (await hodnota('#o-nazev'))===''&&!(await pg.isDisabled('#o-uroven')));

await klik('#cat-tree .cat-item.top:has-text("Mzda") .edit-btn'); await pg.waitForTimeout(300);
calls.length=0;
await klik('#btn-cancel-osnova'); await pg.waitForTimeout(300);
check('zrušení úprav nic neuloží',!calls.some(c=>c.method==='PATCH'));
check('zrušení uklidí formulář',
  (await hodnota('#o-nazev'))===''&&!(await pg.isDisabled('#o-uroven')));
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(800);

console.log('\n== 19. souhrn za každý rok (#graf v Přehledu) ==');
await klik('.tab:text-is("Přehled")'); await pg.waitForTimeout(400);
const ro=await pg.evaluate(()=>[...document.querySelectorAll('#roky-chart .bar-col')].map(c=>({
  rok:c.querySelector('.bar-col-label').textContent.trim(),
  saldo:c.querySelector('.bar-col-val').textContent.trim(),
  popis:(c.getAttribute('title')||'').replace(/[\s\u00a0\u202f]+/g,' '),
  neuplny:c.classList.contains('neuplny'),
  bary:[...c.querySelectorAll('.bar-par>div')].length})));
// Mock má data jen v letošním a příštím měsíci téhož roku, takže sloupec je jeden.
check('sloupec za každý rok s daty',ro.length===1,JSON.stringify(ro));
check('dva bary na rok — příjmy a výdaje',ro[0]&&ro[0].bary===2,JSON.stringify(ro));
// Příjmy 93 000, výdaje 1 200 + 800 + 4 000 (jiný měsíc téhož roku)
// + 13 400 zaplacených energií a internetu = 19 400.
// Převod (2 000 ven i dovnitř) se nepočítá, plán taky ne.
check('saldo je příjmy − výdaje bez plánu a převodů (+74k)',
  ro[0]&&ro[0].saldo==='+74k',JSON.stringify(ro));
check('popisek nese obě čísla',
  ro[0]&&/93 000/.test(ro[0].popis)&&/19 400/.test(ro[0].popis),ro[0]&&ro[0].popis);
// Letošek ještě neskončil, takže se s hotovými roky srovnávat nedá.
check('běžící rok je označený jako neúplný',ro[0]&&ro[0].neuplny,JSON.stringify(ro));
check('neúplný rok nese značku v popisku',ro[0]&&/\u26a0/.test(ro[0].rok),JSON.stringify(ro));

console.log('\n== 20. Rok: třetí tabulka přes všechny roky ==');
await klik('.tab:text-is("Rok")'); await pg.waitForTimeout(500);
check('tabulka všech let je vidět',await pg.isVisible('#roky-kat-blok'));
const vr=async()=>pg.evaluate(()=>{
  const cis=t=>{const v=t.replace(/[^\d+-]/g,'');return v?parseInt(v,10):0;};
  const o={};
  for(const tr of document.querySelectorAll('#roky-kat-table tbody tr')){
    const td=[...tr.children].map(x=>x.textContent.trim());
    o[td[0].replace(/[▸▾↳]/g,'').replace(/výdaj|příjem i výdaj|příjem/,'').trim()]=td.slice(1).map(cis);
  }
  const hl=[...document.querySelectorAll('#roky-kat-table th.mesic')].map(t=>t.textContent.trim());
  return {radky:o,hlavicka:hl};
});
const vsechny=await vr();
check('sloupec na každý rok s daty',vsechny.hlavicka.length===1,JSON.stringify(vsechny.hlavicka));
check('běžící rok je i tady označený',/\u26a0/.test(vsechny.hlavicka[0]),JSON.stringify(vsechny.hlavicka));

// Nezávislá kontrola: roční sloupec musí dát totéž co sloupec „Rok" ze
// souhrnné tabulky nad ním. Obě se počítají zvlášť, tak ať se shodnou.
const zeSouhrnu=await pg.evaluate(()=>{
  const cis=t=>{const v=t.replace(/[^\d+-]/g,'');return v?parseInt(v,10):0;};
  const o={};
  for(const tr of document.querySelectorAll('#rok-souhrn tbody tr')){
    const td=[...tr.children].map(x=>x.textContent.trim());
    // 7 skupin × 3 sloupce; Rok je poslední trojice, skutečnost je prostřední
    o[td[0].replace(/[▸▾↳]/g,'').replace(/výdaj|příjem i výdaj|příjem/,'').trim()]=cis(td[1+6*3+1]);
  }
  return o;
});
const neshody=Object.entries(vsechny.radky)
  .filter(([k,v])=>zeSouhrnu[k]!==undefined&&zeSouhrnu[k]!==v[0]);
check('roční součty sedí na souhrnnou tabulku',neshody.length===0,
  JSON.stringify({neshody,vsechny:vsechny.radky,zeSouhrnu}));
check('má se co srovnávat',Object.keys(vsechny.radky).length>=3,JSON.stringify(vsechny.radky));

// Rozbalení kategorie platí pro všechny tři tabulky naráz.
const pred=Object.keys((await vr()).radky).length;
await klik('#rok-table tbody tr.rozbalitelna'); await pg.waitForTimeout(400);
const po=Object.keys((await vr()).radky).length;
check('rozbalení v matici rozbalí i tabulku let',po===pred+1,`${pred} → ${po}`);
await klik('#rok-table tbody tr.rozbalitelna'); await pg.waitForTimeout(400);

// Přepínač roku se téhle tabulky netýká — je to pohled napříč lety.
await klik('#view-rok .month-nav button:first-child'); await pg.waitForTimeout(400);
check('prázdný rok tabulku let neschová',await pg.isVisible('#roky-kat-blok'));
const poPrepnuti=await vr();
check('přepnutí roku čísla nezmění',
  JSON.stringify(poPrepnuti.radky)===JSON.stringify(vsechny.radky),
  JSON.stringify({pred:vsechny.radky,po:poPrepnuti.radky}));
await klik('#view-rok .month-nav button:last-child'); await pg.waitForTimeout(400);

console.log('\n== 21. nic nepřetéká do strany (mobil) ==');
// Hlavička se na telefon nevešla a posouvala do strany celou stránku, ne jen
// sebe — tabulky i grafy mají vlastní posuvník, takže ven nic lézt nemá.
const ZALOZKY=['Přehled','Rok','Záznamy','Peněženky','Osnova','Energie','Spoření'];
for(const sirka of [320,390,1440,1920]){
  await pg.setViewportSize({width:sirka,height:800}); await pg.waitForTimeout(250);
  const pretekaji=[];
  for(const z of ZALOZKY){
    await klik(`.tab:text-is("${z}")`); await pg.waitForTimeout(250);
    const p=await pg.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
    if(p>0)pretekaji.push(`${z}: +${p}px`);
  }
  // Hlavička nese název měsíce, takže výsledek závisel na dnešku: v říjnu
  // prošlo, „Listopad 2026" už přeteklo. Proto ještě s nejdelšími měsíci.
  const puvodniM=await pg.evaluate(()=>[cY,cM]);
  for(const m of [6,10,11]){
    await pg.evaluate(m=>{cM=m;render();},m); await pg.waitForTimeout(150);
    const p=await pg.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
    if(p>0)pretekaji.push(`měsíc ${m+1}: +${p}px`);
  }
  await pg.evaluate(([y,m])=>{cY=y;cM=m;render();},puvodniM);
  check(`na ${sirka} px se stránka neposouvá do strany`,pretekaji.length===0,pretekaji.join(', '));
}

// Matice Plán vs. skutečnost má 25 sloupců. Do čtecí šířky 1 200px se nevejde
// a scrollovala do strany i na monitoru, kam by se vešla celá — proto Rok
// strop zvedá a ostatní záložky si čtecí šířku nechávají.
await pg.setViewportSize({width:1920,height:950}); await pg.waitForTimeout(250);
await klik('.tab:text-is("Rok")'); await pg.waitForTimeout(400);
const sirkaRok=await pg.evaluate(()=>({
  trida:document.querySelector('main').classList.contains('sirsi'),
  main:document.querySelector('main').clientWidth}));
check('Rok využije šířku monitoru, ne jen čtecí sloupec',
  sirkaRok.trida&&sirkaRok.main>1200,JSON.stringify(sirkaRok));
await klik('.tab:text-is("Přehled")'); await pg.waitForTimeout(300);
const sirkaPrehled=await pg.evaluate(()=>({
  trida:document.querySelector('main').classList.contains('sirsi'),
  main:document.querySelector('main').clientWidth}));
check('ostatní záložky zůstávají v čtecí šířce',
  !sirkaPrehled.trida&&sirkaPrehled.main<=1200,JSON.stringify(sirkaPrehled));
await pg.setViewportSize({width:390,height:800}); await pg.waitForTimeout(250);
check('na mobilu je zkrácený název',
  (await pg.isVisible('.logo-kratky'))&&!(await pg.isVisible('.logo-dlouhy')));
await pg.setViewportSize({width:1280,height:720}); await pg.waitForTimeout(250);
check('na širokém displeji je celý název',
  (await pg.isVisible('.logo-dlouhy'))&&!(await pg.isVisible('.logo-kratky')));
await klik('.tab:text-is("Přehled")'); await pg.waitForTimeout(300);

console.log('\n== 22. skryté peněženky a zůstatky po letech ==');
await klik('.tab:text-is("Peněženky")'); await pg.waitForTimeout(400);
const vSeznamu=await pg.evaluate(()=>[...document.querySelectorAll('#penezenky-list .wallet-name')]
  .map(e=>e.textContent.trim()));
check('administrace ukazuje i skryté',vSeznamu.length===3,JSON.stringify(vSeznamu));
check('skrytá je v seznamu odlišená',
  (await pg.locator('#penezenky-list .wallet-list-item.skryta').count())===1);
const vTabulce=await pg.evaluate(()=>[...document.querySelectorAll('#zustatky-table tbody tr:not(.soucet) .kat')]
  .map(e=>e.textContent.trim()));
check('prázdná skrytá peněženka v zůstatcích není',vTabulce.length===2,JSON.stringify(vTabulce));

await klik('.tab:text-is("Záznamy")'); await pg.waitForTimeout(300);
const nabidkaP=await pg.evaluate(()=>[...document.querySelectorAll('#z-penezenka option')].map(o=>o.textContent.trim()));
check('skrytá se nenabízí při zápisu',!nabidkaP.some(x=>x.includes('Stravenka')),JSON.stringify(nabidkaP));
await klik('.tab:text-is("Peněženky")'); await pg.waitForTimeout(300);
const nabidkaPrevod=await pg.evaluate(()=>[...document.querySelectorAll('#pr-z option')].map(o=>o.textContent.trim()));
check('skrytá se nenabízí ani u převodu',!nabidkaPrevod.some(x=>x.includes('Stravenka')),
  JSON.stringify(nabidkaPrevod));

// Přepínač v administraci
calls.length=0;
await klik('#penezenky-list .wallet-list-item:nth-child(2) .skryt-btn'); await pg.waitForTimeout(400);
const patchSk=calls.find(c=>c.method==='PATCH'&&c.url.includes('/rest/v1/penezenky'));
check('přepínač pošle PATCH se skryta',patchSk&&JSON.parse(patchSk.body).skryta===true,
  patchSk?patchSk.body:'žádný PATCH');
// Dlaždice v Přehledu: podtitulek je stav k 1. 1. zvoleného roku, ne kotva
// peněženky z roku 2015. Mock má všechny záznamy v letošku, takže se oboje
// shoduje — kontroluje se popisek a to, že se číslo mění s přepnutím roku.
await klik('.tab:text-is("Přehled")'); await pg.waitForTimeout(300);
const dlazdice=async()=>pg.evaluate(()=>[...document.querySelectorAll('#prehled-wallets .wallet-preview')]
  .map(e=>({nazev:e.querySelector('.wallet-preview-name').textContent.trim(),
            poc:e.querySelector('.wallet-preview-init').textContent.replace(/[\s\u00a0\u202f]+/g,' ').trim()})));
const dl=await dlazdice();
check('dlaždice ukazuje počáteční stav k 1. 1. zvoleného roku',
  dl.length&&/^k 1\. 1\. \d{4}: /.test(dl[0].poc),JSON.stringify(dl));
// Všechny záznamy v mocku jsou z letoška, takže všechny peněženky letos
// „vznikly" — kotva (10 000) se ukázat nesmí, na začátku roku nic neměly.
check('peněženka vzniklá v tomto roce začíná na nule',
  dl.every(d=>/: 0 Kč$/.test(d.poc)),JSON.stringify(dl));
// A naopak: jakmile má peněženka záznam z dřívějška, počítá se kotva i s ním.
const sLonskym=await pg.evaluate(()=>{
  const r=(new Date().getFullYear()-1)+'-06-10';
  zaznamy.push({id:99901,datum:r,castka:'4000.00',typ:'vydaj',typ_polozky:'skutecnost',
    kategorie_id:null,kde:'Loni',poznamka:null,penezenka_id:1});
  renderPrehled();
  const e=[...document.querySelectorAll('#prehled-wallets .wallet-preview')]
    .find(x=>x.querySelector('.wallet-preview-name').textContent.includes('Ucet'));
  const v=e.querySelector('.wallet-preview-init').textContent.replace(/[\s\u00a0\u202f]+/g,' ');
  zaznamy=zaznamy.filter(z=>z.id!==99901); renderPrehled();
  return v;
});
// kotva 10 000 − 4 000 z loňska
check('se starším záznamem se počítá kotva mínus pohyby do konce loňska',
  sLonskym.endsWith(': 6 000 Kč'),sLonskym);
await klik('.tab:text-is("Peněženky")'); await pg.waitForTimeout(300);
check('skrytá zmizí z přehledu',await pg.evaluate(()=>
  ![...document.querySelectorAll('#prehled-wallets .wallet-preview-name')].some(e=>e.textContent.includes('Kreditka'))));
await klik('#penezenky-list .wallet-list-item:nth-child(2) .skryt-btn'); await pg.waitForTimeout(400);

// Záznam na skryté peněžence nesmí při úpravě přijít o peněženku.
await klik('.tab:text-is("Záznamy")'); await pg.waitForTimeout(300);
// Konkrétní záznam, ne „první řádek" — ten se řadí podle data a mohl by to
// být jiný, než na kterém jsme peněženku přehodili.
await pg.evaluate(()=>{const z=zaznamy.find(z=>z.id===101);z.penezenka_id=3;editZaznam(101);});
await pg.waitForTimeout(400);
check('skrytá peněženka upravovaného záznamu se do nabídky doplní',
  (await hodnota('#z-penezenka'))==='3',
  JSON.stringify(await pg.evaluate(()=>[...document.querySelectorAll('#z-penezenka option')].map(o=>o.value+':'+o.textContent))));
await pg.evaluate(()=>zavriDlg());
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(800);

// Zůstatky po letech
await klik('.tab:text-is("Peněženky")'); await pg.waitForTimeout(400);
const zuRok=async()=>pg.evaluate(()=>{
  const cis=t=>{const v=t.textContent.replace(/[^\d+-]/g,'');return v?parseInt(v,10):0;};
  const tr=[...document.querySelectorAll('#zustatky-table tbody tr:not(.soucet)')];
  const hl=[...document.querySelectorAll('#zustatky-table thead th')].map(e=>e.textContent.trim());
  return {hlavicka:hl,radky:tr.map(r=>({nazev:r.children[0].textContent.trim(),
    poc:cis(r.children[1]),pohyby:cis(r.children[2]),zust:cis(r.children[3])}))};
});
const zuLetos=await zuRok();
check('zůstatek = počáteční + pohyby',zuLetos.radky.every(r=>r.zust===r.poc+r.pohyby),
  JSON.stringify(zuLetos.radky));
// Tabulka je za celou historii, ne za rok — musí sedět na Pivot a nesmí se
// měnit s přepínačem měsíce. Rozpad po letech je v dlaždicích v Přehledu.
check('zůstatek Účtu sedí na dlaždici v Přehledu',await pg.evaluate(()=>{
  const cis=t=>{const v=t.replace(/[^\d-]/g,'');return v?parseInt(v,10):0;};
  const dl=[...document.querySelectorAll('#prehled-wallets .wallet-preview')]
    .find(e=>e.querySelector('.wallet-preview-name').textContent.includes('Ucet'));
  const tr=[...document.querySelectorAll('#zustatky-table tbody tr:not(.soucet)')]
    .find(r=>r.children[0].textContent.includes('Ucet'));
  return dl&&tr&&cis(dl.querySelector('.wallet-preview-balance').textContent)===cis(tr.children[3].textContent);
}));
await klik('header .month-nav button:first-child'); await pg.waitForTimeout(400);
const jinyMesic=await zuRok();
check('přepnutí měsíce zůstatky nemění',
  JSON.stringify(jinyMesic.radky)===JSON.stringify(zuLetos.radky),
  JSON.stringify({pred:zuLetos.radky,po:jinyMesic.radky}));
await klik('header .month-nav button:last-child'); await pg.waitForTimeout(400);

console.log('\n== 23. rozpad částky z Přehledu na záznamy ==');
await klik('.tab:text-is("Přehled")'); await pg.waitForTimeout(400);
check('rozpad je zavřený',!(await pg.isVisible('#rozpad')));
// Kategorie Jídlo: skutečnost 1 200 (Albert), plán 5 000.
const radekJidlo='#plan-vs-real-table tr:has-text("Jídlo")';
check('klikatelná je jen buňka, kde je co ukázat',
  (await pg.locator(radekJidlo+' .klik').count())===2);
await klik(radekJidlo+' td:nth-child(3)'); await pg.waitForTimeout(300);
check('rozpad se otevřel',await pg.isVisible('#rozpad'));
check('nadpis je kategorie',(await pg.textContent('#rozpad-titulek')).includes('Jídlo'));
check('podtitulek říká skutečnost a počet',
  /skutečnost · .+ · 1 položka/.test(txt(await pg.textContent('#rozpad-podtitulek'))),
  await pg.textContent('#rozpad-podtitulek'));
check('součet sedí na číslo v tabulce',
  txt(await pg.textContent('#rozpad-soucet')).includes('1 200'),
  await pg.textContent('#rozpad-soucet'));
const rozTelo=txt(await pg.textContent('#rozpad-telo'));
check('řádek nese kde i poznámku',rozTelo.includes('Albert & <i>spol</i>')&&rozTelo.includes('pozn "x" <hr>'),rozTelo);
check('HTML ze záznamu se nevyrenderuje',(await pg.locator('#rozpad-telo i').count())===0);
check('v řádku je podkategorie a peněženka',rozTelo.includes('Albert "levně"')&&rozTelo.includes('Ucet'),rozTelo);
check('jeden řádek, ne víc',(await pg.locator('#rozpad-radek, #rozpad-telo .rozpad-radek').count())===1);

await pg.keyboard.press('Escape'); await pg.waitForTimeout(250);
check('Escape rozpad zavře',!(await pg.isVisible('#rozpad')));

// Plán téže kategorie — jiný seznam, jiný součet.
await klik(radekJidlo+' td:nth-child(2)'); await pg.waitForTimeout(300);
check('rozpad plánu ukáže plánovanou částku',
  txt(await pg.textContent('#rozpad-soucet')).includes('5 000')
  &&/plán ·/.test(await pg.textContent('#rozpad-podtitulek')),
  txt(await pg.textContent('#rozpad-soucet'))+' | '+await pg.textContent('#rozpad-podtitulek'));
await klik('#rozpad',{position:{x:5,y:5}}); await pg.waitForTimeout(250);
check('klik mimo okno ho zavře',!(await pg.isVisible('#rozpad')));

// Mzda: příjem 90 000 skutečnost — jiné znaménko i barva.
await klik('#plan-vs-real-table tr:has-text("Mzda") td:nth-child(3)'); await pg.waitForTimeout(300);
check('u příjmu je součet zelený',
  (await pg.evaluate(()=>document.getElementById('rozpad-soucet').style.color)).includes('green'),
  await pg.evaluate(()=>document.getElementById('rozpad-soucet').style.color));
await klik('.rozpad-hlava .edit-btn'); await pg.waitForTimeout(250);
check('křížek rozpad zavře',!(await pg.isVisible('#rozpad')));

console.log('\n== 24. stránkování: víc záznamů než strop PostgRESTu ==');
// Po importu historie má tabulka 22 tisíc řádků. Jeden GET by vrátil jen
// prvních MAX_ROWS a appka by tiše počítala s osekanými daty, takže tohle
// hlídá, že se dotahují všechny stránky.
const POCET=2500;
const puvodni=DB.zaznamy;
DB.zaznamy=Array.from({length:POCET},(_,i)=>({
  id:10000+i,datum:d((i%28)+1),castka:'1.00',typ:'vydaj',typ_polozky:'skutecnost',
  kategorie_id:9,kde:'Řádek '+i,poznamka:null,penezenka_id:1}));
calls.length=0;
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(1200);
const nacteno=await pg.evaluate(()=>zaznamy.length);
check(`načteno všech ${POCET} záznamů, ne jen ${MAX_ROWS}`,nacteno===POCET,'načteno '+nacteno);
const zaznamyGET=calls.filter(c=>c.method==='GET'&&c.url.includes('/rest/v1/zaznamy'));
const pocetniDotaz=zaznamyGET.filter(c=>(c.prefer||'').includes('count=exact'));
const strankyZaznamu=zaznamyGET.filter(c=>c.url.includes('offset='));
check('nejdřív se zjistí počet řádků',pocetniDotaz.length===1,
  JSON.stringify(zaznamyGET.map(c=>c.prefer)));
check('dotahovalo se po stránkách',strankyZaznamu.length===Math.ceil(POCET/MAX_ROWS),
  strankyZaznamu.length+' stránek');
check('každá stránka má limit i offset',
  strankyZaznamu.every(c=>c.url.includes('limit=')&&c.url.includes('offset=')),
  strankyZaznamu.map(c=>c.url).join(' | '));
check('řazení je deterministické (rozstřel podle id)',
  strankyZaznamu.every(c=>/order=datum\.desc,id\.desc/.test(decodeURIComponent(c.url))),
  strankyZaznamu.map(c=>c.url).join(' | '));
// Souběžnost se musí měřit ve stránce, ne v mocku: Playwright obsluhuje
// route jednu po druhé, takže odpovědi chodí sériově, ať appka dělá cokoli.
// Co nás zajímá, je jestli appka pošle další dotaz, než jí dorazí předchozí
// odpověď — a to je vidět na překryvu intervalů jejích vlastních fetchů.
await pg.addInitScript(()=>{
  window.__fetchLog=[];
  const orig=window.fetch;
  window.fetch=async(...a)=>{
    const i=window.__fetchLog.push({url:String(a[0]),od:performance.now(),do:null})-1;
    try{return await orig(...a);}finally{window.__fetchLog[i].do=performance.now();}
  };
});
zpomal=true;
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(2000);
zpomal=false;
const log=(await pg.evaluate(()=>window.__fetchLog))
  .filter(f=>f.url.includes('/rest/v1/zaznamy')&&f.url.includes('offset=')&&f.do!==null);
const soubezne=Math.max(...log.map(f=>log.filter(g=>g.od<=f.od&&f.od<g.do).length),0);
check('stránky se stahují souběžně, ne jedna po druhé',soubezne>=2,
  `stránek ${log.length}, nejvíc souběžně ${soubezne}`);
check('načteno i při souběžném stahování všech '+POCET,
  (await pg.evaluate(()=>zaznamy.length))===POCET);

// Záložní cesta. Content-Range není mezi bezpečnými CORS hlavičkami, takže ji
// stačí neexponovat a appka počet nedostane. Nesmí z toho vypadnout míň dat —
// jen se to stáhne postaru, jedna stránka po druhé.
skryjPocet=true; calls.length=0;
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(1500);
skryjPocet=false;
check('bez hlavičky s počtem se stáhne všechno stejně',
  (await pg.evaluate(()=>zaznamy.length))===POCET);
const zaloha=(await pg.evaluate(()=>window.__fetchLog))
  .filter(f=>f.url.includes('/rest/v1/zaznamy')&&f.url.includes('offset=')&&f.do!==null);
check('záložní cesta jede sériově',
  Math.max(...zaloha.map(f=>zaloha.filter(g=>g.od<=f.od&&f.od<g.do).length),0)===1,
  JSON.stringify(zaloha.map(f=>[Math.round(f.od),Math.round(f.do)])));
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(1200);

// 2500 výdajů po 1 Kč z počátečního zůstatku 10 000
check('zůstatek počítá se všemi záznamy (7 500)',
  txt(await pg.textContent('#sum-zustatek')).includes('7 500'),
  await pg.textContent('#sum-zustatek'));
DB.zaznamy=puvodni;

console.log('\n== 25. zadávací dialogy ==');
// Formuláře už nestojí vedle obsahu, otevírá je tlačítko. Tady se testuje
// samotná mechanika — jinde si ji obálky v testu otevírají zkratkou.
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(800);
await pg.click('.tab:text-is("Záznamy")'); await pg.waitForTimeout(300);
check('formulář není vidět, dokud ho nikdo nevyvolá',
  !(await pg.isVisible('#dlg-zaznam')));
check('v hlavičce je tlačítko',await pg.isVisible('#view-zaznamy .list-head .btn'));
await pg.click('#view-zaznamy .list-head .btn'); await pg.waitForTimeout(300);
check('tlačítko dialog otevře',await pg.isVisible('#dlg-zaznam'));
check('kurzor skočí do částky',
  (await pg.evaluate(()=>document.activeElement&&document.activeElement.id))==='z-castka');
check('pozadí se pod dialogem nescrolluje',
  (await pg.evaluate(()=>document.body.style.overflow))==='hidden');
// Tabulka pod dialogem je nedosažitelná — proto si testy dialog zavírají.
check('dialog zakrývá obsah pod sebou',
  (await pg.evaluate(()=>{
    const d=document.querySelector('#dlg-zaznam');
    const r=d.getBoundingClientRect();
    return document.elementFromPoint(r.width/2,8)===d
        || d.contains(document.elementFromPoint(r.width/2,8));
  })));
await pg.keyboard.press('Escape'); await pg.waitForTimeout(250);
check('Escape dialog zavře',!(await pg.isVisible('#dlg-zaznam')));
check('scroll pozadí se vrátí',(await pg.evaluate(()=>document.body.style.overflow))==='');

await pg.click('#view-zaznamy .list-head .btn'); await pg.waitForTimeout(250);
await pg.click('#dlg-zaznam .dlg-x'); await pg.waitForTimeout(250);
check('✕ dialog zavře',!(await pg.isVisible('#dlg-zaznam')));
await pg.click('#view-zaznamy .list-head .btn'); await pg.waitForTimeout(250);
await pg.click('#dlg-zaznam',{position:{x:5,y:5}}); await pg.waitForTimeout(250);
check('klik mimo okno dialog zavře',!(await pg.isVisible('#dlg-zaznam')));

// Editace musí dialog otevřít sama — jinak by se předvyplnil formulář,
// který není vidět, a vypadalo by to, že ✎ nic neudělalo.
await pg.click('#zaznamy-table .edit-btn'); await pg.waitForTimeout(400);
check('✎ dialog otevře',await pg.isVisible('#dlg-zaznam'));
check('nadpis je v hlavě dialogu',
  (await pg.textContent('#dlg-zaznam .dlg-hlava .form-title')).includes('Upravit'));
check('je nabídnuté i zrušení',await pg.isVisible('#btn-cancel-zaznam'));
// A zavření rozkoukané editace ji musí zrušit. Kdyby editingZaznamId zůstalo
// nastavené, příští „Přidat" by přepsalo upravovaný řádek.
await pg.keyboard.press('Escape'); await pg.waitForTimeout(250);
await pg.click('#view-zaznamy .list-head .btn'); await pg.waitForTimeout(250);
check('zavření Escapem zruší editaci, dialog je zpátky v režimu zápisu',
  (await pg.textContent('#dlg-zaznam .dlg-hlava .form-title')).includes('Přidat')
  &&!(await pg.isVisible('#btn-cancel-zaznam')));
calls.length=0;
await pg.fill('#z-castka','4321'); await pg.fill('#z-datum',d(15));
await pg.click('#btn-zaznam'); await pg.waitForTimeout(600);
const postD=calls.find(c=>c.method==='POST'&&c.url.includes('zaznamy'));
check('po zrušené editaci vzniká nový záznam, ne PATCH',
  !!postD&&!calls.some(c=>c.method==='PATCH'),
  calls.map(c=>c.method+' '+c.url).join(' | '));
// Přidávání nechá dialog otevřený (zadává se po sobě víc řádků), uložená
// editace ho zavře.
check('po přidání zůstává dialog otevřený',await pg.isVisible('#dlg-zaznam'));
check('pole se vyprázdní pro další zápis',(await pg.inputValue('#z-castka'))==='');
await pg.keyboard.press('Escape'); await pg.waitForTimeout(200);
calls.length=0;
await pg.click('#zaznamy-table .edit-btn'); await pg.waitForTimeout(400);
await pg.fill('#z-castka','999');
await pg.click('#btn-zaznam'); await pg.waitForTimeout(600);
check('uložená editace dialog zavře',!(await pg.isVisible('#dlg-zaznam')),
  calls.map(c=>c.method+' '+c.url).join(' | '));

// Všechny zadávací formuláře jsou v dialogu a každý má své tlačítko.
const dlgy=await pg.evaluate(()=>[...document.querySelectorAll('.dlg-pozadi')].map(d=>({
  id:d.id,
  nadpis:!!d.querySelector('.dlg-hlava .form-title'),
  krizek:!!d.querySelector('.dlg-x'),
  otevreny:d.classList.contains('open')})));
// Osmý je plán na rok po položkách, devátý správa fondů, pak účtenka a zboží.
check('v appce je jedenáct dialogů',dlgy.length===11,JSON.stringify(dlgy.map(x=>x.id)));
check('každý má nadpis i křížek',dlgy.every(x=>x.nadpis&&x.krizek),JSON.stringify(dlgy));
check('žádný nezůstal otevřený',dlgy.every(x=>!x.otevreny),JSON.stringify(dlgy));
const sirotci=await pg.evaluate(()=>
  [...document.querySelectorAll('.form-title')].filter(t=>!t.closest('.dlg-hlava')).length);
check('žádný formulář nezůstal mimo dialog',sirotci===0,String(sirotci));
for(const [zal,tl] of [['Energie',2],['Peněženky',2],['Osnova',1],['Záznamy',1],['Spoření',3]]){
  await pg.click(`.tab:text-is("${zal}")`); await pg.waitForTimeout(250);
  const n=await pg.evaluate(z=>document.querySelectorAll(
    '#view-'+z+' .list-head .btn').length,
    {'Energie':'energie','Peněženky':'penezenky','Osnova':'osnova','Záznamy':'zaznamy',
     'Spoření':'sporeni'}[zal]);
  check(`záložka ${zal} má ${tl} tlačítko/a pro zápis`,n===tl,String(n));
}
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(800);

console.log('\n== 26. filtr na peněženku v Záznamech ==');
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(800);
await klik('.tab:text-is("Záznamy")'); await pg.waitForTimeout(400);

const volbyPen=async()=>pg.evaluate(()=>[...document.querySelectorAll('#z-filtr-penezenka option')]
  .map(o=>({v:o.value,t:o.textContent.trim()})));
const radkyPen=async()=>pg.evaluate(()=>[...document.querySelectorAll('#zaznamy-table tr')]
  .map(tr=>tr.children[3].textContent.trim()));

check('filtr na peněženku je vedle filtru typu',
  await pg.isVisible('#z-filtr-penezenka'));
let vol=await volbyPen();
check('první volba je Všechny peněženky',vol[0].v==='vse'&&vol[0].t==='Všechny peněženky',
  JSON.stringify(vol));
check('nabízí viditelné peněženky',
  vol.some(o=>o.t.startsWith('Ucet'))&&vol.some(o=>o.t==='Kreditka'),JSON.stringify(vol));
// Stravenka je skrytá a v tomhle měsíci nemá záznam — nemá co nabízet.
check('skrytá peněženka bez záznamů se nenabízí',
  !vol.some(o=>o.t==='Stravenka'),JSON.stringify(vol));
check('bez záznamů bez peněženky se ta volba nenabízí',
  !vol.some(o=>o.v==='zadna'),JSON.stringify(vol));

// Součet po peněženkách musí dát totéž co „Všechny" — nic se nesmí ztratit
// ani zdvojit. Počty se berou ze stránky, ať test nezkřehne na fixture.
const celkem=(await radkyPen()).length;
let soucetPen=0;
for(const o of vol.filter(x=>x.v!=='vse')){
  await vyber('#z-filtr-penezenka',o.v); await pg.waitForTimeout(250);
  const r=await radkyPen();
  soucetPen+=r.length;
  check(`filtr „${o.t}" ukáže jen jeho řádky (${r.length})`,
    r.length>0&&r.every(x=>x===o.t),JSON.stringify(r));
}
check('součet po peněženkách sedí na „Všechny"',soucetPen===celkem,soucetPen+' vs '+celkem);
await vyber('#z-filtr-penezenka','vse'); await pg.waitForTimeout(250);
check('zpět na Všechny ukáže všechno',(await radkyPen()).length===celkem);

// Oba filtry musí platit zároveň, ne se přebíjet.
const ucet=vol.find(o=>o.t.startsWith('Ucet')).v;
await vyber('#z-filtr-penezenka',ucet); await vyber('#z-filtr','plan');
await pg.waitForTimeout(300);
const planUctu=await pg.evaluate(()=>[...document.querySelectorAll('#zaznamy-table tr')]
  .map(tr=>({pen:tr.children[3].textContent.trim(),plan:!!tr.querySelector('.badge-plan')})));
check('filtry se kombinují, ne přebíjejí',
  planUctu.length>0&&planUctu.every(r=>r.plan&&r.pen.startsWith('Ucet')),
  JSON.stringify(planUctu));
await vyber('#z-filtr','vse'); await pg.waitForTimeout(250);
check('volba peněženky přežije překreslení',
  (await pg.evaluate(()=>document.getElementById('z-filtr-penezenka').value))===ucet);

// Záznam bez peněženky má v tabulce jen pomlčku — bez vlastní volby by se
// k němu nedalo profiltrovat.
await vyber('#z-filtr-penezenka','vse'); await pg.waitForTimeout(200);
await klik('#view-zaznamy .list-head .btn'); await pg.waitForTimeout(250);
await fill('#z-castka','777'); await fill('#z-datum',d(11));
await fill('#z-kde','Bez penezenky');
await vyber('#z-penezenka','');
await klik('#btn-zaznam'); await pg.waitForTimeout(600);
await pg.evaluate(()=>zavriDlg());
await pg.waitForTimeout(250);
vol=await volbyPen();
check('po záznamu bez peněženky se volba objeví',
  vol.some(o=>o.v==='zadna'&&o.t==='Bez peněženky'),JSON.stringify(vol));
await vyber('#z-filtr-penezenka','zadna'); await pg.waitForTimeout(250);
const bezPen=await radkyPen();
check('filtr Bez peněženky ukáže jen je',
  bezPen.length>0&&bezPen.every(x=>x==='—'),JSON.stringify(bezPen));

// Po přepnutí měsíce nemusí zvolená peněženka v nabídce zůstat.
await klik('header .month-nav button:first-child'); await pg.waitForTimeout(500);
check('nabídka se přepočítá podle měsíce',
  (await pg.evaluate(()=>document.getElementById('z-filtr-penezenka').value))==='vse'
  ||(await volbyPen()).some(o=>o.v==='zadna'));
await klik('header .month-nav button:last-child'); await pg.waitForTimeout(500);
await vyber('#z-filtr-penezenka','vse'); await pg.waitForTimeout(200);

console.log('\n== 26b. rozpad půjček ==');
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(800);
await klik('.tab:text-is("Spoření")'); await pg.waitForTimeout(300);
const pujKlik=await pg.evaluate(()=>{
  const o={};
  for(const tr of document.querySelectorAll('#sporeni-table tbody tr')){
    const td=[...tr.querySelectorAll('td')];
    o[td[0].textContent.trim().slice(0,10)]=
      {klik:td[5].classList.contains('klik'),hodnota:td[5].textContent.trim()};
  }
  return o;
});
check('snímek s rozepsanými půjčkami je klikací',pujKlik['2021-04-01'].klik,
  JSON.stringify(pujKlik));
// 2021-01 má jen součet −100 000, rozpad k němu není.
check('snímek bez rozpadu klikací není',!pujKlik['2021-01-01'].klik,JSON.stringify(pujKlik));
await klik('#sporeni-table tbody tr:nth-child(2) td:nth-child(6)');
await pg.waitForTimeout(250);
const rozP=await pg.evaluate(()=>({
  titulek:document.getElementById('rozpad-titulek').textContent,
  podtitulek:document.getElementById('rozpad-podtitulek').textContent,
  soucet:document.getElementById('rozpad-soucet').textContent,
  radky:[...document.querySelectorAll('#rozpad-telo .rozpad-radek')]
    .map(r=>r.textContent.replace(/\s+/g,' ').trim())}));
check('rozpad půjček se otevřel za správný snímek',
  rozP.titulek==='Půjčky'&&rozP.podtitulek.includes('2021-04-01'),JSON.stringify(rozP));
// Dluh je v datech záporný, v rozpadu se čte kladně — nadpis už říká, že
// jde o dluh, a mínus u každé řádky by bylo navíc. 60 000 + 30 000.
check('součet rozpadu sedí na sloupec Půjčky (90 000)',
  txt(rozP.soucet)==='90 000 Kč',JSON.stringify(rozP));
check('u půjčky je i věřitel',/Auto \(UniCredit\)/.test(rozP.radky[0]),JSON.stringify(rozP));
check('rozpad je od největší půjčky',/Auto/.test(rozP.radky[0]),JSON.stringify(rozP));
// 2021-03 ve snímcích chybí, takže pohyb je proti 2021-02 (65 000 → 60 000).
// Dluh je vypsaný kladně, takže splátka ho snižuje — a protože je to zlepšení,
// musí být zelená. Opačně než u fondu, kde zelený je růst.
check('splátka snižuje vypsaný dluh',
  txt(rozP.radky[0]).includes('−5 000 Kč za 2 měsíce'),JSON.stringify(rozP));
const barvy=await pg.evaluate(()=>[...document.querySelectorAll('#rozpad-telo .rozpad-meta')]
  .map(m=>m.style.color));
check('splátka je zelená, ne červená',/green/.test(barvy[0]),JSON.stringify(barvy));
// „+0 Kč" vypadá jako pohyb, který se nekonal.
check('nulový pohyb se řekne slovy',
  /beze změny/.test(rozP.radky[1])&&!/0 Kč za/.test(rozP.radky[1]),JSON.stringify(rozP));
// Než vzniklo auto (3/2025), byla v rozpadu jen konsolidace. Jedna položka
// musí projít stejně jako dvě, a skloňování se nesmí utrhnout na „1 půjčky".
const jedna=await pg.evaluate(()=>{
  const puv=JSON.parse(JSON.stringify(zavazkyStavy));
  zavazkyStavy=zavazkyStavy.filter(s=>!(s.datum==='2021-04-01'&&s.zavazek_id===2));
  pujckyRozpad('2021-04-01');
  const o={podtitulek:document.getElementById('rozpad-podtitulek').textContent,
    soucet:document.getElementById('rozpad-soucet').textContent,
    radku:document.querySelectorAll('#rozpad-telo .rozpad-radek').length};
  zavazkyStavy=puv;
  return o;
});
check('jediná půjčka se vypíše sama',jedna.radku===1&&txt(jedna.soucet)==='60 000 Kč',
  JSON.stringify(jedna));
check('skloňování sedí i na jednu půjčku',/· 1 půjčka$/.test(jedna.podtitulek),
  JSON.stringify(jedna));
await pg.evaluate(()=>zavriRozpad());
await pg.waitForTimeout(150);

console.log('\n== 27. zápis měsíčního snímku ==');
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(800);
await klik('.tab:text-is("Spoření")'); await pg.waitForTimeout(300);
calls.length=0;
await klik('#view-sporeni .list-head .btn:has-text("Zapsat snímek")'); await pg.waitForTimeout(250);
check('tlačítko dialog snímku otevře',await pg.isVisible('#dlg-sporeni'));
// Poslední skutečný snímek je 2021-04 (2021-05 je projekce), takže na řadě je
// 2021-05. Nabídnout dnešek by u rozepsané historie udělalo díru.
check('nabídne se měsíc po posledním skutečném snímku',
  (await hodnota('#sn-mesic'))==='2021-05',await hodnota('#sn-mesic'));
const polFond=await pg.evaluate(()=>[...document.querySelectorAll('#sn-fondy input')]
  .map(i=>({id:i.id,ph:i.placeholder,v:i.value})));
// „Stary fond" skončil v 2021-02 a v 2021-05 stav nemá — ve formuláři nemá co
// dělat. „Fond bez stavu" je naopak aktivní a nabídnout se musí, jinak by do
// nově založeného fondu nešlo zapsat první hodnotu.
check('skončený fond se nenabízí, nový ano',
  polFond.length===4&&!polFond.some(f=>f.id==='sn-f-2')
  &&polFond.some(f=>f.id==='sn-f-5'),JSON.stringify(polFond));
// Opsaná hodnota z minula vypadá jako skutečnost; patří do nápovědy, ne do pole.
check('minulý stav je jen nápověda, ne předvyplněná hodnota',
  polFond.every(f=>f.v===''),JSON.stringify(polFond));
check('nápověda ukazuje stav z předchozího měsíce',
  txt(polFond.find(f=>f.id==='sn-f-1').ph)==='minule 310 000',JSON.stringify(polFond));

check('bez fondů se investice zadávají ručně',
  !(await pg.evaluate(()=>document.getElementById('sn-investice').readOnly)));
await fill('#sn-f-1','320000');
await fill('#sn-f-3','150000');
await pg.waitForTimeout(150);
const inv=await pg.evaluate(()=>({v:document.getElementById('sn-investice').value,
  ro:document.getElementById('sn-investice').readOnly,
  pozn:document.getElementById('sn-investice-pozn').textContent}));
// Dvakrát totéž číslo se nepíše — jinak by rozpad přestal sedět na sloupec.
check('investice se sečtou z fondů (470 000)',inv.v==='470000',JSON.stringify(inv));
check('sečtené investice nejdou přepsat ručně',inv.ro,JSON.stringify(inv));
check('je vidět, z kolika fondů se součet skládá',
  /2 z 4 fond/.test(inv.pozn),JSON.stringify(inv));

await fill('#sn-penzijko','140000');
await fill('#sn-hypoteka','1960000');
// Půjčky se zadávají po jednotlivých dluzích, kladně; součet si appka sečte.
const polPuj=await pg.evaluate(()=>[...document.querySelectorAll('#sn-zavazky input')]
  .map(i=>({id:i.id,ph:i.placeholder})));
check('nabídnou se obě půjčky',polPuj.length===2,JSON.stringify(polPuj));
check('nápověda u půjčky je kladná',
  txt(polPuj[0].ph)==='minule 60 000',JSON.stringify(polPuj));
await fill('#sn-z-1','55000');
await fill('#sn-z-2','25000');
await pg.waitForTimeout(150);
const sPuj=await pg.evaluate(()=>({v:document.getElementById('sn-pujcky').value,
  ro:document.getElementById('sn-pujcky').readOnly}));
check('půjčky se sečtou (80 000) a nejdou přepsat',
  sPuj.v==='80000'&&sPuj.ro,JSON.stringify(sPuj));
await fill('#sn-akarta','2000');
await fill('#sn-ucet','38000');
await fill('#sn-rezerva','20000');
await klik('#btn-sporeni'); await pg.waitForTimeout(700);

// Na 2021-05 je v datech projekce. Skutečný snímek ji nahradí (PATCH), ne
// přidá vedle — jinak by měsíc měl dva řádky a změna by vyšla nula. Odmítnout
// zápis taky nejde: dopředu je rozepsaných odhadů víc a na řadě je vždycky
// měsíc, pro který odhad existuje.
const postSn=calls.filter(c=>/sporeni/.test(c.url)&&(c.method==='POST'||c.method==='PATCH')).pop();
check('skutečný snímek nahradí odhad za ten měsíc',
  postSn&&postSn.method==='PATCH',calls.map(c=>c.method+' '+c.url).join(' | '));
const snTelo=JSON.parse(postSn.body);
check('snímek se zapíše k prvnímu dni měsíce',snTelo.datum==='2021-05-01',postSn.body);
check('nahrazený odhad přestane být odhadem',snTelo.projekce===false,postSn.body);
// Dluh nikdo nepíše s mínusem, ale čisté jmění = aktiva + závazky, takže
// v datech musí být záporný. Kdyby se uložil kladně, jmění by vyskočilo.
check('závazky se ukládají záporně',
  snTelo.hypoteka===-1960000&&snTelo.pujcky===-80000,postSn.body);
check('garant se už neposílá',!('garant' in snTelo),postSn.body);
check('investice jdou do sloupce uniqua, amundi zůstává nula',
  snTelo.uniqua===470000&&snTelo.amundi===0,postSn.body);

const postFo=calls.filter(c=>c.method==='POST'&&c.url.includes('fondy_stavy')).pop();
check('stavy fondů se zapíšou jedním dotazem',!!postFo,
  calls.map(c=>c.method+' '+c.url).join(' | '));
// Bez merge-duplicates by druhý zápis téhož měsíce spadl na unikátu.
check('stavy fondů jdou upsertem',
  (postFo.prefer||'').includes('resolution=merge-duplicates'),String(postFo.prefer));
// A upsert musí jmenovat klíč (fond, datum) — jinak PostgREST porovnává podle
// id a existující stav měsíce skončí chybou „duplicate key … _datum_key".
check('upsert fondů jmenuje klíč fond_id,datum',postFo.url.includes('on_conflict=fond_id,datum'),postFo.url);
const telaFo=JSON.parse(postFo.body);
check('zapíšou se jen vyplněné fondy',telaFo.length===2,postFo.body);
check('prázdný fond se nezapíše jako nula',
  !telaFo.some(x=>x.fond_id===4),postFo.body);
check('stav fondu nese měsíc snímku',
  telaFo.every(x=>x.datum==='2021-05-01'),postFo.body);

const postZa=calls.filter(c=>c.method==='POST'&&c.url.includes('zavazky_stavy')).pop();
check('upsert půjček jmenuje klíč zavazek_id,datum',!!postZa&&postZa.url.includes('on_conflict=zavazek_id,datum'),postZa&&postZa.url);
check('stavy půjček se zapíšou taky',!!postZa,
  calls.map(c=>c.method+' '+c.url).join(' | '));
const telaZa=JSON.parse(postZa.body);
// Dluh se zadává kladně, ale v datech musí být záporný — stejně jako součet.
check('půjčky se ukládají záporně',
  telaZa.length===2&&telaZa.every(x=>x.hodnota<0),postZa.body);
check('součet uložených půjček sedí na snímek',
  telaZa.reduce((a,x)=>a+x.hodnota,0)===snTelo.pujcky,postZa.body+' | '+snTelo.pujcky);

check('po zápisu zůstává dialog otevřený',await pg.isVisible('#dlg-sporeni'));
check('pole se vyprázdní pro další měsíc',(await hodnota('#sn-penzijko'))==='');
check('nabídne se další měsíc',(await hodnota('#sn-mesic'))==='2021-06',
  await hodnota('#sn-mesic'));
await pg.evaluate(()=>zavriDlg('dlg-sporeni'));
await pg.waitForTimeout(200);

// Snímek za tentýž měsíc podruhé by vyrobil dva řádky a změna by vyšla nula.
await klik('#view-sporeni .list-head .btn:has-text("Zapsat snímek")'); await pg.waitForTimeout(250);
await pg.fill('#sn-mesic','2021-04');
await pg.waitForTimeout(150);
calls.length=0;
await klik('#btn-sporeni'); await pg.waitForTimeout(400);
check('duplicitní měsíc se odmítne',
  !calls.some(c=>c.method==='POST'&&c.url.includes('sporeni')),
  calls.map(c=>c.method+' '+c.url).join(' | '));
await pg.evaluate(()=>zavriDlg('dlg-sporeni'));
await pg.waitForTimeout(200);

// Úprava existujícího snímku: dluhy se musí nabídnout kladně, jinak by se
// každým uložením otočilo znaménko a jmění by skákalo.
await klik('#sporeni-table tbody tr:nth-child(2) .edit-btn'); await pg.waitForTimeout(300);
const ed=await pg.evaluate(()=>({mesic:document.getElementById('sn-mesic').value,
  hyp:document.getElementById('sn-hypoteka').value,
  inv:document.getElementById('sn-investice').value,
  f1:(document.getElementById('sn-f-1')||{}).value,
  z1:(document.getElementById('sn-z-1')||{}).value,
  nadpis:document.getElementById('form-sporeni-title').textContent}));
check('✎ otevře snímek k úpravě',ed.nadpis==='Upravit snímek'&&ed.mesic==='2021-04',
  JSON.stringify(ed));
check('dluh se nabídne kladně',ed.hyp==='1980000',JSON.stringify(ed));
check('rozepsaná půjčka se nabídne kladně',Number(ed.z1)===60000,JSON.stringify(ed));
check('stavy fondů se do formuláře načtou',Number(ed.f1)===310000,JSON.stringify(ed));
check('investice odpovídají součtu fondů',ed.inv==='540000',JSON.stringify(ed));
calls.length=0;
await fill('#sn-hypoteka','1975000');
await klik('#btn-sporeni'); await pg.waitForTimeout(700);
const patchSn=calls.filter(c=>c.method==='PATCH'&&c.url.includes('sporeni')).pop();
check('úprava jde PATCHem, ne novým řádkem',!!patchSn,
  calls.map(c=>c.method+' '+c.url).join(' | '));
check('upravený dluh se zase uloží záporně',
  JSON.parse(patchSn.body).hypoteka===-1975000,patchSn.body);
check('uložená úprava dialog zavře',!(await pg.isVisible('#dlg-sporeni')));

console.log('\n== 28. stránkování dlouhých tabulek ==');
await pg.reload(); await pg.waitForSelector('main',{state:'visible'}); await pg.waitForTimeout(800);
await klik('.tab:text-is("Spoření")'); await pg.waitForTimeout(300);
// Mock má čtyři snímky, takže ovládání nemá co nabídnout — a nesmí se ukázat.
check('pod krátkou tabulkou se ovládání neukáže',
  (await pg.textContent('#sporeni-table-strany')).trim()==='',
  await pg.textContent('#sporeni-table-strany'));

// Reálně je snímků přes sedmdesát. Doplním je jen pro tuhle sekci a pak vrátím.
const strankyStav=async()=>pg.evaluate(()=>({
  radku:document.querySelectorAll('#sporeni-table tbody tr').length,
  prvni:(document.querySelector('#sporeni-table tbody tr td.kat')||{}).textContent.slice(0,10),
  posledni:[...document.querySelectorAll('#sporeni-table tbody tr td.kat')].pop().textContent.slice(0,10),
  ovladani:document.getElementById('sporeni-table-strany').textContent.replace(/\s+/g,' ').trim(),
  tlacitka:[...document.querySelectorAll('#sporeni-table-strany .btn')].map(b=>b.disabled)}));
await pg.evaluate(()=>{
  window.__puvSporeni=sporeni.slice();
  const r=[];
  // 30 měsíců od 2024-01 do 2026-06, od nejstaršího
  for(let i=0;i<30;i++){
    const m=1+i, rok=2024+Math.floor((m-1)/12), mes=((m-1)%12)+1;
    r.push({id:5000+i,datum:`${rok}-${String(mes).padStart(2,'0')}-01`,
      penzijko:'100000',uniqua:'200000',amundi:'0',hypoteka:'-1000000',pujcky:'-50000',
      akarta:null,ucet:null,rezerva:null,projekce:false,poznamka:null});
  }
  sporeni=r; renderSporeni();
});
await pg.waitForTimeout(250);
const s1=await strankyStav();
// Řádky jdou od nejnovějšího, takže první stránka je posledních 12 měsíců.
check('první stránka má 12 řádků',s1.radku===12,JSON.stringify(s1));
check('první stránka začíná nejnovějším snímkem',s1.prvni==='2026-06-01',JSON.stringify(s1));
check('a končí o dvanáct měsíců zpět',s1.posledni==='2025-07-01',JSON.stringify(s1));
check('ovládání hlásí rozsah i počet',/1–12 z 30/.test(s1.ovladani),s1.ovladani);
check('na první stránce nejde zpátky',s1.tlacitka[0]===true&&s1.tlacitka[1]===false,
  JSON.stringify(s1.tlacitka));

await pg.click('#sporeni-table-strany .btn:last-child'); await pg.waitForTimeout(250);
const s2=await strankyStav();
check('druhá stránka navazuje',s2.prvni==='2025-06-01'&&s2.radku===12,JSON.stringify(s2));
check('ovládání ukazuje druhou stránku',/13–24 z 30 · strana 2\/3/.test(s2.ovladani),s2.ovladani);
check('teď jde i zpátky',s2.tlacitka[0]===false,JSON.stringify(s2.tlacitka));

await pg.click('#sporeni-table-strany .btn:last-child'); await pg.waitForTimeout(250);
const s3=await strankyStav();
// 30 řádků na stránky po 12 → poslední stránka má jen 6.
check('poslední stránka má zbytek',s3.radku===6&&s3.prvni==='2024-06-01',JSON.stringify(s3));
check('na poslední stránce nejde dál',s3.tlacitka[1]===true,JSON.stringify(s3.tlacitka));

await pg.click('#sporeni-table-strany .btn:first-child'); await pg.waitForTimeout(250);
check('tlačítko novější se vrací',(await strankyStav()).prvni==='2025-06-01');

// Když řádků ubude, uložená stránka může být za koncem — nesmí zůstat prázdno.
await pg.evaluate(()=>{sporeni=sporeni.slice(-5);renderSporeni();});
await pg.waitForTimeout(250);
const s4=await strankyStav();
check('po úbytku řádků se stránka srovná',s4.radku===5,JSON.stringify(s4));
await pg.evaluate(()=>{sporeni=window.__puvSporeni;renderSporeni();});
await pg.waitForTimeout(200);

console.log('\n== 29. graf vývoje v rozpadu fondu ==');
await pg.evaluate(()=>fondRozpad(1));
await pg.waitForTimeout(250);
const gf=await pg.evaluate(()=>{
  const sv=document.querySelector('#rozpad-telo .rozpad-graf svg');
  return sv?{cary:sv.querySelectorAll('polyline').length,
             tecky:sv.querySelectorAll('circle').length,
             predely:sv.querySelectorAll('line[stroke-dasharray]').length,
             popisky:[...sv.querySelectorAll('text')].map(t=>t.textContent),
             pozn:(document.querySelector('.rozpad-graf-pozn')||{}).textContent||''}:null;
});
check('v rozpadu fondu je graf',!!gf,'žádné svg');
// Fond má tři snímky a 2021-04 je přesunový, takže se čára přeruší:
// úsek 2021-01→02 jako čára a osamocený bod 2021-04 jako tečka.
check('čára se v přesunovém měsíci přeruší',gf&&gf.cary===1&&gf.tecky===1,JSON.stringify(gf));
check('předěl je vyznačený čárkovaně',gf&&gf.predely===1,JSON.stringify(gf));
check('graf má popisky krajních hodnot i měsíců',
  gf&&gf.popisky.length===4&&gf.popisky.some(t=>/2021-01/.test(t))
  &&gf.popisky.some(t=>/2021-04/.test(t)),JSON.stringify(gf&&gf.popisky));
check('u přerušené čáry je vysvětlení',/přeskládání portfolia/.test(gf&&gf.pozn),gf&&gf.pozn);
check('pod grafem zůstává seznam měsíců',
  (await pg.locator('#rozpad-telo .rozpad-radek').count())===3);

// Fond s jediným snímkem nemá co kreslit.
await pg.evaluate(()=>{zavriRozpad();fondRozpad(3);});
await pg.waitForTimeout(250);
check('jediný snímek graf nekreslí',
  (await pg.locator('#rozpad-telo .rozpad-graf').count())===0);
check('ale rozpad se otevře',await pg.isVisible('#rozpad'));
await pg.evaluate(()=>zavriRozpad());
await pg.waitForTimeout(150);

console.log('\n== plán na rok po položkách ==');
// Vlastní data, ať výsledek nezávisí na dnešním datu ani na zbytku sady:
// návrh z historie bere „posledních 12 uzavřených měsíců" od skutečného dneška.
const ppPuvodni=await pg.evaluate(()=>JSON.stringify(zaznamy));
const ppCil=new Date().getFullYear()+1;
await pg.evaluate(cil=>{
  const ob=ppObdobi();
  const mes=[];let y=+ob.od.slice(0,4),m=+ob.od.slice(5,7);
  for(let i=0;i<12;i++){mes.push(`${y}-${String(m).padStart(2,'0')}`);if(++m>12){m=1;y++;}}
  const z=[];let id=7000;
  const p=o=>z.push({id:id++,typ_polozky:'skutecnost',kde:null,poznamka:null,penezenka_id:1,prevod_skupina:null,...o});
  mes.forEach(k=>p({datum:k+'-10',castka:'30000',typ:'prijem',kategorie_id:11}));       // mzda měsíčně
  mes.forEach(k=>p({datum:k+'-05',castka:'1000',typ:'vydaj',kategorie_id:91}));         // nákupy měsíčně
  [0,3,6,9].forEach(i=>p({datum:mes[i]+'-20',castka:'900',typ:'vydaj',kategorie_id:22}));// vodné kvartálně
  p({datum:mes[4]+'-20',castka:'5000',typ:'vydaj',kategorie_id:21});                    // elektřina jednou
  p({datum:mes[6]+'-01',castka:'10000',typ:'prijem',kategorie_id:10,poznamka:'prevod z Unicreditu'});
  // starý plán bez položky — appka na něj upozorní
  p({datum:cil+'-03-15',castka:'777',typ:'vydaj',kategorie_id:91,typ_polozky:'plan'});
  zaznamy=z;planPolozky=[];render();showTab('rok');
  window.__ppMes=mes;
},ppCil);
await klik('#btn-plan'); await pg.waitForTimeout(200);
check('plán se otevře',await pg.isVisible('#dlg-plan'));
check('titulek nese příští rok',(await pg.textContent('#pp-titulek')).includes(String(ppCil)));
const ppT1=txt(await pg.textContent('#pp-telo'));
check('prázdný plán nabízí návrh z historie',ppT1.includes('zatím nemá žádné položky'),ppT1);
check('starý plán bez položek je hlášený',ppT1.includes('nevznikly'),ppT1);

// --- návrh z historie ---
await pg.click('#pp-pata button:has-text("Návrh z historie")'); await pg.waitForTimeout(200);
const ppN=await pg.evaluate(()=>pp.navrh.map(x=>({kat:x.p.kategorie_id,typ:x.p.typ,per:x.p.perioda,c:x.p.castka,od:x.p.mesic_od})));
const nk=k=>ppN.find(x=>x.kat===k);
check('pseudo-příjem v návrhu není',!ppN.some(x=>x.kat===10),JSON.stringify(ppN));
check('mzda měsíčně 30 000',nk(11)&&nk(11).per==='mesicne'&&nk(11).c===30000,JSON.stringify(nk(11)));
check('vodné kvartálně 900',nk(22)&&nk(22).per==='kvartalne'&&nk(22).c===900,JSON.stringify(nk(22)));
const ppElMes=await pg.evaluate(()=>+__ppMes[4].slice(5,7));
check('elektřina jednou ve stejném měsíci',nk(21)&&nk(21).per==='jednou'&&nk(21).od===ppElMes,JSON.stringify(nk(21)));
// Nákupy odškrtnout; mzdu přepnout na kvartálně — roční částka se drží.
await pg.evaluate(()=>{const i=pp.navrh.findIndex(x=>x.p.kategorie_id===91);pp.navrh[i].vybrano=false;
  ppNavrhZmena(pp.navrh.findIndex(x=>x.p.kategorie_id===11),'perioda','kvartalne');});
check('změna periody drží roční částku',await pg.evaluate(()=>pp.navrh.find(x=>x.p.kategorie_id===11).p.castka)===90000);
await pg.evaluate(()=>ppNavrhZmena(pp.navrh.findIndex(x=>x.p.kategorie_id===11),'perioda','mesicne'));
check('tlačítko počítá vybrané',(await pg.textContent('#pp-navrh-ulozit')).includes('(3)'));
let ppPred=calls.length;
await pg.click('#pp-navrh-ulozit'); await pg.waitForTimeout(500);
let ppV=calls.slice(ppPred);
const ppPostPol=ppV.filter(c=>c.method==='POST'&&c.url.includes('/plan_polozky')).flatMap(c=>JSON.parse(c.body));
check('uloží se 3 položky čekající na aktualizaci',ppPostPol.length===3
  &&ppPostPol.every(p=>p.rok===ppCil&&p.ceka===true),JSON.stringify(ppPostPol));
check('plánovač do záznamů sám nic nezapíše',!ppV.some(c=>c.url.includes('/zaznamy')));
check('tlačítko Aktualizovat plán (3)',(await pg.textContent('#pp-aktualizovat')).includes('(3)'));
check('tlačítko v Roku hlásí čekající změny',(await pg.textContent('#btn-plan')).includes('3 změny'));
check('plánovač upozorní, že plán je zatím beze změny',txt(await pg.textContent('#pp-telo')).replace(/\s+/g,' ').includes('čekají na aktualizaci'));

ppPred=calls.length;
await pg.click('#pp-aktualizovat'); await pg.waitForTimeout(500);
ppV=calls.slice(ppPred);
const ppPostZaz=ppV.filter(c=>c.method==='POST'&&c.url.includes('/zaznamy')).flatMap(c=>JSON.parse(c.body));
// mzda 12 + vodné 4 + elektřina 1
check('aktualizace rozepíše 17 plánových záznamů',ppPostZaz.length===17,ppPostZaz.length);
check('záznamy nesou id položky a název',ppPostZaz.every(z=>z.plan_polozka_id&&z.kde&&z.typ_polozky==='plan'
  &&z.datum.startsWith(ppCil+'-')),JSON.stringify(ppPostZaz[0]));
const ppVodOd=ppPostPol.find(p=>p.kategorie_id===22).mesic_od;
check('vodné ve čtyřech měsících po třech',
  JSON.stringify(ppPostZaz.filter(z=>z.kategorie_id===22).map(z=>+z.datum.slice(5,7)))
  ===JSON.stringify([ppVodOd,ppVodOd+3,ppVodOd+6,ppVodOd+9]),
  JSON.stringify(ppPostZaz.filter(z=>z.kategorie_id===22).map(z=>z.datum)));
check('po aktualizaci se příznak shodí',ppV.some(c=>c.method==='PATCH'&&c.url.includes('/plan_polozky?id=in.')
  &&JSON.parse(c.body).ceka===false)&&await pg.evaluate(()=>ppCekajici().length===0));
check('a tlačítko hlásí aktuální plán',(await pg.textContent('#pp-aktualizovat')).includes('aktuální'));
const ppT2=txt(await pg.textContent('#pp-telo'));
// příjmy 360 000, výdaje 3 600 + 5 000
check('seznam: saldo plánu +351 400',ppT2.includes('+351 400'),ppT2);

// --- nová položka s novou podkategorií a neznámým termínem ---
await pg.click('#pp-pata button:has-text("Přidat položku")'); await pg.waitForTimeout(150);
await pg.selectOption('#pp-kat','nova');
await pg.selectOption('#pp-nova-parent','10');
await pg.fill('#pp-nova-nazev','Pergola');
await pg.selectOption('#pp-perioda','neznamy');
await pg.fill('#pp-castka','150 000'); await pg.waitForTimeout(100);
check('náhled u neznámého termínu',txt(await pg.textContent('#pp-nahled')).includes('150 000'));
check('u neznámého termínu se měsíc nevybírá',!(await pg.isVisible('#pp-od')));
ppPred=calls.length;
await pg.click('#pp-ulozit'); await pg.waitForTimeout(500);
ppV=calls.slice(ppPred);
const ppOsn=ppV.find(c=>c.method==='POST'&&c.url.includes('/osnova'));
check('založí se podkategorie pod Ostatní',!!ppOsn&&JSON.parse(ppOsn.body).parent_id===10
  &&JSON.parse(ppOsn.body).nazev==='Pergola',ppOsn&&ppOsn.body);
check('nová podkategorie je hned v Osnově pod Ostatní',await pg.evaluate(()=>{
  const n=osnova.find(o=>o.nazev==='Pergola');
  return !!n&&n.parent_id===10&&document.getElementById('cat-tree').textContent.includes('Pergola')
    &&!!document.querySelector(`#z-kategorie option[value="${n.id}"]`);}));
const ppPerg=ppV.filter(c=>c.method==='POST'&&c.url.includes('/plan_polozky')).flatMap(c=>JSON.parse(c.body))[0];
check('položka nese novou kategorii a název',ppPerg&&ppPerg.nazev==='Pergola'&&ppPerg.perioda==='neznamy'
  &&ppPerg.castka===150000&&ppPerg.kategorie_id>0,JSON.stringify(ppPerg));
const ppT3=txt(await pg.textContent('#pp-telo'));
check('projekt je v seznamu jako nový a bez termínu',ppT3.includes('Pergola')&&ppT3.includes('termín neznámý')
  &&ppT3.includes('nové'),ppT3);
check('souhrn ukáže saldo i s projektem',ppT3.includes('bez termínu −150 000')&&ppT3.includes('+201 400'),ppT3);
ppPred=calls.length;
await pg.click('#pp-aktualizovat'); await pg.waitForTimeout(400);
check('neznámý termín do měsíců nic nezapíše',
  !calls.slice(ppPred).some(c=>c.method==='POST'&&c.url.includes('/zaznamy')));

// --- ruční úprava záznamu přežije, dokud se nezmění jeho položka ---
const ppMzdaId=await pg.evaluate(()=>planPolozky.find(p=>p.kategorie_id===11).id);
const ppRucni=await pg.evaluate(id=>{const z=zaznamy.find(z=>z.plan_polozka_id===id);z.castka='99999';return z.id;},ppMzdaId);
const ppVodId=await pg.evaluate(()=>planPolozky.find(p=>p.kategorie_id===22).id);
await pg.evaluate(id=>ppUprav(id),ppVodId); await pg.waitForTimeout(150);
check('formulář má vybranou kategorii',(await pg.inputValue('#pp-kat'))==='22');
await pg.selectOption('#pp-perioda','mesicne'); await pg.fill('#pp-castka','400');
await pg.selectOption('#pp-od','3'); await pg.selectOption('#pp-do','10'); await pg.waitForTimeout(100);
ppPred=calls.length;
await pg.click('#pp-ulozit'); await pg.waitForTimeout(500);
ppV=calls.slice(ppPred);
check('úprava položky jen PATCH, záznamy beze změny',ppV.some(c=>c.method==='PATCH'&&c.url.includes(`/plan_polozky?id=eq.${ppVodId}`))
  &&!ppV.some(c=>c.url.includes('/zaznamy')));
check('položka je označená jako změněná',txt(await pg.textContent('#pp-telo')).includes('změněno'));
await pg.evaluate(()=>{window.__potvrzeni=[];window.confirm=m=>{__potvrzeni.push(m);return true;};});
ppPred=calls.length;
await pg.click('#pp-aktualizovat'); await pg.waitForTimeout(500);
ppV=calls.slice(ppPred);
check('před přepisem se zeptá',(await pg.evaluate(()=>__potvrzeni.length))===1);
const ppDel=ppV.find(c=>c.method==='DELETE'&&c.url.includes('/zaznamy'));
check('smažou se jen záznamy změněné položky',!!ppDel&&ppDel.url.includes(`plan_polozka_id=in.(${ppVodId})`),ppDel&&ppDel.url);
const ppNoveVod=ppV.filter(c=>c.method==='POST'&&c.url.includes('/zaznamy')).flatMap(c=>JSON.parse(c.body));
check('měsíčně březen–říjen = 8 záznamů po 400',ppNoveVod.length===8&&ppNoveVod.every(z=>z.castka===400)
  &&ppNoveVod[0].datum===`${ppCil}-03-15`,JSON.stringify(ppNoveVod.map(z=>z.datum)));
check('ruční úprava jiné položky zůstala',
  await pg.evaluate(id=>(zaznamy.find(z=>z.id===id)||{}).castka==='99999',ppRucni));

// --- smazání položky: nejdřív jen označení, záznamy zmizí s aktualizací ---
ppPred=calls.length;
await pg.evaluate(id=>ppSmaz(id),ppVodId); await pg.waitForTimeout(300);
ppV=calls.slice(ppPred);
check('smazání jen označí položku',ppV.some(c=>c.method==='PATCH'&&JSON.parse(c.body).smazana===true)
  &&!ppV.some(c=>c.method==='DELETE'));
check('záznamy smazané položky zatím zůstávají',await pg.evaluate(id=>zaznamy.filter(z=>z.plan_polozka_id===id).length,ppVodId)===8);
check('smazaná se nepočítá do souhrnu',txt(await pg.textContent('#pp-telo')).includes('smaže se'));
ppPred=calls.length;
await pg.click('#pp-aktualizovat'); await pg.waitForTimeout(500);
ppV=calls.slice(ppPred);
check('aktualizace smaže záznamy i položku',ppV.some(c=>c.method==='DELETE'&&c.url.includes(`zaznamy?plan_polozka_id=in.(${ppVodId})`))
  &&ppV.some(c=>c.method==='DELETE'&&c.url.includes(`plan_polozky?id=in.(${ppVodId})`)));
check('lokálně pryč',await pg.evaluate(id=>!planPolozky.some(p=>p.id===id)&&!zaznamy.some(z=>z.plan_polozka_id===id),ppVodId));

// --- starý plán bez položek ---
ppPred=calls.length;
await pg.evaluate(()=>ppSmazStare()); await pg.waitForTimeout(400);
const ppDelStary=calls.slice(ppPred).find(c=>c.method==='DELETE');
check('starý plán se maže jen bez položky a v roce',!!ppDelStary&&ppDelStary.url.includes('plan_polozka_id=is.null')
  &&ppDelStary.url.includes(`datum=gte.${ppCil}-01-01`),ppDelStary&&ppDelStary.url);
check('upozornění zmizí',!txt(await pg.textContent('#pp-telo')).includes('nevznikly'));

// Matice Rok ukazuje plán z položek.
await pg.evaluate(cil=>{zavriDlg('dlg-plan');rY=cil;renderRok();},ppCil); await pg.waitForTimeout(150);
check('Rok cílového roku má plán',(await pg.locator('#rok-table tr').count())>2);
await pg.evaluate(p=>{zaznamy=JSON.parse(p);planPolozky=[];rY=new Date().getFullYear();render();showTab('prehled');},ppPuvodni);

console.log('\n== peněženky: skryté na konec ==');
const pnPoradi=()=>pg.evaluate(()=>({data:penezenky.map(w=>w.id),
  dom:[...document.querySelectorAll('#penezenky-list .wallet-name')].map(e=>e.textContent)}));
await pg.evaluate(()=>{window.confirm=()=>true;});
await pg.evaluate(()=>toggleSkryta(1)); await pg.waitForTimeout(300);
let pn=await pnPoradi();
check('skrytá peněženka jde na konec',JSON.stringify(pn.data)==='[2,1,3]',JSON.stringify(pn));
check('i v seznamu peněženek',pn.dom[0]==='Kreditka',JSON.stringify(pn.dom));
const zuPoradi=await pg.evaluate(()=>[...document.querySelectorAll('#zustatky-table tbody tr td.kat')].map(t=>t.textContent.trim()));
check('i v tabulce zůstatků',zuPoradi[0].startsWith('Kreditka'),JSON.stringify(zuPoradi));
await pg.evaluate(()=>toggleSkryta(1)); await pg.waitForTimeout(300);
pn=await pnPoradi();
check('znovu zobrazená se vrátí na své místo',JSON.stringify(pn.data)==='[1,2,3]',JSON.stringify(pn));

console.log('\n== fondy a spoření ==');
await pg.evaluate(()=>showTab('sporeni'));
await pg.click('button:has-text("Fondy a spoření")'); await pg.waitForTimeout(200);
check('správa fondů se otevře',await pg.isVisible('#dlg-fond'));
check('ukáže existující fondy',(await pg.locator('#fondy-seznam .wallet-list-item').count())===5);
await pg.fill('#fd-nazev','Stavební spoření'); await pg.fill('#fd-vklad','1700');
let fdPred=calls.length;
await pg.click('#btn-fond'); await pg.waitForTimeout(400);
const fdPost=calls.slice(fdPred).find(c=>c.method==='POST'&&c.url.includes('/fondy'));
const fdBody=fdPost&&JSON.parse(fdPost.body);
check('nový fond se uloží s vkladem a pořadím na konec',!!fdBody&&fdBody.nazev==='Stavební spoření'
  &&fdBody.mesicni_vklad===1700&&fdBody.druh==='fond'&&fdBody.aktivni===true&&fdBody.poradi===6,fdPost&&fdPost.body);
check('a je v seznamu',(await pg.textContent('#fondy-seznam')).includes('Stavební spoření'));
const fdId=await pg.evaluate(()=>fondy.find(f=>f.nazev==='Stavební spoření').id);
// Ze snímku: naťukaná hodnota přežije přidání fondu a nové pole se objeví hned.
await pg.evaluate(()=>{zavriDlg('dlg-fond');novySnimek();});
await pg.waitForTimeout(200);
await pg.fill('#sn-f-1','12345');
await pg.click('#dlg-sporeni button:has-text("nový fond")'); await pg.waitForTimeout(200);
check('správa fondů jde otevřít ze snímku',await pg.isVisible('#dlg-fond')&&await pg.isVisible('#dlg-sporeni'));
await pg.fill('#fd-nazev','Penzijní spoření dětí');
await pg.click('#btn-fond'); await pg.waitForTimeout(400);
const fd2=await pg.evaluate(()=>fondy.find(f=>f.nazev==='Penzijní spoření dětí').id);
check('nový fond je hned ve snímku',await pg.isVisible('#sn-f-'+fd2)||(await pg.locator('#sn-f-'+fd2).count())===1);
check('naťukaná hodnota ve snímku zůstala',(await pg.inputValue('#sn-f-1'))==='12345');
await pg.keyboard.press('Escape'); await pg.waitForTimeout(150);
check('Escape zavře jen správu fondů',!(await pg.isVisible('#dlg-fond'))&&await pg.isVisible('#dlg-sporeni'));
await pg.evaluate(()=>zavriDlg('dlg-sporeni'));
// Ukončení fondu
await pg.evaluate(id=>{otevriFondy();editFond(id);},fdId); await pg.waitForTimeout(150);
check('úprava předvyplní formulář',(await pg.inputValue('#fd-nazev'))==='Stavební spoření'&&(await pg.inputValue('#fd-vklad'))==='1700');
await pg.uncheck('#fd-aktivni');
fdPred=calls.length;
await pg.click('#btn-fond'); await pg.waitForTimeout(400);
const fdPatch=calls.slice(fdPred).find(c=>c.method==='PATCH'&&c.url.includes(`/fondy?id=eq.${fdId}`));
check('ukončení = PATCH aktivni:false',!!fdPatch&&JSON.parse(fdPatch.body).aktivni===false,fdPatch&&fdPatch.body);
const fdSeznam=await pg.evaluate(()=>[...document.querySelectorAll('#fondy-seznam .wallet-name')].map(e=>e.textContent));
check('neaktivní fondy jsou v seznamu na konci',fdSeznam[fdSeznam.length-1]==='Stavební spoření'||
  fdSeznam.slice(-3).includes('Stavební spoření'),JSON.stringify(fdSeznam));
await pg.evaluate(()=>{zavriDlg();fondy=fondy.filter(f=>!/spoření/i.test(f.nazev));render();showTab('prehled');});

console.log('\n== půjčky ==');
await pg.evaluate(()=>showTab('sporeni'));
await pg.click('#view-sporeni .list-head button:has-text("Půjčky")'); await pg.waitForTimeout(200);
check('správa půjček se otevře',await pg.isVisible('#dlg-fond')&&(await pg.textContent('#form-fond-title'))==='Půjčky');
check('ukáže existující půjčky',(await pg.locator('#fondy-seznam .wallet-list-item').count())===2);
check('u půjčky je věřitel, ne vklad',await pg.isVisible('#fd-veritel')&&!(await pg.isVisible('#fd-vklad')));
await pg.fill('#fd-nazev','Kuchyň'); await pg.fill('#fd-veritel','Home Credit');
let pjPred=calls.length;
await pg.click('#btn-fond'); await pg.waitForTimeout(400);
const pjPost=calls.slice(pjPred).find(c=>c.method==='POST'&&c.url.includes('/zavazky'));
const pjBody=pjPost&&JSON.parse(pjPost.body);
check('nová půjčka se uloží do zavazky',!!pjBody&&pjBody.nazev==='Kuchyň'&&pjBody.veritel==='Home Credit'
  &&pjBody.poradi===3&&pjBody.aktivni===true&&!('mesicni_vklad' in pjBody),pjPost&&pjPost.body);
check('nic se nezapsalo do fondů',!calls.slice(pjPred).some(c=>c.url.includes('/fondy')));
const pjId=await pg.evaluate(()=>zavazky.find(z=>z.nazev==='Kuchyň').id);
await pg.evaluate(()=>{zavriDlg('dlg-fond');novySnimek();}); await pg.waitForTimeout(200);
check('nová půjčka je ve snímku',(await pg.locator('#sn-z-'+pjId).count())===1);
await pg.click('#dlg-sporeni button:has-text("nová půjčka")'); await pg.waitForTimeout(200);
check('ze snímku se otevře správa půjček',(await pg.textContent('#form-fond-title'))==='Půjčky');
await pg.evaluate(id=>editFond(id),pjId); await pg.waitForTimeout(100);
await pg.uncheck('#fd-aktivni');
pjPred=calls.length;
await pg.click('#btn-fond'); await pg.waitForTimeout(400);
const pjPatch=calls.slice(pjPred).find(c=>c.method==='PATCH'&&c.url.includes(`/zavazky?id=eq.${pjId}`));
check('splacení = PATCH aktivni:false',!!pjPatch&&JSON.parse(pjPatch.body).aktivni===false,pjPatch&&pjPatch.body);
// Přepnutí zpátky na fondy ukáže fondová pole.
await pg.evaluate(()=>{zavriDlg('dlg-fond');otevriFondy();}); await pg.waitForTimeout(150);
check('režim fondů má zase vklad',await pg.isVisible('#fd-vklad')&&!(await pg.isVisible('#fd-veritel')));
await pg.evaluate(()=>{zavriDlg();zavazky=zavazky.filter(z=>z.nazev!=='Kuchyň');render();showTab('prehled');});


console.log('\n== rozdělení nákupu do kategorií ==');
const casti=()=>calls.filter(c=>c.url.includes('/zaznamy')&&c.method!=='GET');
await pg.evaluate(()=>{zavriDlg();showTab('zaznamy');otevriDlg('dlg-zaznam','z-castka');}); await pg.waitForTimeout(150);
await pg.fill('#z-castka','500.30'); await pg.fill('#z-datum',d(16)); await pg.fill('#z-kde','Penny');
await pg.selectOption('#z-kategorie','91'); await pg.selectOption('#z-penezenka','1');
await pg.click('#btn-rozdelit');
await pg.selectOption('.cast-kategorie','23'); await pg.fill('.cast-castka','120.10'); await pg.fill('.cast-poznamka','TP');
check('ukáže zbytek na hlavní kategorii',/380,2 Kč → Jídlo & <b>pití<\/b> › Albert/.test(txt(await pg.textContent('#z-zbytek'))),await pg.textContent('#z-zbytek'));
await pg.click('#btn-rozdelit');      // prázdný řádek se má přeskočit
calls.length=0;
await pg.click('#btn-zaznam'); await pg.waitForTimeout(500);
let rz=casti(), rb=rz.length?JSON.parse(rz[0].body):null;
check('uloží se jedním POSTem dva záznamy',rz.length===1&&rz[0].method==='POST'&&Array.isArray(rb)&&rb.length===2,JSON.stringify(rz));
check('částky dají celou účtenku a sedí kategorie',rb[0].castka===380.2&&rb[0].kategorie_id===91&&rb[1].castka===120.1&&rb[1].kategorie_id===23&&rb[1].poznamka==='TP',JSON.stringify(rb));
check('část přebírá datum, obchod i peněženku',['datum','kde','penezenka_id','typ','typ_polozky'].every(k=>rb[0][k]===rb[1][k])&&rb[1].kde==='Penny');
check('po uložení části zmizí',(await pg.locator('.cast').count())===0&&!(await pg.isVisible('#z-zbytek')));
// Chybné rozdělení se neuloží.
await pg.fill('#z-castka','100'); await pg.click('#btn-rozdelit'); await pg.fill('.cast-castka','40');
calls.length=0; await pg.click('#btn-zaznam'); await pg.waitForTimeout(200);
check('část bez kategorie neprojde',casti().length===0);
await pg.selectOption('.cast-kategorie','23'); await pg.fill('.cast-castka','100');
await pg.click('#btn-zaznam'); await pg.waitForTimeout(200);
check('části přes celou částku neprojdou',casti().length===0&&await pg.evaluate(()=>document.getElementById('z-zbytek').classList.contains('chyba')));
await pg.click('.cast .del-btn');
check('křížek část odebere',(await pg.locator('.cast').count())===0);
// Zpětné rozdělení už zapsaného záznamu.
const rzId=await pg.evaluate(()=>{zavriDlg();const z=zaznamy.find(z=>z.kde==='Penny'&&Number(z.castka)===380.2);editZaznam(z.id);return z.id;});
await pg.waitForTimeout(150);
await pg.click('#btn-rozdelit'); await pg.selectOption('.cast-kategorie','23'); await pg.fill('.cast-castka','80.20');
calls.length=0; await pg.click('#btn-zaznam'); await pg.waitForTimeout(500);
rz=casti();
check('editace: nejdřív přibudou části, pak se zmenší původní',rz.map(c=>c.method).join()==='POST,PATCH'
  &&JSON.parse(rz[0].body)[0].castka===80.2&&JSON.parse(rz[1].body).castka===300&&rz[1].url.includes('id=eq.'+rzId),JSON.stringify(rz));
check('editace: v paměti sedí součet',await pg.evaluate(()=>Math.round(zaznamy.filter(z=>z.kde==='Penny').reduce((a,z)=>a+Number(z.castka)*100,0))===50030));
// Selže-li zmenšení původního záznamu, nesmí části zůstat navíc.
await pg.evaluate(id=>{window.__api=api;const puv=api;api=async(t,m,...x)=>{if(m==='PATCH')throw new Error('výpadek');return puv(t,m,...x);};editZaznam(id);},rzId);
await pg.waitForTimeout(150);
await pg.click('#btn-rozdelit'); await pg.selectOption('.cast-kategorie','23'); await pg.fill('.cast-castka','50');
const rzPred=await pg.evaluate(()=>zaznamy.length);
calls.length=0; await pg.click('#btn-zaznam'); await pg.waitForTimeout(500);
rz=casti();
check('při chybě se části zase smažou',rz.map(c=>c.method).join()==='POST,DELETE'&&/id=in\.\(\d+\)/.test(decodeURIComponent(rz[1].url))
  &&(await pg.evaluate(()=>zaznamy.length))===rzPred,JSON.stringify(rz));
await pg.evaluate(()=>{api=window.__api;zavriDlg();editZaznam(300);}); await pg.waitForTimeout(150);
check('převod rozdělit nejde',!(await pg.isVisible('#btn-rozdelit')));
await pg.evaluate(()=>{zavriDlg();otevriDlg('dlg-zaznam');}); await pg.waitForTimeout(150);
check('u nového záznamu je rozdělení zpátky',await pg.isVisible('#btn-rozdelit'));
await pg.evaluate(()=>zavriDlg());

console.log('\n== účtenky ==');
await pg.evaluate(()=>{zavriDlg();const n=new Date();cY=n.getFullYear();cM=n.getMonth();render();showTab('uctenky');});
const ut=async()=>txt(await pg.textContent('#uct-telo'));
check('záložka se otevře a zvýrazní',await pg.isVisible('#view-uctenky')&&(await pg.textContent('.tab.active'))==='Účtenky');
check('druhy: součet, podíl i nezařazené',/Uzeniny.*83 %150,00 Kč/s.test((await ut()).replace(/\s*\n\s*/g,''))&&(await ut()).includes('Nezařazeno'),await ut());
check('názvy z účtenky jsou jen text',(await pg.locator('#view-uctenky b,#view-uctenky img').count())===0);
await pg.fill('#uct-hledat','salam');
check('hledání bez háčků a cena za kg',(await ut()).includes('Salám')&&(await ut()).includes('250,00 Kč/kg')&&!(await ut()).includes('Šunka'),await ut());
await pg.click('#uct-telo tr.klikaci');
const zd=txt(await pg.textContent('#zb-detail'));
check('srovnání druhu řadí vážené i balené podle Kč/kg',zd.indexOf('200,00 Kč/kg')>-1&&zd.lastIndexOf('200,00 Kč/kg')<zd.lastIndexOf('250,00 Kč/kg'),zd);
await pg.selectOption('#zb-druh','novy'); await pg.fill('#zb-novy-nazev','Salámy');
calls.length=0; await pg.click('#btn-zbozi'); await pg.waitForTimeout(300);
const uz=calls.filter(c=>c.method!=='GET');
check('nový druh vznikne ve stejné podkategorii a přiřadí se',uz.length===2&&uz[0].url.includes('/druhy')&&JSON.parse(uz[0].body).kategorie_id===91
  &&uz[1].method==='PATCH'&&JSON.parse(uz[1].body).druh_id>=900,JSON.stringify(uz));
await pg.fill('#uct-hledat',''); await pg.selectOption('#uct-obchod','Tesco');
check('filtr obchodu',!(await ut()).includes('Něco')&&!(await ut()).includes('Penny'));
await pg.selectOption('#uct-obchod','');
// Záznam z účtenky: ikona, rozdělení drží vazbu, smazání bere i záznamy.
await pg.evaluate(k=>{zaznamy.unshift({id:7001,datum:k,castka:'150.00',typ:'vydaj',typ_polozky:'skutecnost',kategorie_id:91,kde:'Tesco',penezenka_id:1,uctenka_id:1});render();showTab('zaznamy');},d(8));
await pg.click('#zaznamy-table button[title="Zobrazit účtenku"]');
check('ikona v Záznamech otevře účtenku',await pg.isVisible('#uct-detail')&&txt(await pg.textContent('#uct-titulek')).includes('150,00 Kč'));
calls.length=0;
await pg.setInputFiles('#uct-soubor',{name:'u.png',mimeType:'image/png',buffer:PNG}); await pg.waitForTimeout(500);
const uf=calls.filter(c=>c.method!=='GET');
check('fotka se nahraje a cesta uloží',uf.length===2&&uf[0].url.includes('/storage/v1/object/uctenky/')&&/\/1\.jpg$/.test(JSON.parse(uf[1].body).foto),JSON.stringify(uf));
check('fotka se stáhne přihlášeně a ukáže',await pg.isVisible('#uct-foto img')&&calls.some(c=>c.method==='GET'&&c.url.includes('/authenticated/uctenky/')&&c.auth.startsWith('Bearer TOK.')));
await pg.evaluate(()=>{zavriDlg();editZaznam(7001);}); await pg.waitForTimeout(150);
await pg.click('#btn-rozdelit'); await pg.selectOption('.cast-kategorie','23'); await pg.fill('.cast-castka','50');
calls.length=0; await pg.click('#btn-zaznam'); await pg.waitForTimeout(400);
check('část rozděleného záznamu patří ke stejné účtence',JSON.parse(calls.find(c=>c.method==='POST').body)[0].uctenka_id===1);
await pg.evaluate(()=>{window.confirm=()=>false;otevriUctenku(1);}); calls.length=0;
await pg.click('#uct-detail .danger-btn');
check('bez potvrzení se nic nesmaže',!calls.some(c=>c.method==='DELETE'));
await pg.evaluate(()=>{window.confirm=()=>true;}); await pg.click('#uct-detail .danger-btn'); await pg.waitForTimeout(400);
check('smazání účtenky odebere i záznamy a fotku',calls.filter(c=>c.method==='DELETE').length===2
  &&await pg.evaluate(()=>!zaznamy.some(z=>z.uctenka_id===1)&&!uctPolozky.some(p=>p.uctenka_id===1)));

console.log('\n== chyby v konzoli ==');
// 400 = záměrně špatné heslo v testu 2
const real=errors.filter(e=>!e.includes('net::ERR_')&&!e.includes('fonts.googleapis')
  &&!/Failed to load resource.*400/.test(e));
check('žádné JS chyby',real.length===0,real.join(' | '));

await b.close();
console.log('\n'+(fails.length?'SELHALO: '+fails.length+' → '+fails.join(', '):'VŠECHNY TESTY PROŠLY'));
process.exit(fails.length?1:0);
})().catch(e=>{console.error('CRASH',e);process.exit(2)});
