// Sin red, la app no sale a la red.
//
//   node _tests/sin-red-no-sale.test.js
//
// POR QUÉ EXISTE, medido en un navegador real el 29/11 con el wifi apagado:
//
//     lectura supabase: 50758 ms   (y TRES ERR_INTERNET_DISCONNECTED)
//
// `supabase-js` reintenta sola y no falla rápido. Cincuenta segundos por una
// lectura. En el iPhone Fran lo vive como «tarda en cambiar de pantalla».
//
// Lo que se afirma acá es la REGLA, no la forma: con el interruptor prendido y
// `navigator.onLine === false`, el pedido NO sale; y el rechazo tiene la forma
// que el resto de la app ya sabe clasificar como fallo de red, porque de eso
// depende que una escritura sin señal se ENCOLE en vez de perderse.
const fs=require('fs'); const {JSDOM}=require('./jsdom');
const P=require('path').join(__dirname,'..','index.html');
const html=fs.readFileSync(P,'utf8');
const dom=new JSDOM(html,{runScripts:'outside-only',url:'https://www.sevenseasops.com/'});
const {window}=dom;

// Contador de salidas de verdad a la red.
let salidas=0;
window.fetch=(...a)=>{ salidas++; return Promise.resolve({ ok:true, status:200, json:async()=>({}) }); };

// `navigator.onLine` es un getter de la clase; se redefine para poder moverlo.
let fingirOnLine=true;
Object.defineProperty(window.navigator,'onLine',{ get:()=>fingirOnLine, configurable:true });

window.supabase={createClient:(u,k,opts)=>{ window.__opts=opts; return {
  auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:null}}),
        onAuthStateChange:()=>({data:{subscription:{}}})},
  from:()=>new Proxy({},{get(){return ()=>new Proxy({},{get(t,p){ if(p==='then') return (r)=>Promise.resolve({data:[],error:null}).then(r); return ()=>new Proxy({},{get(){return ()=>{};}}); }});}}),
  functions:{invoke:async()=>({})} }; }};
window.Paddle={Environment:{set(){}},Initialize(){},Checkout:{open(){}}};
window.Chart=function(){};

const scripts=[...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const main=scripts.find(s=>s.includes('[Seven Seas] build'));
const hook=main+"\n;window.__t={corta:(v)=>{SIN_RED_CORTA=v;},verCorta:()=>SIN_RED_CORTA,"+
  "prendido:()=>sinRedCorta(),pedir:(u,i)=>fetchQueNoSaleSinRed(u,i),"+
  "pareceRed:(e)=>pareceFalloDeRed(e)};";
let boot=null; try{window.eval(hook);}catch(e){boot=e;}

let fail=0, corridas=0;
function chk(n,ok,x){corridas++;console.log((ok?'PASS  ':'FAIL  ')+n+(x?'  '+x:''));if(!ok)fail=1;}
chk('arranca sin excepción',!boot,boot?String(boot).slice(0,200):'');

// ─── 1 · Es UN interruptor ─────────────────────────────────────────────────
const apariciones=(html.match(/SIN_RED_CORTA/g)||[]).length;
chk('SIN_RED_CORTA aparece exactamente dos veces',apariciones===2,apariciones+' veces');
chk('nadie más que sinRedCorta() la mira',
  /function sinRedCorta\(\)\s*\{\s*return SIN_RED_CORTA === 'encendido'; \}/.test(html));

// ─── 2 · El cliente de Supabase lo USA ─────────────────────────────────────
//
// Sin esto el interruptor existiría y no cambiaría nada — el error que la
// etapa 3a tuvo tres días con la suite en verde.
chk('createClient recibe el fetch propio',
  window.__opts && window.__opts.global && window.__opts.global.fetch === window.eval('fetchQueNoSaleSinRed'));

// ─── 3 · APAGADO: sale igual, aunque no haya red ───────────────────────────
(async()=>{ try {

  window.__t.corta('apagado');
  chk('apagado: sinRedCorta() dice false',window.__t.prendido()===false);

  fingirOnLine=false; salidas=0;
  await window.__t.pedir('https://x.supabase.co/rest/v1/boats');
  chk('apagado: el pedido SALE aunque onLine sea false',salidas===1,salidas+' salidas');

  // ─── 4 · ENCENDIDO: con red sale, sin red no ─────────────────────────────
  window.__t.corta('encendido');
  chk('encendido: sinRedCorta() dice true',window.__t.prendido()===true);

  fingirOnLine=true; salidas=0;
  await window.__t.pedir('https://x.supabase.co/rest/v1/boats');
  chk('encendido CON red: el pedido sale igual',salidas===1,salidas+' salidas');

  // Desde el 29/11 una LECTURA y una ESCRITURA se rechazan distinto (ver
  // `sin-red-no-espera.test.js`): la lectura se cancela para que la librería no
  // la reintente 7 s. Lo que cuida este archivo es la escritura, porque de su
  // forma depende la cola, así que la forma se mira con un PATCH.
  fingirOnLine=false; salidas=0;
  let err=null;
  try { await window.__t.pedir('https://x.supabase.co/rest/v1/boats',{method:'PATCH'}); }
  catch(e){ err=e; }
  chk('encendido SIN red: el pedido NO sale',salidas===0,salidas+' salidas');
  chk('encendido SIN red: rechaza',!!err);

  // ─── 5 · La forma del rechazo de una ESCRITURA, que es de la que depende la cola
  //
  // Si no pareciera un fallo de red, una escritura sin señal se DESCARTARÍA en
  // vez de encolarse. El arreglo del delay se habría convertido en pérdida de
  // datos, que es muchísimo peor que esperar.
  chk('el rechazo es un TypeError, como el del navegador',err instanceof window.TypeError,
    err && err.constructor && err.constructor.name);
  chk('el rechazo NO trae `code` — por eso se clasifica como red',
    err && err.code === undefined);
  chk('pareceFalloDeRed() lo reconoce',window.__t.pareceRed(err)===true,
    'de esto depende que una escritura sin señal se encole');

  // ─── 6 · CAMBIAR EL INTERRUPTOR CAMBIA EL COMPORTAMIENTO ─────────────────
  fingirOnLine=false;
  window.__t.corta('apagado'); salidas=0;
  await window.__t.pedir('https://x.supabase.co/rest/v1/boats');
  const conApagado=salidas;
  window.__t.corta('encendido'); salidas=0;
  try { await window.__t.pedir('https://x.supabase.co/rest/v1/boats'); } catch(e){}
  const conPrendido=salidas;
  chk('el interruptor CAMBIA el comportamiento con todo lo demás igual',
    conApagado===1 && conPrendido===0,'apagado '+conApagado+' · encendido '+conPrendido);

  // ─── 7 · `true` NO se usa para nada ──────────────────────────────────────
  //
  // Sólo se corta ante el negativo explícito. `navigator.onLine === true` en un
  // barco es mentira de rutina, así que no puede habilitar ni bloquear nada.
  chk('se compara contra false explícito, no con !onLine',
    /navigator\.onLine === false/.test(html) &&
    !/if \(sinRedCorta\(\) && !navigator\.onLine\)/.test(html));

  console.log('\n'+corridas+' corridas, '+fail+' fallos');
  process.exit(fail);
} catch(e){ console.log('FAIL  excepción: '+e.message); console.log(e.stack); process.exit(1); } })();
