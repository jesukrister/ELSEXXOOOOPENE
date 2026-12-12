/* Portada: el nombre, el logo y el color del colegio (de /config) */
(function () {
  "use strict";
  fetch("/config", { cache: "no-store" }).then((r) => r.json()).then((c) => {
    if (c.nombre) { document.getElementById("inNombre").textContent = c.nombre; document.title = c.nombre; }
    if (c.logo) document.getElementById("inLogo").src = c.logo;
    if (/^#[0-9a-f]{6}$/i.test(c.color || "")) document.documentElement.style.setProperty("--primario", c.color);
  }).catch(() => null);
})();
