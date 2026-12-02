// Exportar todo el historial: el documento y el archivo de datos.
//
//   node _tests/exportar-todo.test.js
//
// POR QUÉ EXISTE (02/12): la exportación completa, que es el paso obligatorio
// antes de cerrar la cuenta de un centro, tenía dos defectos que se
// encontraron midiendo lo que se le prometía a un dueño en una llamada:
//   · si una lectura fallaba, el documento salía vacío y HABILITABA el botón de
//     cerrar la cuenta — se podía cerrar un centro creyendo tener una copia;
//   · con un local elegido, «todo el historial» era sólo el de ese local.
// Y Fran pidió sumarle equipo, services y caja, y un archivo de datos para
// llevarse todo a otro sistema.
//
// Lo que se afirma es la REGLA: si no se pudo leer TODO, no sale NADA y se dice
// por qué; lo que sale es de todo el centro, entero (también pasadas las 1.000
// filas por pedido que devuelve la base), y el archivo se puede abrir.
const fs=require('fs'); const zlib=require('zlib'); const {JSDOM}=require('./jsdom');
const P=require('path').join(__dirname,'..','index.html');
const html=fs.readFileSync(P,'utf8');
const dom=new JSDOM(html,{runScripts:'outside-only',url:'https://www.sevenseasops.com/'});
const {window}=dom;

// ─── La base de mentira: registra cada consulta y respeta .range() ─────────
let filasDe={}, fallaEn=null, consultas=[];
function consulta(tabla){
  const q={tabla,filtros:[],rango:null};
  const b=new Proxy({},{get(_,p){
    if(p==='then') return (res,rej)=>{
      consultas.push(q);
      if(fallaEn===tabla) return Promise.resolve({data:null,error:{message:'TypeError: Failed to fetch',code:''}}).then(res,rej);
      let filas=(filasDe[tabla]||[]).slice();
      if(q.rango) filas=filas.slice(q.rango[0],q.rango[1]+1);
      return Promise.resolve({data:filas,error:null}).then(res,rej);
    };
    if(p==='range') return (a,z)=>{q.rango=[a,z];return b;};
    if(p==='eq'||p==='in'||p==='is') return (c,v)=>{q.filtros.push([p,c,v]);return b;};
    return ()=>b;
  }});
  return b;
}
window.supabase={createClient:()=>({
  auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:{id:'u-1'}}}),
        onAuthStateChange:()=>({data:{subscription:{}}})},
  from:(n)=>consulta(n),functions:{invoke:async()=>({})}})};
window.Paddle={Environment:{set(){}},Initialize(){},Checkout:{open(){}}};
window.Chart=function(){};

// La ventana de imprimir y la descarga, de mentira.
let ventanas=[], ultimoHtml='';
window.open=()=>{ const w={document:{write:(h)=>{ultimoHtml=h;},close(){}},focus(){},print(){}}; ventanas.push(w); return w; };
let blobs=[];
window.URL.createObjectURL=(b)=>{ blobs.push(b); return 'blob:x'; };
window.URL.revokeObjectURL=()=>{};

const scripts=[...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const main=scripts.find(s=>s.includes('[Seven Seas] build'));
const hook=main+"\n;window.__t={org:(id)=>{currentOrgId=id;},loc:(id)=>{currentLocationId=id;},"+
  "rol:(r)=>{currentUserRole=r;},exportar:(f)=>exportAllShopRecords(f),datos:(f)=>descargarArchivoDeDatos(f),"+
  "leerTodo:(a)=>leerTodasLasFilas(a),sb:()=>sb,zip:(a,d)=>armarZip(a,d),csv:(f)=>aCsv(f),celda:(v)=>celdaCsv(v),"+
  "exportado:()=>!!window._closeShopExported,olvidar:()=>{window._closeShopExported=false;},"+
  "tablas:()=>TABLAS_DEL_ARCHIVO_DE_DATOS,t:(k)=>t(k),idioma:(l)=>{currentLanguage=l;},"+
  "hojas:(tb,c)=>hojasLegibles(tb,c),xlsx:(h)=>armarXlsx(h)};";
let boot=null; try{window.eval(hook);}catch(e){boot=e;}

let fail=0, corridas=0;
function chk(n,ok,x){corridas++;console.log((ok?'PASS  ':'FAIL  ')+n+(x?'  '+x:''));if(!ok)fail=1;}
chk('arranca sin excepción',!boot,boot?String(boot).slice(0,200):'');

const fb=()=>window.document.getElementById('export-todo-feedback');

// Un centro con un poco de todo, en dos locales.
function cargarCentro(){
  filasDe={
    locations:[{id:'L1',name:'Muelle norte'},{id:'L2',name:'Muelle sur'}],
    waivers:[{id:'w1',waiver_type:'liability',signed_at:'2026-11-01T10:00:00Z',signed_by_name:'Pau',location_id:'L2',participants:{full_name:'Ana'}}],
    checklist_completions:[{id:'c1',role:'deck_morning',completed_items:3,total_items:4,signed_at:'2026-11-02T10:00:00Z',signed_by:'Guido'}],
    trips:[{id:'t1',trip_date:'2026-11-03',trip_time:'09:00:00',trip_type:'fun_dive',location_id:'L2',boats:{name:'Invincible'},trip_groups:[{participants:[{full_name:'Ana'}]}]}],
    boats:[{id:'b1',name:'Invincible'}],
    engines:[{id:'e1',name:'Motor babor',boat_id:'b1'}],
    gear:[{id:'g1',name:'Regulador 7',category:'regulator',serial_number:'RG-77',status:'active',last_service_date:'2026-06-01',next_service_date:'2027-06-01',location_id:'L1'}],
    gear_items:[{id:'i1',name:'Traje 5mm',unit:'u',track_sizes:true}],
    gear_stock:[{id:'s1',gear_item_id:'i1',size_label:'M',available_count:6,repair_count:1,location_id:'L1'}],
    maintenance_logs:[{id:'m1',engine_id:'e1',log_type:'engine',title:'Cambio de aceite',performed_by:'Meli',performed_date:'2026-10-10',cost:120,currency:'USD',sealed_at:'2026-10-10T18:00:00Z',document_id:'SVC-0001',content_hash:'abc123hash'}],
    cash_ups:[{id:'k1',cash_up_date:'2026-11-04',location_id:'L1',total_cash:300,total_card:150.5,total_transfer:0,total_pending:20,counted_cash:300,closed_by:'u-1',closed_at:'2026-11-04T20:00:00Z',notes:'ok'}],
    cash_expenses:[{id:'x1',expense_date:'2026-11-04',amount:15,description:'Hielo',logged_by:'Pau',location_id:'L1'}],
    staff:[{id:'u-1',full_name:'Franco Roca'}],
    organizations:[{id:'org-1',name:'Blue water'}],
    invites:[{id:'inv',token:'SECRETO'}], waiver_signing_links:[{id:'lnk',token:'SECRETO'}],
  };
}

(async()=>{ try {
  window.__t.org('org-1'); window.__t.rol('owner');

  // ─── 1 · El documento sale de TODO el centro, aunque haya un local elegido
  cargarCentro(); window.__t.loc('L1'); consultas=[]; ventanas=[]; window.__t.olvidar();
  const ok1=await window.__t.exportar('export-todo-feedback');
  chk('con todo leído, el documento sale',ok1===true && ventanas.length===1);
  const filtrosDeLocal=consultas.filter(q=>q.filtros.some(f=>f[1]==='location_id'));
  chk('ninguna lectura filtra por el local elegido',filtrosDeLocal.length===0,filtrosDeLocal.map(q=>q.tabla).join(','));
  chk('el waiver del OTRO local está',ultimoHtml.includes('Ana') && ultimoHtml.includes('Muelle sur'));
  chk('cada fila dice de qué local es',ultimoHtml.includes('Muelle norte') && ultimoHtml.includes('Muelle sur'));
  chk('todas las lecturas filtran por el centro',
    consultas.filter(q=>q.tabla!=='gear_stock').every(q=>q.filtros.some(f=>f[0]==='eq'&&f[1]==='org_id'&&f[2]==='org-1')));

  // ─── 2 · Equipo, services y caja
  chk('el documento trae el equipo, con serie y próximo service',ultimoHtml.includes('Regulador 7') && ultimoHtml.includes('RG-77') && ultimoHtml.includes('2027-06-01'));
  chk('trae el inventario por talle',ultimoHtml.includes('Traje 5mm') && ultimoHtml.includes('6'));
  chk('trae el service, con el motor y el sello',ultimoHtml.includes('Cambio de aceite') && ultimoHtml.includes('Motor babor') && ultimoHtml.includes('SVC-0001') && ultimoHtml.includes('abc123hash'));
  chk('trae el cierre de caja, con quién lo cerró',ultimoHtml.includes('2026-11-04') && ultimoHtml.includes('150.50') && ultimoHtml.includes('Franco Roca'));
  chk('trae los gastos',ultimoHtml.includes('Hielo'));
  chk('una exportación entera habilita el paso 2 de cerrar la cuenta',window.__t.exportado()===true);

  // ─── 3 · Si UNA lectura falla, no sale NADA y se dice por qué
  for(const tabla of ['waivers','maintenance_logs','cash_ups','gear_stock']){
    cargarCentro(); fallaEn=tabla; ventanas=[]; window.__t.olvidar();
    const r=await window.__t.exportar('export-todo-feedback');
    chk('falla '+tabla+': no se abre ningún documento',r===false && ventanas.length===0);
    chk('falla '+tabla+': el paso 2 NO se habilita',window.__t.exportado()===false);
    chk('falla '+tabla+': se dice que no se descargó nada',fb().textContent.includes(window.__t.t('exp_no_se_pudo_todo')),fb().textContent);
  }
  fallaEn=null;

  // ─── 4 · Pasadas las 1.000 filas por pedido, no se corta
  filasDe={muchas:Array.from({length:2500},(_,i)=>({id:'r'+String(i).padStart(5,'0')}))};
  const lt=await window.__t.leerTodo(()=>window.__t.sb().from('muchas').select('*').order('id'));
  chk('2.500 filas se leen enteras, de a páginas',lt.filas.length===2500 && new Set(lt.filas.map(f=>f.id)).size===2500,lt.filas.length+' filas');

  // ─── 5 · El archivo de datos: quién puede
  cargarCentro(); blobs=[];
  window.__t.rol('front_desk');
  chk('recepción NO puede bajar el archivo de datos',(await window.__t.datos('export-todo-feedback'))===false && blobs.length===0);
  window.__t.rol('captain');
  chk('un capitán tampoco',(await window.__t.datos('export-todo-feedback'))===false && blobs.length===0);
  window.__t.rol('manager');
  window.Capacitor={getPlatform:()=>'ios'};
  chk('en la app instalada no se ofrece',(await window.__t.datos('export-todo-feedback'))===false && blobs.length===0);
  delete window.Capacitor;

  // ─── 6 · El archivo de datos: qué lleva
  window.__t.rol('owner'); consultas=[]; blobs=[]; window.__t.olvidar();
  const ok6=await window.__t.datos('export-todo-feedback');
  chk('el dueño baja el archivo',ok6===true && blobs.length===1);
  const leidas=new Set(consultas.map(q=>q.tabla));
  chk('NO lee las invitaciones ni los enlaces de firma (llevan llaves)',!leidas.has('invites') && !leidas.has('waiver_signing_links'));
  chk('lee equipo, services y caja',['gear','maintenance_logs','cash_ups','cash_expenses','gear_items'].every(n=>leidas.has(n)));
  chk('bajar el archivo de datos también habilita el paso 2',window.__t.exportado()===true);

  // Las tablas sin org_id propio NO se filtran por org_id: la base contesta
  // «column does not exist» y el archivo entero falla. Pasó el 02/12 con
  // gear_stock_moves, y sólo se vio probándolo contra la base real.
  const sinOrg=['gear_stock','gear_stock_moves','checklist_template_items','gear_item_sizes',
    'engine_hour_logs','compressor_fill_logs','trip_type_gear_fields','sale_lines',
    'task_list_items','task_list_assignees','task_item_completions','staff_locations'];
  chk('las tablas colgadas no están en la lista que se filtra por org_id',
    !window.__t.tablas().some(n=>sinOrg.includes(n)),window.__t.tablas().filter(n=>sinOrg.includes(n)).join(','));
  chk('y ninguna lectura les pide org_id',
    !consultas.some(q=>sinOrg.includes(q.tabla) && q.filtros.some(f=>f[1]==='org_id')));
  // Los ítems de las checklists que edita cada centro: la primera versión los
  // dejaba afuera.
  filasDe.checklist_templates=[{id:'tp1'}]; filasDe.checklist_template_items=[{id:'it1',template_id:'tp1',text_es:'Chalecos'}];
  consultas=[]; blobs=[];
  await window.__t.datos('export-todo-feedback');
  chk('trae los ítems de las checklists del centro',
    consultas.some(q=>q.tabla==='checklist_template_items' && q.filtros.some(f=>f[0]==='in'&&f[1]==='template_id')));

  // Se abre el ZIP de verdad: un lector mínimo del formato, con el CRC de zlib.
  const bytes=new Uint8Array(await blobs[0].arrayBuffer());
  function leerZip(b){
    const dv=new DataView(b.buffer,b.byteOffset,b.byteLength);
    let fin=-1; for(let i=b.length-22;i>=0;i--){ if(dv.getUint32(i,true)===0x06054b50){fin=i;break;} }
    const n=dv.getUint16(fin+10,true), ini=dv.getUint32(fin+16,true);
    const archivos={}; let p=ini;
    for(let k=0;k<n;k++){
      const crc=dv.getUint32(p+16,true), tam=dv.getUint32(p+20,true), ln=dv.getUint16(p+28,true), off=dv.getUint32(p+42,true);
      const nombre=new TextDecoder().decode(b.slice(p+46,p+46+ln));
      const lnLocal=dv.getUint16(off+26,true);
      const dato=b.slice(off+30+lnLocal, off+30+lnLocal+tam);
      archivos[nombre]={texto:new TextDecoder().decode(dato), crcOk: zlib.crc32(dato)===crc, firma: dv.getUint32(off,true)===0x04034b50};
      p+=46+ln;
    }
    return archivos;
  }
  const z=leerZip(bytes);
  const nombres=Object.keys(z);
  chk('el ZIP se abre y todos los CRC coinciden',nombres.length>5 && nombres.every(n=>z[n].crcOk && z[n].firma),nombres.length+' archivos');
  chk('trae LEEME y, en para-otro-sistema/, datos.json y una planilla por tabla',['LEEME.txt'].concat(['datos.json','trips.csv','participants.csv','maintenance_logs.csv','cash_ups.csv','gear_stock.csv'].map(n=>'para-otro-sistema/'+n)).every(n=>nombres.includes(n)));
  const libroNombre=nombres.find(n=>n.endsWith('.xlsx'));
  chk('arriba de todo va el libro .xlsx, con el nombre del centro',!!libroNombre && !libroNombre.includes('/'),libroNombre);
  const json=JSON.parse(z['para-otro-sistema/datos.json'].texto);
  chk('datos.json tiene el service con su sello',json.maintenance_logs[0].content_hash==='abc123hash');
  chk('las salidas se separan de sus huéspedes',!('trip_groups' in json.trips[0]) && Array.isArray(json.trip_groups));
  chk('la planilla de caja tiene encabezado y la fila',/cash_up_date/.test(z['para-otro-sistema/cash_ups.csv'].texto) && /2026-11-04/.test(z['para-otro-sistema/cash_ups.csv'].texto));
  chk('ninguna planilla lleva las llaves de los enlaces',!Object.values(z).some(a=>a.texto.includes('SECRETO')));

  // Si una tabla falla, no sale archivo.
  fallaEn='payments'; blobs=[];
  chk('si una tabla falla, no se baja ningún archivo',(await window.__t.datos('export-todo-feedback'))===false && blobs.length===0);
  fallaEn=null;

  // ─── 8 · El libro legible (.xlsx) ─────────────────────────────────────────
  //
  // Pedido por Fran el 02/12 al abrir el primer archivo: «no se entiende
  // nada». Lo que se afirma es lo que hace que una PERSONA lo entienda: hojas
  // con nombre, encabezados en su idioma, nombres en vez de códigos, y que sea
  // un .xlsx bien formado (todas sus partes, XML válido).
  window.__t.idioma('es');
  const tb={
    locations:[{id:'L1',name:'Muelle norte'}], boats:[{id:'b1',name:'Invincible'}], engines:[{id:'e1',name:'Motor babor'}],
    staff:[{id:'u-1',full_name:'Franco Roca',role:'front_desk',email:'f@x.com',active:true}],
    trips:[{id:'t1',trip_date:'2026-11-03',trip_time:'09:00:00',trip_type:'fun_dive',trip_name:'Arrecife norte',boat_id:'b1',location_id:'L1',status:'scheduled'}],
    participants:[{id:'p1',trip_id:'t1',full_name:'Ana Díaz',is_certified:true,payment_status:'pending'}],
    trip_crew:[{id:'c1',trip_id:'t1',staff_id:'u-1'}],
    waivers:[{id:'w1',participant_id:'p1',trip_id:'t1',waiver_type:'liability',method:'paper',signed_at:'2026-11-03T08:00:00Z',signed_by_name:'Pau',document_id:'WV-0001',content_hash:'hhh'}],
    checklist_completions:[{id:'a1',role:'captain',signed_at:'2026-11-03T08:30:00Z',signed_by:'Franco Roca',completed_items:1,total_items:2,items_source:'hardwired',
      items_snapshot:[{id:'0',text:'Chalecos a bordo',done:true,by:'Franco Roca',by_at:'2026-11-03T08:10:00Z'},{id:'1',text:'Radio VHF',done:false,why:'Sin batería'}]}],
    gear:[{id:'g1',name:'Regulador 7',status:'available',location_id:'L1'}], gear_items:[{id:'i1',name:'Traje 5mm'}],
    gear_stock:[{id:'s1',gear_item_id:'i1',size_label:'M',available_count:6,repair_count:1}],
    maintenance_logs:[{id:'m1',engine_id:'e1',title:'Cambio de aceite',performed_date:'2026-10-10',cost:120,currency:'USD',sealed_at:'2026-10-10T18:00:00Z',document_id:'SVC-0001',content_hash:'abc'}],
    payments:[{id:'y1',trip_id:'t1',amount:50,method:'cash',payment_date:'2026-11-03'}],
    cash_ups:[{id:'k1',cash_up_date:'2026-11-04',total_cash:300,closed_by:'u-1'}], cash_expenses:[{id:'x1',expense_date:'2026-11-04',amount:15,description:'Hielo'}],
  };
  const hojas=window.__t.hojas(tb,'Blue water');
  const nombresHojas=hojas.map(h=>h.nombre);
  chk('el libro arranca con el Resumen',nombresHojas[0]==='Resumen',nombresHojas[0]);
  chk('trae una hoja por tema',['Salidas','Huéspedes','Waivers','Checklists firmadas','Checklists ítem por ítem','Equipo','Inventario','Services','Pagos','Cierres de caja','Gastos','Tripulación'].every(n=>nombresHojas.includes(n)),nombresHojas.join(' | '));
  const hoja=(n)=>hojas.find(h=>h.nombre===n);
  const textoDe=(n)=>JSON.stringify(hoja(n));
  chk('los encabezados están en el idioma de la app',hoja('Salidas').columnas[0].titulo==='Fecha' && hoja('Waivers').columnas.some(c=>c.titulo==='Cómo se firmó'));
  chk('la salida muestra el bote y la tripulación por su nombre',textoDe('Salidas').includes('Invincible') && textoDe('Salidas').includes('Franco Roca') && !textoDe('Salidas').includes('b1'));
  chk('el waiver dice cómo se firmó, en palabras',textoDe('Waivers').includes('En papel') && textoDe('Waivers').includes('Ana Díaz'));
  chk('cada ítem de una checklist tiene su fila, con quién lo tildó y por qué faltó',
    hoja('Checklists ítem por ítem').filas.length===2 && textoDe('Checklists ítem por ítem').includes('Sin batería') && textoDe('Checklists ítem por ítem').includes('Franco Roca'));
  chk('el service dice el motor por su nombre y lleva el sello',textoDe('Services').includes('Motor babor') && textoDe('Services').includes('SVC-0001'));
  chk('el rol se lee en palabras, no «front_desk»',!textoDe('Tripulación').includes('front_desk'));
  chk('los montos van como números, para poder sumarlos',hoja('Pagos').filas[0][2]===50 && hoja('Cierres de caja').filas[0][3]===300);
  chk('Sí/No en vez de true/false',JSON.stringify(hoja('Huéspedes').filas).includes('"Sí"') && !JSON.stringify(hoja('Huéspedes').filas).includes('true'));

  const libro=window.__t.xlsx(hojas);
  if(process.env.XLSX_OUT) fs.writeFileSync(process.env.XLSX_OUT, Buffer.from(libro));
  const partes=leerZip(libro);
  chk('el .xlsx trae todas sus partes',['[Content_Types].xml','_rels/.rels','xl/workbook.xml','xl/_rels/workbook.xml.rels','xl/styles.xml','xl/worksheets/sheet1.xml','xl/worksheets/sheet13.xml'].every(n=>partes[n]),Object.keys(partes).length+' partes');
  chk('y los CRC de sus partes coinciden',Object.values(partes).every(p=>p.crcOk));
  const parser=new window.DOMParser();
  const malformadas=Object.keys(partes).filter(n=>parser.parseFromString(partes[n].texto,'application/xml').getElementsByTagName('parsererror').length);
  chk('cada parte es XML válido',malformadas.length===0,malformadas.join(','));
  chk('ninguna hoja lleva los códigos internos del centro',!Object.values(partes).some(p=>p.texto.includes('org-1')));
  chk('un texto con & < > queda escapado, no rompe el XML',
    (()=>{ const x=window.__t.xlsx([{nombre:'Prueba',columnas:[{titulo:'A'}],filas:[['Tom & Jerry <3']]}]); const p=leerZip(x)['xl/worksheets/sheet1.xml'].texto;
      return p.includes('Tom &amp; Jerry &lt;3') && !parser.parseFromString(p,'application/xml').getElementsByTagName('parsererror').length; })());
  window.__t.idioma('en');
  chk('en inglés, el libro sale en inglés',window.__t.hojas(tb,'Blue water')[1].nombre==='Trips');

  // ─── 7 · Las celdas de las planillas
  chk('un nombre con coma va entre comillas',window.__t.celda('Roca, Franco')==='"Roca, Franco"');
  chk('las comillas se duplican',window.__t.celda('el "Capi"')==='"el ""Capi"""');
  chk('un texto que empieza con = NO se ejecuta como fórmula',window.__t.celda('=HYPERLINK("x")').startsWith('"\'='));
  chk('tampoco con + - @',['+1','-x','@a'].every(s=>window.__t.celda(s).startsWith("'")));
  chk('un número negativo no se toca',window.__t.celda(-5)==='-5');
  chk('la planilla empieza con el BOM, para que Excel lea los acentos',window.__t.csv([{a:'Cancún'}]).charCodeAt(0)===0xFEFF);
  chk('una tabla vacía da una planilla vacía',window.__t.csv([])==='');

  console.log('\n'+corridas+' corridas, '+fail+' fallos');
  process.exit(fail);
} catch(e){ console.log('FAIL  excepción: '+e.message); console.log(e.stack); process.exit(1); } })();
