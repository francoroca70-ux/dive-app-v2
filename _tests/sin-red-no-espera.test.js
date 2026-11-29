// Sin red, una lectura no se queda esperando: vuelve al instante.
//
//   node _tests/sin-red-no-espera.test.js
//
// POR QUÉ EXISTE, medido el 29/11 en el build en vivo 2026-11-29d con el corte
// ya prendido:
//
//     una lectura sin red: 7023 ms
//
// `sin-red-no-sale.test.js` estaba en verde y el problema seguía ahí, porque
// usa un Supabase de MENTIRA que no reintenta. El de verdad reintenta cada GET
// que falla tres veces, con esperas de 1 s, 2 s y 4 s. Este test corre la
// librería VENDORIZADA, la misma que viaja en el binario, porque lo que se
// afirma es justamente cómo se porta ella.
//
// Lo que se afirma es la REGLA: sin red una lectura vuelve en milisegundos, sin
// salir a la red, con un error que la app clasifica como «sin conexión». Y una
// escritura conserva la forma de siempre, porque de eso depende que se encole.
const fs=require('fs'); const path=require('path'); const {JSDOM}=require('./jsdom');
const P=path.join(__dirname,'..','index.html');
const html=fs.readFileSync(P,'utf8');
const vendorSrc=(html.match(/<script[^>]*src="(assets\/vendor\/supabase-js-[^"]+)"/)||[])[1];
const vendor=fs.readFileSync(path.join(__dirname,'..',vendorSrc),'utf8');

const dom=new JSDOM(html,{runScripts:'outside-only',url:'https://www.sevenseasops.com/'});
const {window}=dom;

// La red de mentira: cuenta las salidas y, si «no hay red», falla como el
// navegador. Así el camino APAGADO mide la espera de la librería y no la del
// sistema operativo, que serían 12 s más.
let salidas=0, hayRed=true;
window.fetch=(...a)=>{ salidas++;
  if(!hayRed) return Promise.reject(new window.TypeError('Failed to fetch'));
  // jsdom no trae `Response`: se arma lo que postgrest-js lee de una.
  const h=new Map([['content-type','application/json']]);
  return Promise.resolve({ ok:true, status:200, statusText:'OK',
    headers:{ get:(k)=>h.get(String(k).toLowerCase())||null, forEach:(f)=>h.forEach(f) },
    text:async()=>'[]', json:async()=>[] }); };

let fingirOnLine=true;
Object.defineProperty(window.navigator,'onLine',{ get:()=>fingirOnLine, configurable:true });
window.Paddle={Environment:{set(){}},Initialize(){},Checkout:{open(){}}};
window.Chart=function(){};

let boot=null;
try { window.eval(vendor); } catch(e){ boot=e; }
const scripts=[...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const main=scripts.find(s=>s.includes('[Seven Seas] build'));
const hook=main+"\n;window.__t={corta:(v)=>{SIN_RED_CORTA=v;},sb:()=>sb,"+
  "pareceRed:(e)=>pareceFalloDeRed(e),motivo:(e)=>motivoDeFalloAlLeer(e),"+
  "esLectura:(u,i)=>esLecturaDeLaBase(u,i)};";
if(!boot){ try{ window.eval(hook); }catch(e){ boot=e; } }

let fail=0, corridas=0;
function chk(n,ok,x){corridas++;console.log((ok?'PASS  ':'FAIL  ')+n+(x?'  '+x:''));if(!ok)fail=1;}
chk('arranca con la librería verdadera, sin excepción',!boot,boot?String(boot).slice(0,200):'');

async function medir(fn){ const t0=Date.now(); const r=await fn(); return {r, ms:Date.now()-t0}; }

(async()=>{ try {
  const sb=window.__t.sb();
  chk('el cliente es el de la librería verdadera, no un stub',
    typeof sb.from==='function' && typeof sb.from('boats').select('id').retry==='function');

  // ─── 1 · Qué cuenta como lectura de la base ──────────────────────────────
  const B='https://x.supabase.co';
  chk('un GET a /rest/v1/ es lectura',window.__t.esLectura(B+'/rest/v1/boats',{method:'GET'})===true);
  chk('sin método también es GET',window.__t.esLectura(B+'/rest/v1/boats')===true);
  chk('un PATCH a /rest/v1/ NO es lectura',window.__t.esLectura(B+'/rest/v1/boats',{method:'PATCH'})===false);
  chk('un POST de rpc NO es lectura',window.__t.esLectura(B+'/rest/v1/rpc/x',{method:'POST'})===false);
  chk('la autenticación NO es lectura de la base',window.__t.esLectura(B+'/auth/v1/user',{method:'GET'})===false);

  // ─── 2 · ENCENDIDO y sin red: vuelve al instante ─────────────────────────
  window.__t.corta('encendido'); fingirOnLine=false; hayRed=false; salidas=0;
  const lec=await medir(()=>sb.from('boats').select('id'));
  chk('sin red, una lectura vuelve en menos de medio segundo',lec.ms<500,lec.ms+' ms');
  chk('sin red, la lectura NO salió a la red',salidas===0,salidas+' salidas');
  chk('sin red, la lectura trae error (no un vacío que miente)',!!lec.r.error && lec.r.data===null);
  chk('ese error no trae code, así que se clasifica como red',
    lec.r.error && !lec.r.error.code,JSON.stringify(lec.r.error && lec.r.error.code));
  chk('pareceFalloDeRed() lo reconoce',window.__t.pareceRed(lec.r.error)===true);
  chk('la pantalla dice «sin conexión»',window.__t.motivo(lec.r.error)===window.eval("t('lec_sin_conexion')"));

  // Una pantalla que pide varias cosas en fila: antes eran 7 s CADA UNA.
  const tres=await medir(async()=>{ for(const t of ['boats','staff','trips']) await sb.from(t).select('id'); });
  chk('tres lecturas seguidas sin red, menos de medio segundo',tres.ms<500,tres.ms+' ms');

  // ─── 3 · La escritura conserva su forma: de eso depende la cola ──────────
  salidas=0;
  const esc=await medir(()=>sb.from('boats').update({name:'x'}).eq('id','0'));
  chk('sin red, una escritura vuelve al instante',esc.ms<500,esc.ms+' ms');
  chk('sin red, la escritura NO salió',salidas===0,salidas+' salidas');
  chk('la escritura sigue siendo un fallo de red sin code',window.__t.pareceRed(esc.r.error)===true,
    esc.r.error && esc.r.error.message);
  chk('la escritura sigue diciendo TypeError, como antes',
    /TypeError/.test((esc.r.error && esc.r.error.message)||''));

  // ─── 4 · CON red no cambia nada ──────────────────────────────────────────
  fingirOnLine=true; hayRed=true; salidas=0;
  const con=await medir(()=>sb.from('boats').select('id'));
  chk('con red, la lectura sale',salidas===1,salidas+' salidas');
  chk('con red, la lectura trae datos',!con.r.error && Array.isArray(con.r.data));

  // ─── 5 · APAGADO: la espera de la librería vuelve ────────────────────────
  //
  // Prueba las dos cosas a la vez: que cambiar el interruptor cambia el
  // comportamiento, y que la librería SIGUE reintentando. Si una versión nueva
  // deja de hacerlo, esto lo dice y el corte de las lecturas se puede repensar.
  window.__t.corta('apagado'); fingirOnLine=false; hayRed=false; salidas=0;
  const apag=await medir(()=>sb.from('boats').select('id'));
  chk('apagado: la librería reintenta y tarda unos 7 s',apag.ms>=6500,apag.ms+' ms');
  chk('apagado: salió 4 veces (1 + 3 reintentos)',salidas===4,salidas+' salidas');
  window.__t.corta('encendido');

  console.log('\n'+corridas+' corridas, '+fail+' fallos');
  process.exit(fail);
} catch(e){ console.log('FAIL  excepción: '+e.message); console.log(e.stack); process.exit(1); } })();
