// Google de mentira para el «Banco de materiales»: el script del colegio (publico/admin/drive.gs) y la parte de la API de
// Google Drive que usa el servidor. Lo usan las pruebas (en memoria) y la demo (scripts/local.mjs, en una carpeta).
// Se comporta como el de verdad en lo que importa: permisos que vencen (401), archivos que no son de este script (404),
// papelera (una carpeta botada arrastra lo que tiene adentro), Drive lleno, subidas en dos pasos y descargas por partes.
import fs from "node:fs";
import path from "node:path";

const API = "https://www.googleapis.com/drive/v3", SUBIR = "https://www.googleapis.com/upload/drive/v3/files", CARPETA = "application/vnd.google-apps.folder";
const json = (o, estado = 200, h = {}) => new Response(JSON.stringify(o), { status: estado, headers: { "Content-Type": "application/json; charset=UTF-8", ...h } });
const falla = (code, reason, message, mas = {}) => json({ error: { code, message, errors: [{ message, domain: "global", reason }], ...mas } }, code);
const aBytes = async (b) => (b == null ? new Uint8Array(0) : typeof b === "string" ? new TextEncoder().encode(b) : new Uint8Array(await new Response(b).arrayBuffer()));

export function crearDrive({ url = "https://script.google.com/macros/s/AKfycbDePrueba000/exec", clave = "", cuenta = "intranet@colegio-ejemplo.test", carpeta = "" } = {}) {
  const g = {
    url, clave, cuenta, archivos: new Map(), sesiones: new Map(), permisos: new Set(), llamadas: [], n: 0,
    // Para probar fallas: lleno (sin espacio), corta (se corta la subida), script (función que responde en vez del script),
    // proxima (una respuesta de error para la siguiente llamada a la API), quietos (las llamadas a la API que se dejan pasar)
    lleno: false, corta: false, script: null, proxima: null, caida: false,
    vencer() { g.permisos.clear(); },
    bytesDe: (id) => (carpeta ? fs.readFileSync(path.join(carpeta, id)) : g.archivos.get(id).bytes),
    botado: (id) => { for (let a = g.archivos.get(id); a; a = g.archivos.get((a.parents || [])[0])) if (a.trashed) return true; return false; },
    // La ruta en Drive, para mirar cómo quedó ordenado: «Banco de materiales/Matemática/Guía - Ana Pérez.pdf»
    ruta: (id) => { const l = []; for (let a = g.archivos.get(id); a; a = g.archivos.get((a.parents || [])[0])) l.unshift(a.name); return l.join("/"); },
    vivos: () => [...g.archivos.values()].filter((a) => !g.botado(a.id)).map((a) => g.ruta(a.id)).sort(),
  };
  const indice = carpeta && path.join(carpeta, "indice.json");
  if (carpeta) {
    fs.mkdirSync(carpeta, { recursive: true });
    try { const j = JSON.parse(fs.readFileSync(indice, "utf8")); g.n = j.n; j.archivos.forEach((a) => g.archivos.set(a.id, a)); } catch (e) { /* primera vez */ }
  }
  const guardar = () => { if (carpeta) fs.writeFileSync(indice, JSON.stringify({ n: g.n, archivos: [...g.archivos.values()] })); };
  const crear = (m, bytes) => {
    const id = `drv${++g.n}${Math.random().toString(36).slice(2, 8)}`, a = { id, name: m.name, mimeType: m.mimeType || "application/octet-stream", description: m.description || "", parents: m.parents && m.parents.length ? m.parents : ["raiz"], trashed: false, size: bytes ? bytes.length : undefined };
    g.archivos.set(id, a);
    if (bytes) { if (carpeta) fs.writeFileSync(path.join(carpeta, id), bytes); else a.bytes = bytes; }
    guardar();
    return a;
  };
  const ver = (a) => ({ kind: "drive#file", id: a.id, name: a.name, mimeType: a.mimeType, parents: a.parents, trashed: g.botado(a.id), ...(a.size != null ? { size: String(a.size) } : {}), webViewLink: a.mimeType === CARPETA ? `https://drive.google.com/drive/folders/${a.id}` : `https://drive.google.com/file/d/${a.id}/view` });

  g.atiende = (u) => u === g.url || u.startsWith("https://www.googleapis.com/");
  g.fetch = async (u, o = {}) => {
    const metodo = (o.method || "GET").toUpperCase(), h = new Headers(o.headers || {}), url2 = new URL(u), p = url2.pathname;
    g.llamadas.push(`${metodo} ${u === g.url ? "script" : p.replace("/drive/v3", "").replace("/upload", "subir")}${h.get("Range") ? " " + h.get("Range") : ""}`);
    if (g.caida) throw new TypeError("fetch failed");
    if (u === g.url) {
      if (g.script) return g.script(o);
      let d = {}; try { d = JSON.parse(o.body); } catch (e) { return json({ ok: false, error: "datos" }); }
      if (g.clave !== null && (!g.clave || d.clave !== g.clave)) return json({ ok: false, error: "clave" });
      const permiso = `ya29.prueba-${++g.n}${Math.random().toString(36).slice(2, 12)}`; g.permisos.add(permiso);
      return json({ ok: true, version: 1, permiso });
    }
    // Segundo paso de una subida: la dirección misma lleva el permiso
    if (metodo === "PUT" && url2.searchParams.get("upload_id")) {
      const s = g.sesiones.get(url2.searchParams.get("upload_id"));
      if (!s) return falla(404, "notFound", "Upload session not found");
      const b = await aBytes(o.body);
      if (g.corta) throw new TypeError("network connection lost");
      if (s.largo && b.length !== s.largo) return falla(400, "badRequest", "Size mismatch");
      g.sesiones.delete(url2.searchParams.get("upload_id"));
      const a = crear(s.meta, b);
      return json({ id: a.id, size: String(a.size) });
    }
    if (!g.permisos.has((h.get("Authorization") || "").replace("Bearer ", ""))) return falla(401, "authError", "Invalid Credentials");
    if (g.proxima) { const r = g.proxima; g.proxima = null; return falla(...r); }
    if (`https://www.googleapis.com${p}` === SUBIR && metodo === "POST") {
      if (g.lleno) return falla(403, "storageQuotaExceeded", "The user's Drive storage quota has been exceeded.");
      const id = `sub${++g.n}${Math.random().toString(36).slice(2, 12)}`; g.sesiones.set(id, { meta: JSON.parse(o.body), largo: +h.get("X-Upload-Content-Length") || 0 });
      return new Response("", { status: 200, headers: { Location: `${SUBIR}?uploadType=resumable&upload_id=${id}` } });
    }
    if (p === "/drive/v3/about") return json({ user: { emailAddress: g.cuenta }, storageQuota: { limit: String(15 * 2 ** 30), usage: String([...g.archivos.values()].reduce((s, a) => s + (a.size || 0), 0)) } });
    if (p === "/drive/v3/files" && metodo === "POST") return json(ver(crear(JSON.parse(o.body))));
    const m = /^\/drive\/v3\/files\/([^/]+)$/.exec(p), a = m && g.archivos.get(decodeURIComponent(m[1]));
    if (!a) return falla(404, "notFound", `File not found: ${m ? m[1] : p}.`);
    if (metodo === "PATCH") {
      Object.assign(a, JSON.parse(o.body));
      const quita = (url2.searchParams.get("removeParents") || "").split(","), pone = url2.searchParams.get("addParents");
      a.parents = [...a.parents.filter((x) => !quita.includes(x)), ...(pone ? [pone] : [])];
      guardar();
      return json(ver(a));
    }
    if (url2.searchParams.get("alt") !== "media") return json(ver(a));
    const b = g.bytesDe(a.id), r = /^bytes=(\d*)-(\d*)$/.exec(h.get("Range") || "");
    if (!r) return new Response(b, { headers: { "Content-Type": a.mimeType, "Content-Length": String(b.length) } });
    const desde = r[1] ? +r[1] : b.length - +r[2], hasta = r[1] && r[2] ? Math.min(+r[2], b.length - 1) : b.length - 1;
    return new Response(b.subarray(desde, hasta + 1), { status: 206, headers: { "Content-Type": a.mimeType, "Content-Length": String(hasta - desde + 1), "Content-Range": `bytes ${desde}-${hasta}/${b.length}` } });
  };
  return g;
}

/* ---------- Archivos inventados, chicos pero de verdad ---------- */
// Un PDF de una página con un título y unas líneas de texto (se abre en cualquier lector)
export function pdfDePrueba(titulo, lineas = [], relleno = 0) {
  const t = (s) => String(s).normalize("NFC").replace(/[^\x20-\x7e\xa0-\xff]/g, "?").replace(/([\\()])/g, "\\$1");
  const dibujo = `BT /F2 20 Tf 60 770 Td (${t(titulo)}) Tj ET\n` + lineas.map((l, i) => `BT /F1 12 Tf 60 ${735 - i * 20} Td (${t(l)}) Tj ET`).join("\n");
  const obj = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>",
    `<< /Length ${dibujo.length} >>\nstream\n${dibujo}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"];
  let s = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n" + (relleno ? "%" + "x".repeat(relleno) + "\n" : ""); const pos = [];
  obj.forEach((o, i) => { pos.push(s.length); s += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = s.length;
  s += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${pos.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${obj.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(s, "latin1");
}
// Una foto JPG de un punto, con relleno al final (los visores no lo miran). «antes»: algo que venga al principio, como los datos de un celular
export function jpgDePrueba(relleno = 0, antes = "") {
  const b = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64"), a = Buffer.from(antes, "latin1");
  return Buffer.concat([b.subarray(0, 2), ...(a.length ? [Buffer.from([0xff, 0xe1, (a.length + 2) >> 8, (a.length + 2) & 255]), a] : []), b.subarray(2), Buffer.alloc(relleno, 7)]);
}
// Un ZIP con un solo archivo adentro: así empiezan de verdad los .docx, .pptx, .xlsx y los de OpenDocument
export function zipDePrueba(nombre = "[Content_Types].xml", texto = "<Types/>") {
  const n = Buffer.from(nombre), d = Buffer.from(texto);
  let c = ~0; for (const b of d) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } c = ~c >>> 0;
  const cab = (firma, extra) => { const b = Buffer.alloc(extra ? 46 : 30); b.writeUInt32LE(firma, 0); const o = extra ? 2 : 0; b.writeUInt16LE(20, 4); if (extra) b.writeUInt16LE(20, 6); b.writeUInt32LE(c, 14 + o); b.writeUInt32LE(d.length, 18 + o); b.writeUInt32LE(d.length, 22 + o); b.writeUInt16LE(n.length, 26 + o); return b; };
  const local = Buffer.concat([cab(0x04034b50), n, d]), central = Buffer.concat([cab(0x02014b50, true), n]), fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(1, 8); fin.writeUInt16LE(1, 10); fin.writeUInt32LE(central.length, 12); fin.writeUInt32LE(local.length, 16);
  return Buffer.concat([local, central, fin]);
}
