// Hasta cuándo sirve un link de firma a distancia. UN solo lugar.
//
// ─── POR QUÉ (09/12) ───
//
// El vencimiento se guardaba en `waiver_signing_links.expires_at` al CREAR el
// link: fecha de la salida + 3 días. Dos problemas, encontrados mandando un mail
// real a la casilla de Fran:
//
//   · si la salida se reprograma más tarde, el link conserva el vencimiento de
//     la fecha VIEJA y puede morir antes del viaje — el huésped abre el mail,
//     o el staff abre el quiosco en el mostrador, y lee «este link venció»;
//   · se podía mandar un recordatorio de una salida que ya pasó, y el huésped
//     recibía un link muerto.
//
// El vencimiento es un dato DERIVADO de la fecha de la salida, así que no se
// guarda como verdad: se calcula al usarlo, desde la fecha ACTUAL. La columna
// `expires_at` se sigue escribiendo (el cliente la escribe al crear un link y
// no hace daño), pero la que decide es esta función. Medido antes: los 37 links
// de la base coincidían con `trip_date + 3` de su salida y ninguno estaba
// vencido con la salida por delante — esto previene, no repara.
//
// Tres días de gracia después de la salida: por si se firma tarde o el viaje se
// corre un día por el clima. Se cuenta hasta el FINAL de ese día en UTC, que es
// lo más generoso para cualquier zona horaria de los mercados del producto.

export const DIAS_DE_GRACIA_DEL_LINK = 3;

export function vencimientoDelLinkDeFirma(fechaSalida: string | null | undefined): Date | null {
  if (!fechaSalida || !/^\d{4}-\d{2}-\d{2}$/.test(fechaSalida)) return null;
  const d = new Date(fechaSalida + "T23:59:59Z");
  if (isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + DIAS_DE_GRACIA_DEL_LINK);
  return d;
}

// Sin fecha de salida no se puede afirmar que venció: el link sigue sirviendo.
export function linkDeFirmaVencido(fechaSalida: string | null | undefined, ahora = new Date()): boolean {
  const vence = vencimientoDelLinkDeFirma(fechaSalida);
  return !!vence && vence.getTime() < ahora.getTime();
}
