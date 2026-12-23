// El color del colegio, siempre legible: miles de colores, de a uno, contra la norma WCAG AA.   node pruebas/color.test.mjs
import fs from "node:fs"; import vm from "node:vm";
import { prueba, resumen } from "./arnes.mjs";
const puestos = {}, ventana = {}, documento = { documentElement: { style: { setProperty: (k, v) => { puestos[k] = v; } } } };
vm.runInNewContext(fs.readFileSync(new URL("../publico/base/color.js", import.meta.url), "utf8"), { window: ventana, document: documento });
const { tonos, contraste, poner } = ventana.COLOR, GRISES = ["#ffffff", "#f4f5f7", "#f2f4f7", "#eef0f3"], mal = { boton: [], encima: [], texto: [], suave: [], gris: [], oscuro: [], linea: [], seNota: [], igual: [] };
const hex = (n) => "#" + n.toString(16).padStart(6, "0"), pasos = [0, 17, 34, 51, 68, 85, 102, 119, 136, 153, 170, 187, 204, 221, 238, 255]; let n = 0;
const mezcla = (h, con, p) => "#" + [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).map((v) => Math.round(v + (con - v) * p).toString(16).padStart(2, "0")).join("");
for (const r of pasos) for (const g of pasos) for (const b of pasos) {
  const c = hex(r * 65536 + g * 256 + b), t = tonos(c); n++;
  if (contraste(t.primario, t["sobre-primario"]) < 4.5) mal.boton.push(c);
  if (contraste(t["primario-encima"], t["sobre-primario"]) < 4.5) mal.encima.push(c);
  if (contraste(t["primario-texto"], "#ffffff") < 4.5) mal.texto.push(c);
  if (contraste(t["primario-texto"], t["primario-suave"]) < 4.5) mal.suave.push(c);
  if (contraste(t["primario-oscuro"], t["primario-suave"]) < contraste(t["primario-texto"], t["primario-suave"])) mal.oscuro.push(c);
  if (GRISES.some((g) => contraste(t["primario-texto"], g) < 4.5)) mal.gris.push(c);
  if (GRISES.some((g) => contraste(t["primario-linea"], g) < 3)) mal.linea.push(c);
  if (contraste(t.primario, "#ffffff") < 1.49) mal.seNota.push(c);
  // Con un color que ya se lee, todo queda como siempre
  if (contraste(c, t["primario-suave"]) >= 4.5 && contraste(c, "#eef0f3") >= 4.5 && (t.primario !== c || t["primario-texto"] !== c || t["primario-linea"] !== c || t["sobre-primario"] !== "#ffffff" || t["primario-oscuro"] !== mezcla(c, 0, .22) || t["primario-encima"] !== mezcla(c, 0, .22) || t["primario-suave"] !== mezcla(c, 255, .92))) mal.igual.push(c);
}
console.log(`${n} colores`);
for (const [k, q] of Object.entries({ boton: "el texto de los botones se lee", encima: "…también con el mouse encima", texto: "los enlaces y títulos se leen sobre blanco", suave: "…y sobre el fondo suave", gris: "…y sobre los grises de la página", oscuro: "el tono fuerte se lee aún más", linea: "los bordes de lo elegido se distinguen", seNota: "un botón casi blanco igual se nota sobre la página", igual: "con un color que ya se leía, no cambia nada" })) prueba(q, !mal[k].length, mal[k].slice(0, 12));
prueba("un amarillo sigue siendo amarillo, con letra oscura", tonos("#f2c200").primario === "#f2c200" && tonos("#f2c200")["sobre-primario"] === "#14161a");
prueba("un azul al que le falta poco se oscurece apenas y sigue con letra blanca", tonos("#2f80ed")["sobre-primario"] === "#ffffff" && contraste(tonos("#2f80ed").primario, "#2f80ed") < 1.35, tonos("#2f80ed"));
prueba("COLOR.poner deja los colores en la página", poner("#F2C200") === true && puestos["--primario"] === "#f2c200" && puestos["--sobre-primario"] === "#14161a" && /^0 0 0 3px rgba\(/.test(puestos["--foco"]));
prueba("sin un color válido no toca nada", poner("") === false && poner("rojo") === false && poner(undefined) === false && poner("#12345") === false);
resumen();
