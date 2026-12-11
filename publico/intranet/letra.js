/* Tamaño de la letra de la intranet docente: normal, grande o muy grande (botones «A» arriba a la derecha).
   Se recuerda en este equipo. Va en el <head> para que la página se abra ya con la letra elegida. */
(function () {
  "use strict";
  var CLAVE = "idoc-letra";
  var leer = function () { try { return localStorage.getItem(CLAVE); } catch (e) { return null; } };
  var aplicar = function (n) {
    if (n !== "2" && n !== "3") n = "1";
    document.documentElement.setAttribute("data-letra", n);
    var bs = document.querySelectorAll("[data-letra-a]");
    for (var i = 0; i < bs.length; i++) bs[i].setAttribute("aria-pressed", String(bs[i].getAttribute("data-letra-a") === n));
    return n;
  };
  aplicar(leer());
  document.addEventListener("DOMContentLoaded", function () { aplicar(leer()); });
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest ? e.target.closest("[data-letra-a]") : null;
    if (!b) return;
    var n = aplicar(b.getAttribute("data-letra-a"));
    try { localStorage.setItem(CLAVE, n); } catch (err) { /* sin almacenamiento: vale solo mientras esté abierta */ }
  });
})();
