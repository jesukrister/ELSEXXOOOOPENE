/* ==========================================================
   Intranet Docente — permiso para el «Banco de materiales» (Google Apps Script)
   Los archivos que suben los profesores quedan en el Google Drive del colegio, no en la intranet. Este script, publicado
   con la cuenta de Google del colegio, le da a la intranet el permiso para guardarlos ahí.

   Qué permiso es: «drive.file», el más chico que tiene Google Drive. Sirve solo para los archivos que creó este mismo
   banco: la intranet nunca puede ver, cambiar ni borrar el resto del Drive. Cada permiso dura una hora.

   Cómo se publica: los pasos, con la clave ya puesta, están en la intranet, en «Administración del colegio» →
   «Materiales». Se hace una sola vez, en unos 5 minutos.
   ========================================================== */

// La pone sola la administración al copiar el código. Es secreta: no la compartas.
const CLAVE = "cambia-esta-clave";

function doPost(e) {
  let d = {};
  try { d = JSON.parse(e.postData.contents); } catch (err) { return salida({ ok: false, error: "datos" }); }
  if (!CLAVE || CLAVE === "cambia-esta-clave" || String(d.clave || "") !== CLAVE) return salida({ ok: false, error: "clave" });
  return salida({ ok: true, version: 1, permiso: ScriptApp.getOAuthToken() });
}

// Al abrir la dirección en el navegador: solo dice que está publicado (sin la clave no entrega nada)
function doGet() {
  return ContentService.createTextOutput("El script del Banco de materiales está publicado. Copia esta dirección (la que termina en /exec) y pégala en la intranet: «Administración del colegio» → «Materiales».");
}

// Ejecútala una vez antes de publicar: pide el permiso y revisa que todo esté bien. El resultado sale abajo, en el registro.
function probar() {
  if (!CLAVE || CLAVE === "cambia-esta-clave") throw new Error("Falta la clave: copia de nuevo el código con el botón «Copiar el código» de la intranet y pégalo completo.");
  let c;
  try { c = Drive.About.get({ fields: "user(emailAddress),storageQuota(limit,usage)" }); }
  catch (err) { throw new Error("Falta el manifiesto o el servicio «Drive API». Revisa el paso del archivo appsscript.json. Detalle: " + err.message); }
  const gb = function (n) { return (Number(n || 0) / 1073741824).toFixed(1).replace(".", ",") + " GB"; };
  const q = c.storageQuota || {};
  console.log("Todo bien. Los materiales quedarán en el Drive de " + c.user.emailAddress + " (usa " + gb(q.usage) + (q.limit ? " de " + gb(q.limit) : "") + "). Ahora publícalo: «Implementar» → «Nueva implementación».");
}

function salida(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
