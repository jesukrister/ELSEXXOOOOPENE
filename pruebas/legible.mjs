// ¿Se lee? Revisa una página abierta: el contraste de cada texto visible con el fondo que tiene detrás (WCAG AA: 4,5; 3 si es
// letra grande o un ícono). Lo usan las pruebas del navegador en cada pantalla que fotografían. Con COLOR=#f2c200 delante, las
// mismas pruebas corren con un colegio de ese color; con CAPTURAS=carpeta/, las fotos quedan en otra parte.
import fs from "node:fs";
import vm from "node:vm";
export const COLOR = /^#[0-9a-f]{6}$/i.test(process.env.COLOR || "") ? process.env.COLOR.toLowerCase() : "#2d6a4f";
const ventana = {}; vm.runInNewContext(fs.readFileSync(new URL("../publico/base/color.js", import.meta.url), "utf8"), { window: ventana });
export const ESCRITO = ventana.COLOR.tonos(COLOR)["primario-texto"]; // el mismo color, como se usa para escribir (igual, salvo que sea claro)
export const CARPETA = process.env.CAPTURAS ? process.env.CAPTURAS.replace(/\/?$/, "/") : new URL("../capturas/", import.meta.url).pathname;
fs.mkdirSync(CARPETA, { recursive: true });

// El navegador de las pruebas trae los avisos bloqueados y no instala la app: que se vea lo mismo que en un celular recién estrenado
export const recienEstrenado = (ctx) => ctx.addInitScript(() => {
  if (!window.Notification || !window.ServiceWorkerContainer) return;
  Object.defineProperty(Notification, "permission", { get: () => "default" });
  Object.defineProperty(ServiceWorkerContainer.prototype, "ready", { get: () => Promise.resolve({ pushManager: { getSubscription: async () => null } }) });
});

export const ilegibles = (pagina) => pagina.evaluate(() => {
  const num = (s) => {
    let m = /^rgba?\(([^)]+)\)$/.exec(s); if (m) { const v = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v[3] === undefined ? 1 : v[3]]; }
    m = /^color\(srgb ([^)]+)\)$/.exec(s); if (m) { const v = m[1].split(/[\s/]+/).filter(Boolean).map(Number); return [v[0] * 255, v[1] * 255, v[2] * 255, v[3] === undefined ? 1 : v[3]]; }
    return null;
  };
  const sobre = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const luz = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const contraste = (a, b) => { const p = luz(a), q = luz(b); return (Math.max(p, q) + .05) / (Math.min(p, q) + .05); };
  const caja = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.bottom > 0 && r.right > 0 && r.left < innerWidth ? r : null; };
  // El fondo: lo que hay pintado detrás, juntando los que son transparentes. Si hay una imagen, no se puede saber (null)
  const fondo = (e) => {
    const capas = []; let op = 1;
    for (let n = e; n && n.nodeType === 1; n = n.parentElement) {
      const s = getComputedStyle(n); if (s.backgroundImage !== "none" && !/^(none|)$/.test(s.backgroundImage)) return null;
      const c = num(s.backgroundColor); if (c && c[3] > 0) { capas.push(c); if (c[3] === 1) break; }
    }
    return { color: capas.reverse().reduce((b, a) => sobre(a, b), [255, 255, 255, 1]), op };
  };
  const visible = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const s = getComputedStyle(n); if (s.display === "none" || s.visibility === "hidden" || +s.opacity === 0 || n.hidden) return false; if (n.matches(":disabled, [aria-disabled=true], [inert]")) return false; } return true; };
  const opacidad = (e) => { let o = 1; for (let n = e; n && n.nodeType === 1; n = n.parentElement) o *= +getComputedStyle(n).opacity; return o; };
  const quien = (e) => { const c = (typeof e.className === "string" ? e.className : e.getAttribute("class") || "").trim().split(/\s+/).filter(Boolean).join("."); return e.tagName.toLowerCase() + (c ? "." + c : ""); };
  const malos = new Map(), anotar = (e, texto, col, min, extra = "") => {
    const f = fondo(e); if (!f) return; const c = num(col); if (!c) return; c[3] *= opacidad(e); const r = contraste(sobre(c, f.color), f.color); if (r >= min - .02) return;
    const k = quien(e) + extra; if (!malos.has(k)) malos.set(k, `${r.toFixed(2)} de ${min} · ${k}${e.parentElement ? " (en " + quien(e.parentElement) + ")" : ""} · «${texto.trim().replace(/\s+/g, " ").slice(0, 40)}»`);
  };
  const paso = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = paso.nextNode(); n; n = paso.nextNode()) {
    const e = n.parentElement; if (!n.data.trim() || !e || /^(SCRIPT|STYLE|NOSCRIPT|TITLE|OPTION)$/.test(e.tagName) || !caja(e) || !visible(e)) continue;
    const g = document.createRange(); g.selectNodeContents(n); const q = g.getBoundingClientRect(); if (q.width < 2 || q.height < 2) continue;
    const s = getComputedStyle(e); if (/rect\(0px/.test(s.clip) || s.clipPath === "inset(50%)") continue;
    const px = parseFloat(s.fontSize), grande = px >= 24 || (px >= 18.66 && +s.fontWeight >= 700); anotar(e, n.data, e.closest("svg") ? s.fill : s.color, grande ? 3 : 4.5);
  }
  for (const e of document.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=color]):not([type=range]), textarea, select")) { if (!caja(e) || !visible(e)) continue; const s = getComputedStyle(e); if (e.value) anotar(e, String(e.value), s.color, 4.5, "[valor]"); else if (e.placeholder) anotar(e, e.placeholder, getComputedStyle(e, "::placeholder").color, 4.5, "[ejemplo]"); }
  for (const e of document.querySelectorAll("svg")) { if (!caja(e) || !visible(e)) continue; const s = getComputedStyle(e); if (s.stroke !== "none" || s.fill !== "none") anotar(e, e.closest("button, a, label, li, h2") ? e.closest("button, a, label, li, h2").textContent : "ícono", s.stroke !== "none" ? s.stroke : s.fill, 3, "[ícono]"); }
  return [...malos.values()];
});

// Junta lo que no se lee de todas las pantallas; al final, una sola prueba lo dice
export function revisor() {
  const vistos = new Map();
  return {
    async mirar(pagina, nombre) { for (const m of await ilegibles(pagina)) { const k = m.replace(/^[\d.]+ /, "").replace(/ · «.*$/, ""); if (!vistos.has(k)) vistos.set(k, `${nombre}: ${m}`); } },
    probar(prueba) { const l = [...vistos.values()].sort(); l.forEach((x) => console.log("      " + x)); prueba("todo el texto de las pantallas se lee sobre su fondo" + (COLOR === "#2d6a4f" ? "" : ` (colegio ${COLOR})`), !l.length, l.length); },
  };
}
