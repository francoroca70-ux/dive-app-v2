// Con señal pero sin datos, una lectura tiene plazo.
//
//   node _tests/lectura-con-plazo.test.js
//
// POR QUÉ EXISTE: en un barco el teléfono suele decir que hay red
// (`navigator.onLine === true`) con una raya de señal que no pasa datos. Ahí el
// corte de `SIN_RED_CORTA` no actúa, el pedido sale y queda colgado: unos 56 s
// por lectura, contando los reintentos de `supabase-js`.
//
// Corre la librería VENDORIZADA de verdad, por lo mismo que
// `sin-red-no-espera.test.js`: lo que se afirma es cómo se porta ella cuando
// nuestro `fetch` corta, y un doble de mentira no reintenta.
//
// La red de mentira de este archivo QUEDA COLGADA: no contesta nunca, salvo que
// la cancelen. Es el caso que el plazo viene a resolver. Los tiempos se achican
// (plazo de 200 ms, pausa de 400 ms) para que el test no tarde lo que tarda la
// realidad. La regla es la misma.
const fs=require('fs'); const path=require('path'); const {JSDOM}=require('./jsdom');
const P=path.join(__dirname,'..','index.html');
const html=fs.readFileSync(P,'utf8');
const vendorSrc=(html.match(/<script[^>]*src="(assets\/vendor\/supabase-js-[^"]+)"/)||[])[1];
const vendor=fs.readFileSync(path.join(__dirname,'..',vendorSrc),'utf8');

const dom=new JSDOM(html,{runScripts:'outside-only',url:'https://www.sevenseasops.com/'});
const {window}=dom;

// modo: 'colgada' (nunca contesta, salvo cancelada) | 'sana' (contesta ya)
let salidas=0, modo='sana';
function respuestaSana(){
  const h=new Map([['content-type','application/json']]);
  return { ok:true, status:200, statusText:'OK',
    headers:{ get:(k)=>h.get(String(k).toLowerCase())||null, forEach:(f)=>h.forEach(f) },
    text:async()=>'[]', json:async()=>[] };
}
window.fetch=(input,init)=>{ salidas++;
  if(modo==='sana') return Promise.resolve(respuestaSana());
  return new Promise((res,rej)=>{
    const s=init&&init.signal;
    if(s){ if(s.aborted) return rej(new window.DOMException('aborted','AbortError'));
      s.addEventListener('abort',()=>rej(new window.DOMException('aborted','AbortError'))); }
  }); };

Object.defineProperty(window.navigator,'onLine',{ get:()=>true, configurable:true });
window.Paddle={Environment:{set(){}},Initialize(){},Checkout:{open(){}}};
window.Chart=function(){};

let boot=null;
try { window.eval(vendor); } catch(e){ boot=e; }
const scripts=[...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const main=scripts.find(s=>s.includes('[Seven Seas] build'));
const hook=main+"\n;window.__t={sb:()=>sb,"+
  "plazo:(v)=>{LECTURA_CON_PLAZO=v;},prendido:()=>lecturaConPlazo(),"+
  "tiempos:(p,q)=>{PLAZO_DE_LECTURA_MS=p;PAUSA_TRAS_RED_MUERTA_MS=q;},"+
  "muertaHasta:()=>redMuertaHasta,revivir:()=>{redMuertaHasta=0;},"+
  "pareceRed:(e)=>pareceFalloDeRed(e)};";
if(!boot){ try{ window.eval(hook); }catch(e){ boot=e; } }

let fail=0, corridas=0;
function chk(n,ok,x){corridas++;console.log((ok?'PASS  ':'FAIL  ')+n+(x?'  '+x:''));if(!ok)fail=1;}
chk('arranca con la librería verdadera, sin excepción',!boot,boot?String(boot).slice(0,200):'');

const dormir=(ms)=>new Promise(r=>setTimeout(r,ms));
// Una consulta que puede no volver nunca: se mide contra un tope propio.
async function medir(fn,tope){
  const t0=Date.now();
  const r=await Promise.race([fn(), dormir(tope).then(()=>'SIN_RESPUESTA')]);
  return { r, ms:Date.now()-t0 };
}

(async()=>{ try {
  const sb=window.__t.sb();

  // ─── 1 · Es UN interruptor, y empieza apagado ────────────────────────────
  const apariciones=(html.match(/LECTURA_CON_PLAZO/g)||[]).length;
  chk('LECTURA_CON_PLAZO aparece exactamente dos veces',apariciones===2,apariciones+' veces');
  // Prendido por Fran el 01/12. Si alguien lo cambia, que sea a propósito y que
  // este test lo diga: la posición de un interruptor en producción no se mueve
  // como efecto colateral de otro commit.
  chk('en producción está PRENDIDO (decidido por Fran el 01/12)',
    /let LECTURA_CON_PLAZO = 'encendido';/.test(html));
  chk('los plazos reales son 10 s y 30 s',
    /let PLAZO_DE_LECTURA_MS = 10000;/.test(html) && /let PAUSA_TRAS_RED_MUERTA_MS = 30000;/.test(html));

  window.__t.tiempos(200,400);

  // ─── 2 · APAGADO: con la red colgada, la lectura no vuelve ───────────────
  window.__t.plazo('apagado'); modo='colgada'; salidas=0;
  const apag=await medir(()=>sb.from('boats').select('id'),700);
  chk('apagado: la lectura colgada sigue colgada a los 700 ms',apag.r==='SIN_RESPUESTA',apag.ms+' ms');

  // ─── 3 · ENCENDIDO: vuelve al vencer el plazo, sin reintentar ────────────
  window.__t.plazo('encendido'); window.__t.revivir(); salidas=0;
  const lec=await medir(()=>sb.from('boats').select('id'),2000);
  chk('encendido: la lectura vuelve al vencer el plazo',lec.r!=='SIN_RESPUESTA' && lec.ms>=180 && lec.ms<600,lec.ms+' ms');
  chk('encendido: salió UNA vez (la librería no reintentó)',salidas===1,salidas+' salidas');
  chk('trae error, no un vacío que miente',lec.r && !!lec.r.error && lec.r.data===null);
  chk('el error no trae code, así que se clasifica como red',
    lec.r && lec.r.error && !lec.r.error.code && window.__t.pareceRed(lec.r.error)===true);

  // ─── 4 · Después de un plazo vencido, la red está muerta un rato ─────────
  chk('el plazo vencido marca la red como muerta',window.__t.muertaHasta()>Date.now());
  salidas=0;
  const tres=await medir(async()=>{ for(const t of ['staff','trips','gear']) await sb.from(t).select('id'); },2000);
  chk('con la red muerta, tres lecturas vuelven al instante',tres.ms<100,tres.ms+' ms');
  chk('con la red muerta, ninguna sale',salidas===0,salidas+' salidas');

  // ─── 5 · Pasada la pausa, se vuelve a probar ─────────────────────────────
  await dormir(450);
  modo='sana'; salidas=0;
  const vuelta=await medir(()=>sb.from('boats').select('id'),2000);
  chk('pasada la pausa, la lectura vuelve a salir',salidas===1,salidas+' salidas');
  chk('y si contesta, trae los datos',vuelta.r && !vuelta.r.error && Array.isArray(vuelta.r.data));
  chk('una lectura que contesta revive la red',window.__t.muertaHasta()===0);

  // ─── 6 · El aviso de que volvió la red también la revive ─────────────────
  modo='colgada';
  await medir(()=>sb.from('boats').select('id'),2000);
  chk('(preparación) la red quedó muerta otra vez',window.__t.muertaHasta()>Date.now());
  window.dispatchEvent(new window.Event('online'));
  chk('el evento `online` revive la red',window.__t.muertaHasta()===0);

  // ─── 7 · Una lectura sana NO se corta ────────────────────────────────────
  modo='sana'; salidas=0;
  const sana=await medir(()=>sb.from('boats').select('id'),2000);
  chk('encendido y con red sana: la lectura trae datos',sana.r && !sana.r.error && Array.isArray(sana.r.data));
  await dormir(260);
  chk('y no deja la red marcada como muerta después del plazo',window.__t.muertaHasta()===0);

  // ─── 8 · Una ESCRITURA no tiene plazo ────────────────────────────────────
  //
  // Cancelar una escritura a mitad de camino puede dejarla hecha en el
  // servidor; reintentarla desde la cola la duplicaría.
  modo='colgada'; window.__t.revivir(); salidas=0;
  const esc=await medir(()=>sb.from('boats').update({name:'x'}).eq('id','0'),700);
  chk('una escritura colgada NO se corta por el plazo',esc.r==='SIN_RESPUESTA',esc.ms+' ms');
  chk('y no marca la red como muerta',window.__t.muertaHasta()===0);

  // ─── 9 · Una cancelación de quien llamó se respeta ───────────────────────
  const ctl=new window.AbortController();
  const p=medir(()=>sb.from('boats').select('id').abortSignal(ctl.signal),2000);
  setTimeout(()=>ctl.abort(),30);
  const can=await p;
  chk('si quien llamó cancela, vuelve enseguida',can.r!=='SIN_RESPUESTA' && can.ms<150,can.ms+' ms');
  chk('y una cancelación propia no marca la red como muerta',window.__t.muertaHasta()===0);

  // ─── 10 · CAMBIAR EL INTERRUPTOR CAMBIA EL COMPORTAMIENTO ────────────────
  window.__t.plazo('apagado'); window.__t.revivir();
  const a=await medir(()=>sb.from('boats').select('id'),700);
  window.__t.plazo('encendido'); window.__t.revivir();
  const b=await medir(()=>sb.from('boats').select('id'),700);
  chk('el interruptor CAMBIA el comportamiento con todo lo demás igual',
    a.r==='SIN_RESPUESTA' && b.r!=='SIN_RESPUESTA','apagado '+(a.r==='SIN_RESPUESTA'?'colgada':'volvió')+' · encendido '+(b.r==='SIN_RESPUESTA'?'colgada':'volvió'));

  console.log('\n'+corridas+' corridas, '+fail+' fallos');
  process.exit(fail);
} catch(e){ console.log('FAIL  excepción: '+e.message); console.log(e.stack); process.exit(1); } })();
