# Intranet Docente y App del colegio

Una intranet para profesores y una app para familias y directivos, que se instalan juntas y por separado en cada colegio. Cada colegio tiene su propio servidor y su propia base de datos en tu cuenta de Cloudflare. Así los datos de un colegio nunca se mezclan con los de otro. Cuando mejoras el código, se actualizan todos de una vez.

**Qué trae (versión 1):**
- Notas por curso y asignatura. Se pueden cargar desde Excel. Incluye notas de proceso y de producto con su peso, trabajos en dos partes, primer y segundo semestre, «Todo el año», «Pasar al libro de clases» y la recuperación de evaluaciones borradas.
- Estudiantes con apoyo (PIE, PACI, evaluación diferenciada), sin diagnósticos.
- Orden de la sala, orden de la lista y profesor/a jefe.
- Anotaciones con el reglamento de cada colegio. Las faltas graves se avisan por correo.
- Registro de entrevistas, agenda de pruebas y guardado automático en el equipo.
- PIN por equipo y copias de seguridad automáticas (antes de cada cambio y todas las noches).
- Código al correo cuando la administración o la dirección entra en un equipo nuevo (opcional para todos los profesores), y un modo para computadores compartidos. La seguridad completa está en [docs/seguridad.md](docs/seguridad.md), lista para mostrársela a un colegio.
- **Pruebas y hojas de respuestas** (módulo «pruebas», encendido de partida): CorrigeYa integrado como parte de la intranet, con su menú (Mis pruebas, Crear prueba, Corregir con la cámara, Resultados por curso, Ayuda), los colores, la letra y los títulos del colegio. Cada profe arma pruebas y guías con el membrete del colegio, imprime las hojas de respuestas y las corrige con la cámara. Sus cursos (uno por asignatura) y las listas con N° de lista y PIE llegan solos desde la intranet, sin RUT. Las pruebas y sus notas quedan en el computador de cada profe (no en el servidor del colegio), con respaldo descargable; en un computador compartido, cada profe tiene las suyas aparte.
- **Banco de materiales** (módulo «materiales», apagado de partida): los profesores suben las guías, lecturas y presentaciones que hacen (PDF, Word, PowerPoint, Excel, OpenDocument, JPG o PNG de hasta 20 MB) o comparten un enlace, y todos pueden buscarlas, filtrarlas y descargarlas. Con «Solo para profesores» se guardan pautas y solucionarios. UTP y dirección ven todo lo subido y cuánto lleva cada profesor (también los que llevan 0), y pueden esconder o borrar. Los archivos quedan en el Google Drive de cada colegio, no en la base de datos.
- **Noticias con diseño** (módulo «noticias», apagado de partida): los profesores escriben lo que pasa en sus cursos, eligen uno de [diez diseños](capturas/95-noticias-los-diez-disenos.png) (foto, titular, dato, cita, fecha, ficha, galería, felicitación, aviso y portada de diario) y lo envían. Dirección corrige, devuelve con un comentario o publica, y queda guardado quién la escribió y quién la aprobó. La imagen sale con el nombre, el color y el logo del colegio, y se descarga para una publicación o una historia de Instagram, para un sitio web o en una hoja carta. Desde la agenda, una salida o una reunión abre su noticia con los datos puestos. Al poner una foto se marca quién aparece: si a un estudiante le falta la autorización de imagen, la noticia no se puede publicar.
- **Página pública de noticias** (módulo «webNoticias», apagado de partida): `/noticias/`, abierta a cualquiera, con las que dirección elige mostrar ahí.
- **Administración del colegio** (`/admin/`): datos, logo y color del colegio, módulos contratados, cursos y asignaturas, carga de estudiantes y profesores desde Excel, autorizaciones de imagen, invitaciones por correo, reglamento, respaldo completo y registro de cambios.

**App del colegio** (`/app/`, plan «Intranet + App»):
- **Familias y estudiantes** entran con el RUT del estudiante y un código impreso (8 letras y números). Ven las notas que anotan los profesores en la intranet, con promedios por semestre y del año; la agenda del curso; los avisos del colegio y, si el colegio lo activa, las faltas graves y gravísimas. Una familia puede tener varios estudiantes.
- **Materiales de estudio** (módulo «appMateriales», apagado de partida): los materiales del curso del estudiante, por asignatura y con los nuevos marcados. El servidor revisa en cada descarga que el material sea de su curso, que no sea solo para profesores y que no esté escondido.
- **Noticias** (módulo «appNoticias», apagado de partida): las de todo el colegio y las de su curso, con las nuevas marcadas. Al publicar, dirección decide si además llega una notificación.
- **Notificaciones al celular** (Web Push, sin costo): notas nuevas (agrupadas, entre 8:00 y 21:00, nunca con la nota), fechas nuevas de la agenda, recordatorio la tarde anterior a una prueba, avisos del colegio y faltas graves. El servicio de notificaciones del navegador recibe un aviso vacío; el texto lo pide el celular al servidor del colegio.
- **Directivos** (cuentas con «Administración» o «Directivo»): resumen de cada curso (promedio, asignaturas bajo 4,0, faltas graves) y avisos a todo el colegio o a algunos cursos. El profesor o la profesora jefe publica avisos a su curso.
- **Administración › App:** cuántas familias entraron por curso, códigos por curso, hojas para imprimir (6 por página) y «Cambiar» un código perdido.
- No se descarga de una tienda: se instala desde el navegador con el logo del colegio como ícono. En iPhone, las notificaciones necesitan iOS 16.4 o más nuevo y «Agregar a inicio».

## Carpetas

| Carpeta | Qué hay |
|---|---|
| `servidor/worker.js` | El servidor (Cloudflare Worker). Crea solo sus tablas la primera vez. |
| `publico/` | Las páginas: `intranet/` (profesores), `admin/` (administración del colegio), `app/` (familias y directivos), `base/` (estilos y letra compartidos, el lector de Excel, `archivos.js` para los .csv de Excel y de Google, `color.js`, que hace legible cualquier color de colegio, y `noticias.js`, el motor que dibuja las noticias) y la portada que lleva a las tres. No le piden nada a otros sitios: la letra también va aquí. |
| `correo/correo.gs` | El script de Google que envía los códigos y avisos por correo. |
| `publico/admin/drive.gs` | El script de Google con que cada colegio conecta su Drive para el banco de materiales y las fotos de las noticias. Se copia desde `/admin/`, con la clave ya puesta. |
| `colegios/` | Una ficha `.json` por colegio instalado. `_ejemplo.json` es solo un ejemplo. |
| `scripts/` | `nuevo-colegio.mjs` (instalar), `actualizar-todos.mjs`, `estado-colegios.mjs`, `suspender.mjs`, `probar.mjs` (la lista de pruebas) y `local.mjs` (la demo en tu computador). |
| `.github/workflows/` | Los botones de GitHub: instalar un colegio, actualizar todos, estado de los colegios y suspender o reactivar. |
| `pruebas/` | Las pruebas automáticas, con un colegio inventado: `api.test.mjs` (servidor), `app.test.mjs` (app y notificaciones), `materiales.test.mjs` (banco de materiales) y `noticias.test.mjs` (noticias), las dos con un Google Drive de mentira, `grande.test.mjs` (un colegio de 2.772 estudiantes, con los límites de D1), `color.test.mjs` (miles de colores de colegio) y `archivos.test.mjs` (los .csv de cada programa y tres mil planillas de notas al azar, que arma `azar.mjs`). En el navegador, `ui.test.mjs`, `ui-listas.test.mjs`, `ui-materiales.test.mjs`, `ui-noticias.test.mjs` y `disenos-noticias.test.mjs` (los diez diseños en los cuatro tamaños; también dibuja la lámina que los muestra). En `pruebas/fotos/` hay ilustraciones hechas para las pruebas y la demo: no son fotos de nadie. |
| `docs/` | Contrato, encargo de tratamiento de datos, política de privacidad, guía para el colegio y ficha de venta. |
| `capturas/` | Imágenes de la intranet con datos inventados, para la ficha y las presentaciones. |

## 1. Probarla en tu computador (sin Cloudflare)

Necesitas Node.js 22.13 o más nuevo ([nodejs.org](https://nodejs.org), versión LTS). No hace falta XAMPP ni `npm install`: el servidor es JavaScript y corre con Node.

**En Windows:** descarga el proyecto (en GitHub, *Code › Download ZIP*), descomprímelo y haz doble clic en `probar-en-mi-computador.bat`. Se abre sola en el navegador cuando está lista.

**En la terminal**, dentro de la carpeta del proyecto (la que tiene `package.json`):

```
node scripts/local.mjs --demo --abrir
```

Abre `http://localhost:8787/intranet/`. Puedes entrar como `direccion@demo.test` (administración) o `lenguaje@demo.test`, `matematica@demo.test`, etc. La contraseña de todos es `Demo.2026!`; a `direccion@demo.test`, la primera vez en cada navegador, le pide además un código que sale en la consola. La app está en `http://localhost:8787/app/`: la consola muestra el RUT y el código de un apoderado de prueba, y los directivos entran con su correo en «¿Trabajas en el colegio?». Todos los datos son inventados. Esto sirve para mostrársela a un colegio en una reunión.

Para un colegio vacío, usa `node scripts/local.mjs`. Ahí los códigos de entrada aparecen en la consola. Los datos quedan en `.local/`, y `--borrar` empieza de cero. La demo trae encendidos el banco de materiales y las noticias, conectados a un Google Drive de mentira (los archivos quedan en `.local/`). Hay noticias publicadas, dos por revisar y una devuelta; la página pública está en `http://localhost:8787/noticias/`. Si ya tenías la demo de antes, ábrela una vez con `--demo --borrar` para que traiga lo nuevo.

## 2. Preparar todo una sola vez

1. **Cloudflare:**
   - Crea una cuenta y activa **Workers Paid** (US$5 al mes; sirve para todos los colegios juntos).
   - En la terminal: `npx wrangler login`.
2. **Correo:** sigue las instrucciones de `correo/correo.gs`. Con eso obtienes la dirección del script y su clave.
   - Copia `secretos.local.ejemplo.json` como `secretos.local.json` y pon ahí `CORREO_URL` y `CORREO_CLAVE`. Ese archivo nunca se sube a GitHub.
   - Una cuenta de Gmail normal envía hasta 100 correos al día. Con Google Workspace son 1.500.
   - Si el colegio tiene Workspace, lo mejor es que el script se publique con una cuenta del colegio. Así los correos salen con su nombre. Usa `--correo-url` y `--correo-clave` al instalarlo.
3. **GitHub:**
   - Crea un repositorio **privado** tuyo y sube esta carpeta.
   - En *Settings › Secrets and variables › Actions* agrega:
     - `CLOUDFLARE_API_TOKEN`: créalo en Cloudflare › *My Profile › API Tokens* con la plantilla «Edit Cloudflare Workers», y súmale el permiso *Account › D1 › Edit*.
     - `CLOUDFLARE_ACCOUNT_ID`
     - `CORREO_URL`
     - `CORREO_CLAVE`

## 3. Instalar un colegio nuevo (un clic)

Desde GitHub: *Actions › Instalar un colegio nuevo › Run workflow*. Llenas el formulario:
- **Nombre del colegio** y **correo de quien administra** (obligatorios).
- **Qué incluye:** «Intranet + App para familias» o «Solo intranet».
- Opcionales: color principal, plan contratado (texto para tu registro), dominio propio y nombre corto (si no, sale del nombre: «Colegio Los Andes» → `colegio-los-andes`).

Al terminar, el resumen del trabajo muestra las direcciones de la intranet, la administración y la app.

Desde tu computador:

```
node scripts/nuevo-colegio.mjs --nombre "Colegio Los Andes" --admin direccion@colegiolosandes.cl
node scripts/nuevo-colegio.mjs --nombre "Colegio Los Andes" --admin direccion@colegiolosandes.cl --app no --color "#2d6a4f"
```

El script hace esto:
1. Crea la base de datos `intranet-colegio-los-andes`.
2. Publica la intranet, la administración y la app.
3. Guarda las claves y crea la llave secreta del colegio (`LLAVE_SECRETA`), un número al azar que queda solo en Cloudflare.
4. Deja creada la cuenta de administración del correo que indicaste.
5. Escribe `colegios/colegio-los-andes.json`.

Si lo corres en tu computador, sube esa ficha a GitHub para que el colegio reciba las actualizaciones.

- **Dirección:**
  - Sin dominio, queda en `https://intranet-colegio-los-andes.<tu-cuenta>.workers.dev/intranet/`.
  - Con `--dominio intranet.colegiolosandes.cl`, queda en ese dominio. El dominio tiene que estar en tu cuenta de Cloudflare.
  - Otra opción es comprar un dominio para el producto y darle un subdominio a cada colegio (`losandes.tudominio.cl`).
- **Después de instalar:** la persona de administración entra a `/intranet/` con «Primera vez u olvidé mi contraseña». Luego abre «Administración del colegio» en el menú y sigue la lista «Para dejar lista la intranet» (ver `docs/guia-para-el-colegio.md`).

### El Google Drive de cada colegio (para el banco de materiales y las fotos de las noticias)

Solo hace falta si el colegio va a usar el banco de materiales o noticias con fotos (los diseños sin foto funcionan igual). Es una sola conexión para las dos cosas. Se hace una vez por colegio y toma unos 5 minutos:

1. En `/admin/`, pestaña **Materiales**, están los pasos y los botones «Copiar el código» y «Copiar el manifiesto». El código ya trae la clave de ese colegio.
2. Con la cuenta de Google **del colegio** se pega en un proyecto nuevo de Apps Script, se ejecuta `probar` y se publica como aplicación web.
3. Se pega la dirección que termina en `/exec` y se toca «Conectar».

Lo que conviene saber:
- **Cada colegio usa su propia cuenta de Google.** El script pide el permiso `drive.file`, que solo alcanza a los archivos que él mismo creó: la intranet no puede ver el resto del Drive.
- **El archivo no pasa por la base de datos.** En D1 van solo los datos (título, tipo, asignatura, cursos, autor). El servidor recibe el archivo y lo manda directo a Drive, y al descargarlo revisa el permiso antes de entregarlo. Nadie recibe un enlace de Drive.
- **Si hay que conectar de nuevo**, usa el mismo proyecto de Apps Script: Google no deja ver los archivos a un proyecto distinto del que los subió. La administración avisa antes de cambiarlo.
- **Google Workspace:** si al publicar no aparece «Cualquier usuario», el administrador de Workspace del colegio lo tiene restringido. Pídele que lo permita para esa cuenta o usa una cuenta de Gmail del colegio.
- **Desde el instalador** (opcional): si ya publicaste el script de ese colegio, agrega `--drive-url` y `--drive-clave`. No los pongas en `secretos.local.json`: ese archivo es compartido y los materiales de un colegio terminarían en el Drive de otro.

## 4. Actualizar todos los colegios

Cada vez que subes a `main` un cambio en `servidor/`, `publico/` o `colegios/`, GitHub hace lo siguiente:
1. Corre las pruebas.
2. Si alguna falla, no publica nada.
3. Si todas pasan, publica la versión nueva en todos los colegios y revisa que cada uno responda.

A mano: `node scripts/actualizar-todos.mjs`, o `--solo colegio-los-andes` para un solo colegio.

Antes de cada cambio, sube el número `VERSION` al comienzo de `servidor/worker.js` y el `?v=` de los archivos en los `index.html`. Así los navegadores cargan lo nuevo.

**Cambiar de plan:** en la ficha del colegio pon `"app": false` (solo intranet) o bórralo (intranet + app) y actualiza ese colegio. Con `"modulos_apagados": ["pruebas"]` decides qué otros módulos parten apagados en un colegio nuevo (después los decide el colegio). El banco de materiales (`materiales` y `appMateriales`), las noticias (`noticias`, `appNoticias` y `webNoticias`) y las anotaciones en la app (`appAnotaciones`) siempre parten apagados.

## 5. Estado, suspender o dar de baja un colegio

- **Estado:** *Actions › Estado de los colegios* corre solo cada mañana. Revisa que cada colegio responda, su versión, el correo, la app y la copia de la noche. Si un colegio activo no responde, queda en rojo y GitHub te avisa por correo. A mano: `node scripts/estado-colegios.mjs`.
- **Suspender** (por ejemplo, por falta de pago): *Actions › Suspender o reactivar un colegio*, con su nombre corto y «Suspender».
  - Cambia su ficha a `"estado": "suspendido"` y publica solo ese colegio.
  - Los profesores, las familias y los directivos ven un aviso. La administración igual puede entrar y descargar su respaldo.
  - Para reactivarlo, el mismo trabajo con «Reactivar». A mano: `node scripts/suspender.mjs --slug colegio-los-andes --accion suspender`.
- **Dar de baja:**
  1. El colegio descarga su respaldo en *Administración › Respaldo*. Es un archivo con todos sus datos.
  2. Borra el Worker y la base de datos en Cloudflare.
  3. Borra su ficha.
  - El contrato dice en cuántos días se borran los datos.

## 6. Copias de seguridad

Cada colegio guarda copias de tres formas:
- Una copia de cada evaluación, apoyo, sala o anotación antes de cambiarla. Se guarda 4 meses y se recupera desde la intranet.
- Una copia completa todas las noches, desde las 3 AM de Chile. Se guarda 30 días. Se hace por partes: la de un colegio grande toma unos minutos. Si algo no se pudo copiar, lo dicen la administración del colegio («Inicio» y «Respaldo») y *Estado de los colegios*.
- Además, D1 permite volver la base a cualquier minuto de los últimos 30 días: `npx wrangler d1 time-travel restore intranet-<colegio> --timestamp=...`.

Las notas no se copian a GitHub, a propósito, por privacidad.

## 7. Seguridad: lo que te toca a ti

- **Verificación en dos pasos** en GitHub, Cloudflare y la cuenta de Google que manda los correos. Con cualquiera de las tres se llega a los datos de todos los colegios.
- **Repositorio privado.** Las fichas de `colegios/` y los resúmenes de *Actions* dicen quiénes son tus clientes y sus direcciones.
- **El permiso de Cloudflare** (`CLOUDFLARE_API_TOKEN`): solo tu cuenta y, si usas dominio, solo ese dominio. Cámbialo una vez al año y cada vez que alguien deje de trabajar contigo.
- **`LLAVE_SECRETA` no se cambia.** Con ella se firman las sesiones y se cifran los códigos de las familias: si cambia, hay que imprimir los códigos de nuevo. *Estado de los colegios* avisa si a uno le falta o si cambió.
- **Un tope de pedidos en Cloudflare**, si el colegio usa dominio propio: *Security › Security rules › Rate limiting rules*, por ejemplo 100 pedidos cada 10 segundos por conexión a `/curso/` y `/familia/`. El servidor ya limita los intentos para entrar; esto frena a quien solo quiere saturarlo.
- **Al dar de baja un colegio**, borra también su dominio en Cloudflare para que nadie lo reutilice.
- **Si se filtra una clave**, cámbiala en su servicio, ponla en los secretos de GitHub y vuelve a correr *Instalar un colegio nuevo* o *Actualizar los colegios*. Para cerrar de golpe todas las sesiones de un colegio: `npx wrangler d1 execute intranet-<colegio> --remote --command "UPDATE profesores SET version = version + 1"`.
- **Nunca** pongas claves en el código, en un correo ni en un chat.

## 8. Pruebas

```
npm run probar            # ataques simulados, servidor, app, banco de materiales, noticias, colegio grande, colores y archivos (medio minuto)
node scripts/probar.mjs --navegador  # lo mismo y además todas las del navegador (necesitan Playwright y Chromium)
node pruebas/ataques.test.mjs        # adivinar claves (de a cientos), sesiones falsas, datos de otros cursos y familias, inyección, cabeceras
node pruebas/raros.test.mjs api      # repite cada llamada con miles de datos que no corresponden (api, app, materiales o noticias)
node pruebas/ui-seguridad.test.mjs   # navegador: código malicioso en todos los textos, equipo nuevo, computador compartido, cierre sin uso
node pruebas/ui.test.mjs             # navegador: intranet, administración y app
node pruebas/ui-listas.test.mjs      # navegador: listas y notas en archivos de distintas partes, y la misma evaluación en dos equipos
node pruebas/ui-materiales.test.mjs  # navegador: el banco de materiales de punta a punta
node pruebas/ui-noticias.test.mjs    # navegador: las noticias de punta a punta
node pruebas/disenos-noticias.test.mjs  # navegador: los diez diseños con textos cortos y larguísimos
node pruebas/con-workerd.mjs         # el banco y las noticias en el motor de Cloudflare (después de npm install)
CORRIGEYA=/ruta/a/corrigeya node pruebas/con-corrigeya.mjs  # navegador: CorrigeYa de verdad dentro de la intranet
```

Las del navegador revisan también que se lea todo el texto. Para probarlas con el color de un colegio, pon `COLOR=#f2c200` delante; con `CAPTURAS=carpeta/`, las imágenes quedan en esa carpeta y no en `capturas/`.

## Costos y precios sugeridos

| | Mensual |
|---|---|
| Cloudflare Workers Paid (todos los colegios) | US$5 |
| Claude (plan Max) | US$200 |
| Dominio del producto (opcional) | ~$1.000 |
| **Total aprox.** (dólar a $1.028) | **~$212.000** |

**Precio sugerido**, mensual por colegio, más IVA, con contrato anual:

| Tamaño del colegio | Intranet | Intranet + App |
|---|---|---|
| Hasta 300 estudiantes | $99.000 | $139.000 |
| De 301 a 700 | $149.000 | $199.000 |
| Más de 700 | $199.000 | $259.000 |

La implementación cuesta $150.000, una sola vez. Incluye cargar listas y profesores, configurar, dejar listas las hojas con los códigos de las familias y 2 horas de capacitación. Las notificaciones no tienen costo extra: usan los servicios de los navegadores.

Con 3 colegios cubres los costos fijos. Cada colegio nuevo casi no suma costo de servidor; lo que suma es tiempo de soporte.

## Límites que conviene conocer

- Una cuenta de Cloudflare con Workers Paid admite cientos de Workers y bases D1, de sobra para este uso.
- Cada colegio usa un «cron» cada minuto: avisos de notas a las familias, recordatorios, cola de notificaciones y copia nocturna. Cloudflare limita la cantidad de crons por cuenta (revisa el límite vigente en su documentación si llegas a muchos colegios).
- La app es una web app (PWA), no una app de tienda. Funciona en Android y iPhone; en iPhone las notificaciones necesitan iOS 16.4 o más nuevo y agregarla a la pantalla de inicio.
- **Banco de materiales:** 20 MB por archivo y 40 materiales nuevos por profesor al día. El espacio es el del Google Drive del colegio (una cuenta gratis trae 15 GB). Al borrar un material, su archivo se va a la papelera de ese Drive.
- **Noticias:** hasta 80 fotos por persona al día. La intranet las achica y les saca los datos del celular (como el lugar) antes de subirlas. La imagen final la arma el navegador de quien publica: es lo único que ven las familias y el público, nunca la foto original. La app muestra las del último año y la página pública, las de los últimos dos.
- **La página pública de noticias no sale en Google**, a propósito: puede tener fotos de estudiantes. Quien tiene el enlace la ve, y al compartirlo sale la imagen de la noticia.
- Los datos quedan en servidores de Cloudflare fuera de Chile. Eso se informa en el contrato y en el encargo de tratamiento (`docs/`).
