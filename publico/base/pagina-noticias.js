/* Página pública de noticias: dibuja las que no traen su imagen ya armada (sin foto, en un colegio sin Google Drive
   conectado). El dibujo es el mismo de la intranet y la app (base/noticias.js). Sin esto, igual se lee el texto. */
(async function () {
  "use strict";
  const N = window.NOTICIAS, lienzos = [...document.querySelectorAll("canvas[data-n]")];
  if (!N || !lienzos.length) return;
  const [, col] = await Promise.all([N.cargarLetras(true), N.colegio(JSON.parse(document.body.dataset.colegio))]);
  // En el celular, la noticia abierta va a lo alto: así se lee lo que dice
  const angosta = matchMedia("(max-width: 640px)");
  const dibujar = () => lienzos.forEach((c) => {
    const alta = angosta.matches && !!c.closest(".pn-una");
    c.style.aspectRatio = alta ? "4 / 5" : "";
    N.mostrar(c, JSON.parse(c.dataset.n), col, alta ? "post" : "web");
  });
  dibujar();
  let reloj = 0, ancho = innerWidth;
  addEventListener("resize", () => { if (innerWidth === ancho) return; ancho = innerWidth; clearTimeout(reloj); reloj = setTimeout(dibujar, 150); });
})();
