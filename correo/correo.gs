/* ==========================================================
   Intranet Docente — script de correo (Google Apps Script)
   Envía los correos de todas las intranets instaladas: el código para entrar la primera vez (o al olvidar la
   contraseña), la invitación a los profesores y el aviso de faltas graves. Un solo script sirve para todos los colegios.

   Cómo publicarlo (una sola vez):
   1) Entra a https://script.google.com con la cuenta de Google que enviará los correos (ideal: una cuenta solo para
      esto, por ejemplo una cuenta tuya de Gmail, o una de Google Workspace si tienes).
   2) «Proyecto nuevo», borra lo que trae, pega este archivo completo y guárdalo.
   3) Cambia CLAVE (abajo) por una clave larga inventada, sin espacios. La misma va en Cloudflare como CORREO_CLAVE.
   4) «Implementar» → «Nueva implementación» → tipo «Aplicación web».
      - Ejecutar como: «Yo».
      - Quién tiene acceso: «Cualquier usuario».
      Autoriza los permisos que pide (enviar correo como tú).
   5) Copia la URL que termina en /exec: va en Cloudflare como CORREO_URL.
   Si cambias este archivo: «Implementar» → «Gestionar implementaciones» → editar → «Nueva versión».

   Límite de Google: una cuenta Gmail gratis envía hasta 100 correos al día; una de Google Workspace, 1.500.
   Los códigos solo se envían la primera vez y al olvidar la contraseña, así que alcanza para varios colegios.
   ========================================================== */

const CLAVE = "cambia-esta-clave";
// Nombre que aparece como remitente
const REMITENTE = "Intranet Docente";

function doPost(e) {
  let d = {};
  try { d = JSON.parse(e.postData.contents); } catch (err) { return salida("no"); }
  if (!CLAVE || CLAVE === "cambia-esta-clave" || d.clave !== CLAVE) return salida("no");
  const para = limpio(d.para, 160);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(para)) return salida("para");
  const colegio = limpio(d.colegio, 90);
  const nombre = colegio ? colegio + " · " + REMITENTE : REMITENTE;
  if (d.tipo === "codigo") {
    const codigo = String(d.codigo || "").replace(/\D/g, "").slice(0, 6);
    if (codigo.length !== 6) return salida("codigo");
    const saludo = limpio(d.nombre, 80) ? "Hola " + limpio(d.nombre, 80).split(" ")[0] + ":" : "Hola:";
    MailApp.sendEmail({
      to: para, name: nombre,
      subject: "Tu código para entrar: " + codigo,
      body: saludo + "\n\nTu código para entrar a la intranet docente" + (colegio ? " de " + colegio : "") + " es:\n\n" + codigo
        + "\n\nVence en 15 minutos. Si no lo pediste tú, no hagas nada: nadie puede entrar sin este código.\n\n" + (colegio || REMITENTE),
    });
    return salida("ok");
  }
  if (d.tipo === "mensaje") {
    const asunto = limpio(d.asunto, 150), cuerpo = String(d.cuerpo || "").slice(0, 6000);
    if (!asunto || !cuerpo) return salida("vacio");
    const responder = limpio(d.responder, 160);
    const opciones = { to: para, name: nombre, subject: asunto, body: cuerpo };
    if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(responder)) opciones.replyTo = responder;
    MailApp.sendEmail(opciones);
    return salida("ok");
  }
  return salida("tipo");
}

function limpio(v, n) { return String(v == null ? "" : v).replace(/[\r\n]+/g, " ").trim().slice(0, n); }
function salida(t) { return ContentService.createTextOutput(t); }
