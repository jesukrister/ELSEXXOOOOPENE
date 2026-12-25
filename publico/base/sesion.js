/* La sesión corta: la del PIN o la de un computador que usan varias personas. La comparten la intranet y la administración. Vive solo
   en esta pestaña (nunca en el equipo), dura 12 horas y se cierra sola a los 30 minutos sin tocar nada: si alguien se va y deja
   la página abierta, el siguiente no alcanza a verla. */
window.SESION_CORTA = (() => {
  "use strict";
  const LLAVE = "idoc-intranet-corta", USO = "idoc-intranet-uso", SIN_USO = 30 * 60e3;
  const leer = (k) => { try { return sessionStorage.getItem(k); } catch (e) { return null; } };
  const poner = (k, v) => { try { if (v) sessionStorage.setItem(k, v); else sessionStorage.removeItem(k); } catch (e) { /* sin almacenamiento */ } };
  let anotado = 0;
  const usar = () => { const t = Date.now(); if (t - anotado > 10e3 && leer(LLAVE)) { anotado = t; poner(USO, String(t)); } };
  // Con lo de CorrigeYa abierto (va en un recuadro aparte) no se ven los clics, pero sí que el recuadro está en uso
  const enRecuadro = () => document.visibilityState === "visible" && document.hasFocus() && !!document.activeElement && document.activeElement.tagName === "IFRAME";
  const dormida = () => { const t = +leer(USO) || 0; return !!leer(LLAVE) && t > 0 && Date.now() - t > SIN_USO; };
  const alDormir = [];
  function revisar() {
    if (enRecuadro()) usar();
    if (dormida()) alDormir.forEach((f) => f());
  }
  ["pointerdown", "keydown", "wheel", "touchstart"].forEach((e) => window.addEventListener(e, () => { if (dormida()) revisar(); else usar(); }, { passive: true, capture: true }));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") revisar(); });
  setInterval(revisar, 20e3);
  return {
    // La que está vigente (una que pasó 30 minutos sin uso ya no vale, aunque se vuelva a abrir la pestaña)
    leer: () => { if (dormida()) { poner(LLAVE, null); poner(USO, null); } return leer(LLAVE); },
    guardar: (v) => { poner(LLAVE, v); anotado = 0; if (v) usar(); else poner(USO, null); },
    alDormir: (f) => alDormir.push(f),
  };
})();
