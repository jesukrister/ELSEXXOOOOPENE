/* App del colegio: permite instalarla y recibir avisos. No guarda páginas: todo se pide en línea (los datos del
   estudiante los guarda la app), y sin internet muestra un aviso en vez de la página de error del navegador.
   Las notificaciones llegan sin texto: al recibir una, se le pide al servidor lo que debe decir (/push/mensajes). */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sin conexión</title>' +
    '<body style="font:17px/1.5 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#f4f5f7;color:#151821;text-align:center;padding:1.5rem">' +
    '<div><h1 style="font-size:1.3rem">Sin conexión</h1><p>Revisa tu internet y vuelve a abrir la app.</p>' +
    '<button onclick="location.reload()" style="font:inherit;font-weight:600;border:0;border-radius:12px;padding:.8rem 1.4rem;background:#22577a;color:#fff">Reintentar</button></div>',
    { headers: { "Content-Type": "text/html; charset=utf-8" } })));
});

const conLimite = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("tiempo")), ms))]);
self.addEventListener("push", (e) => {
  e.waitUntil((async () => {
    let mensajes = [];
    try {
      const sub = await self.registration.pushManager.getSubscription();
      if (sub) {
        const r = await conLimite(fetch("/push/mensajes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) }), 6000);
        if (r.ok) mensajes = (await r.json()).mensajes || [];
      }
    } catch (err) { /* sin conexión: aviso genérico */ }
    if (!mensajes.length) mensajes = [{ titulo: "Novedades del colegio", cuerpo: "Abre la app para verlas.", url: "/app/" }];
    // Hasta 3 notificaciones; si hay más, la última dice cuántas quedan
    const extra = mensajes.length - 3;
    const lista = extra > 0 ? [...mensajes.slice(0, 2), { titulo: `${extra + 1} novedades más`, cuerpo: "Ábrelas en la app del colegio.", url: "/app/" }] : mensajes;
    await Promise.all(lista.map((m, i) => self.registration.showNotification(m.titulo || "Colegio", {
      body: m.cuerpo || "", icon: "/icono/192.png", badge: "/icono/192.png", tag: "app-" + Date.now() + "-" + i, data: { url: m.url || "/app/" },
    })));
  })());
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const destino = new URL((e.notification.data && e.notification.data.url) || "/app/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((ws) => {
    const w = ws.find((x) => x.url.startsWith(self.location.origin + "/app/"));
    return w ? w.focus().then(() => w.navigate(destino)) : self.clients.openWindow(destino);
  }));
});
