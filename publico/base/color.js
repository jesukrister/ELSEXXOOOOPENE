/* ==========================================================
   El color del colegio, siempre legible
   Cada colegio elige su color y puede ser cualquiera. Con uno claro, como un amarillo, el texto blanco de un botón no se
   ve, y un enlace de ese color sobre blanco tampoco. Aquí salen, de ese color, los que usan la intranet, la app, la
   administración y la portada (COLOR.poner los deja en la página):

     --primario         el relleno de botones, pestañas y marcas: el color elegido
     --sobre-primario   lo que se escribe encima: blanco, o casi negro si el color es claro
     --primario-encima  el relleno al pasar el mouse
     --primario-texto   para escribir sobre blanco o sobre los grises de la página: enlaces, títulos, íconos y la pestaña activa
     --primario-oscuro  lo mismo, más fuerte
     --primario-linea   bordes, casillas y marcos de lo elegido
     --primario-suave   el fondo suave

   Con un color que ya se lee bien, los tres primeros usos son el mismo color. Las medidas son las de la norma WCAG AA:
   4,5 de contraste para el texto y 3 para líneas e íconos (lo prueba pruebas/color.test.mjs con miles de colores).
   ========================================================== */
(function () {
  "use strict";
  const BLANCO = "#ffffff", NEGRO = "#000000", TINTA = "#14161a", GRIS = "#eef0f3"; // GRIS: el fondo más oscuro donde va un enlace (la página es #f4f5f7)
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mezcla = (a, b, t) => "#" + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t).toString(16).padStart(2, "0")).join("");
  const luz = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const contraste = (a, b) => { const p = luz(a), q = luz(b); return (Math.max(p, q) + .05) / (Math.min(p, q) + .05); };
  // El mismo color, apenas más oscuro: lo justo para que se distinga de «fondo» lo que se pide
  const hasta = (c, fondo, minimo) => { let r = c; for (let t = .02; contraste(r, fondo) < minimo && t <= 1; t += .02) r = mezcla(c, NEGRO, t); return r; };
  const valido = (c) => /^#[0-9a-f]{6}$/i.test(c || "");
  function tonos(c) {
    // Un color claro se deja como es y lleva letra oscura (si es casi blanco, se oscurece un poco para que el botón se note
    // sobre la página). A uno al que le falta poco para leerse con letra blanca, se le oscurece ese poco.
    const claro = contraste(c, BLANCO) < 3, primario = hasta(c, BLANCO, claro ? 1.5 : 4.5), suave = mezcla(c, BLANCO, .92), texto = hasta(hasta(c, suave, 4.5), GRIS, 4.5), linea = hasta(c, GRIS, 3);
    return { primario, "sobre-primario": claro ? TINTA : BLANCO, "primario-encima": mezcla(primario, NEGRO, claro ? .1 : .22), "primario-texto": texto, "primario-oscuro": mezcla(texto, NEGRO, .22), "primario-linea": linea, "primario-suave": suave,
      secundario: texto, foco: `0 0 0 3px rgba(${rgb(linea).join(", ")}, .28)` };
  }
  function poner(c) {
    if (!valido(c)) return false;
    const t = tonos(c.toLowerCase()); for (const k in t) document.documentElement.style.setProperty("--" + k, t[k]);
    return true;
  }
  window.COLOR = { poner, tonos, contraste };
})();
