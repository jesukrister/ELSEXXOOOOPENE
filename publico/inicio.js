/* Portada: el nombre, el logo y el color del colegio (de /config), y las noticias si el colegio tiene su página pública */
(function () {
  "use strict";
  fetch("/config", { cache: "no-store" }).then((r) => r.json()).then((c) => {
    if (c.nombre) { document.getElementById("inNombre").textContent = c.nombre; document.title = c.nombre; }
    if (c.logo) document.getElementById("inLogo").src = c.logo;
    if (c.modulos && c.modulos.noticias && c.modulos.webNoticias) document.getElementById("inNoticias").hidden = false;
    if (/^#[0-9a-f]{6}$/i.test(c.color || "")) document.documentElement.style.setProperty("--primario", c.color);
  }).catch(() => null);
})();
