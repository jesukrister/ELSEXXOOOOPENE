# Guía para dejar lista la intranet y la app del colegio

*Para la persona del colegio que tiene permiso de «Administración».*

## Entrar la primera vez

1. Abre la dirección de la intranet que te enviamos (termina en `/intranet/`).
2. Escribe tu correo y toca **«Primera vez u olvidé mi contraseña»**.
3. Te llega un código de 6 números al correo. Escríbelo y crea tu contraseña.
4. En el menú, abre **«Administración del colegio»**.

**Desde el segundo equipo**, además de la contraseña te pide un código que llega al correo: en tu cuenta se ven los datos de todo el colegio, y así una contraseña robada no basta. Es una vez por equipo. En la administración, la contraseña se pide una vez al día.

En **Inicio** verás la lista «Para dejar lista la intranet». Cada paso queda en verde cuando está hecho.

## 1. Colegio

- **Datos básicos:** nombre, logo (PNG o JPG, idealmente cuadrado) y color principal.
- **Módulos:** solo aparecen los que marques. Los de la intranet y los de la app van en grupos separados.
- **Ícono de la app:** sale solo del logo. Al guardar, la app de las familias usa tu logo en la pantalla del celular.
- **Anotaciones:** el cargo y los correos que reciben las faltas graves y gravísimas (hasta 6). Por ejemplo, Inspectoría General o Convivencia Escolar.
- **Seguridad al entrar:** si quieres, el código al correo en un equipo nuevo también para todos los profesores.
- **Notas:** el peso de las notas de proceso (el producto vale el resto) y el día en que empieza el 2° semestre.

## 2. Cursos

- Agrega los cursos en el orden en que quieres verlos, por ejemplo «1° básico A».
- Escribe las asignaturas de cada curso separadas por coma. Si dejas el campo vacío, se usan las asignaturas de base.
- Elige al **profesor o profesora jefe** de cada curso. También puede marcarse solo desde la intranet si el curso no tiene jefe. En ese caso te aparece un aviso para **confirmarlo**: mientras tanto no ve las entrevistas de otros ni manda avisos a las familias.

## 3. Estudiantes

Sube un Excel o CSV (de Excel o de Google) con una fila de títulos. Las columnas pueden ir en cualquier orden:

| RUT | Nombre | Curso | Correo (opcional) | Autoriza imagen (opcional) |
|---|---|---|---|---|
| 12.345.678-9 | Rojas Díaz, Ana María | 7° básico A | | sí |

- **El nombre:** escríbelo como «Apellidos, Nombres», con coma. Así la lista queda por apellido y en la sala aparece «Ana Rojas».
- **Columnas separadas:** también sirven, con títulos como Nombres, Apellido paterno y Apellido materno; RUN y Dígito verificador; Grado y Letra. Si la lista trae «Fecha de retiro», quien ya se retiró no se carga.
- **Títulos en dos filas o un solo título para todo el nombre:** da lo mismo. Se junta el nombre completo.
- **Un curso debajo del otro en la misma hoja:** cada estudiante queda en el suyo si cada lista lleva su curso como título («Curso: 7° básico A»). Antes de guardar, mira que los cursos que aparecen en la revisión sean los que esperas.
- **Un Excel con varias hojas:** se lee la primera que trae una lista y te avisa si hay más. Con **«Leer todas las hojas»** las carga juntas; si cada hoja se llama como un curso, no hace falta la columna Curso.
- **El nombre del curso:** si viene escrito de otra forma («7º BÁSICO A»), queda como el que ya tienes («7° básico A»), y te lo muestra antes de guardar.
- **Antes de guardar:** el sistema muestra cuántos estudiantes están bien y qué filas tienen problemas, por ejemplo un RUT mal escrito.
- **«Autoriza imagen»** (sí o no) sirve solo si usan las noticias: anota si su apoderado o apoderada autorizó publicar fotos donde aparece.
- **Para actualizar un curso:** sube la lista nueva y marca «sacar de la lista a quien no viene». Las notas y anotaciones de quien sale se conservan.
- **Para cambiar a un estudiante de curso:** usa «Cambiar» o súbelo de nuevo con el curso nuevo.

## 4. Profesores

Sube un Excel con **una fila por profesor y curso**:

| Correo | Nombre | Curso | Asignaturas | Administración | Directivo |
|---|---|---|---|---|---|
| profe@colegio.cl | Nombre Apellido | 7° básico A | Matemática | | |
| profe@colegio.cl | Nombre Apellido | 8° básico A | Matemática, Ciencias Naturales | | |
| utp@colegio.cl | Nombre Apellido | | | Sí | |
| inspectoria@colegio.cl | Nombre Apellido | | | | Sí |

- **Asignaturas vacías:** el profesor puede poner notas en todas las asignaturas de ese curso.
- **«Administración» = Sí:** da acceso a esta página y a «Notas de todos los cursos». Dáselo solo a quien corresponda.
- **«Directivo» = Sí** (solo con la app): en la app ve el resumen de todos los cursos y publica avisos a todo el colegio, sin entrar a esta página. Quien tiene «Administración» ya lo tiene.
- **Cursos y asignaturas** escritos de otra forma («MATEMATICA») quedan como los del colegio. Si un curso no está en la lista de «Cursos», te avisa.
- **Para invitar:** usa **«Invitar»** o **«Invitar a todos»**. A cada profesor le llega un correo con el enlace y los pasos para entrar. Con muchos profesores toma un momento: la página va diciendo cuántas envió.

## 5. Reglamento

Las faltas que salen como botones en «Anotaciones» vienen con un **ejemplo**. Reemplázalas por las de tu reglamento antes de activar el módulo. Cada falta tiene:

- un código;
- una gravedad (leve, grave o gravísima);
- un nombre corto, que es lo que dice el botón;
- el texto del reglamento.

Puedes pegar las faltas directo desde Excel.

## 6. App para familias (si tu plan la incluye)

La app está en la misma dirección, terminada en `/app/`. No se descarga de ninguna tienda: se abre en el navegador del celular y se agrega a la pantalla de inicio.

**Qué ven las familias:** las notas apenas el profesor las anota en la intranet, con los promedios; la agenda de pruebas del curso; los avisos del colegio y, si lo activas en «Colegio», las faltas graves y gravísimas (sin lo que escribió el profesor). Si activan los avisos, les llega una notificación al celular. **La notificación nunca dice la nota.**

**Para empezar:**
1. En «Colegio», revisa que «App para familias» esté marcada. Decide si los estudiantes también entran («Los estudiantes también entran a la app») y si las familias ven las anotaciones.
2. En la pestaña **App**, abre un curso. Los códigos se crean solos: uno para el apoderado y, si lo activaste, otro para el estudiante.
3. Toca **«Imprimir las hojas del curso»**. Salen seis por página (carta u oficio), para recortar. Cada hoja trae la dirección de la app, el código y los pasos.
4. Entrégalas en la reunión de apoderados o con la libreta. Cada familia recibe solo la suya.

**Si una familia pierde su hoja** o cambia el apoderado: toca «Cambiar» junto a su código e imprime su hoja nueva. El código anterior deja de servir.

**Los profesores no hacen nada distinto:** lo que anotan en la intranet aparece en la app. Al guardar una evaluación, las familias reciben el aviso unos minutos después, entre 8:00 y 21:00. Si un profesor anotó notas antes de que encendieras la app, en su curso le aparece «Avisar a las familias».

**Avisos del colegio:** los directivos los publican desde la app (entrando con su correo, en «¿Trabajas en el colegio?»). El profesor o la profesora jefe puede publicar avisos a su curso.

**En la pestaña App** ves cuántas familias entraron y cuántos celulares tienen los avisos activados, por curso.

## 7. Banco de materiales

Un lugar donde los profesores guardan las guías, lecturas y presentaciones que hacen, para que todos las usen. Si quieres, los estudiantes las encuentran en la app, en «Materiales de estudio». **Viene apagado.**

**Para encenderlo**, abre la pestaña **Materiales**. Hay dos interruptores y cada uno funciona por su cuenta:
- **En la intranet, para los profesores.** Aparece «Banco de materiales» en el menú, dentro de «Clases y planificación».
- **En la app, para estudiantes y apoderados.** Un buen orden es encender primero la intranet, dejar que los profesores suban lo suyo y abrirlo a las familias después.

**Conecta el Google Drive del colegio.** Los archivos no se guardan en la intranet, sino en el Drive del colegio, en una carpeta «Banco de materiales» con una subcarpeta por asignatura. Se hace una sola vez, toma unos 5 minutos y conviene hacerlo en un computador:

1. En la misma pestaña, sigue los seis pasos. Los botones «Copiar el código» y «Copiar el manifiesto» te dan lo que hay que pegar.
2. Usa una cuenta de Google **del colegio**, no la personal de alguien: ahí quedarán los archivos.
3. Al final toca **«Conectar»**. Debe decir «Conectado» y el nombre de la cuenta.

Mientras no esté conectado, los profesores solo pueden compartir enlaces (YouTube, Drive y otros).

**Qué hace cada uno:**
- **Los profesores** suben archivos (PDF, Word, PowerPoint, Excel, OpenDocument, JPG o PNG, hasta 20 MB) o enlaces, con su título, tipo, asignatura y cursos. Pueden buscar, filtrar y descargar todo el banco, pero cada uno solo edita o borra lo suyo. Pueden subir hasta 40 materiales nuevos al día.
- **«Solo para profesores»** sirve para pautas y solucionarios: nunca aparecen en la app.
- **UTP y dirección** ven todo en «Revisar materiales» (en el menú de la intranet) y en esta pestaña. Ahí está cuánto ha subido cada profesor, también los que llevan 0, y se puede esconder o borrar un material. Para que alguien lo vea sin ser de administración, márcalo como **Directivo** en «Profesores».
- **Las familias** ven solo los materiales del curso de su estudiante, ordenados por asignatura y con los nuevos marcados.

**Si borras un material**, su archivo se va a la papelera del Google Drive del colegio. Google la vacía sola después de un tiempo; si te arrepientes, desde ahí puedes recuperar el archivo y subirlo de nuevo.

**Cuida lo que se sube:** el banco no es para listas, notas ni informes de estudiantes. Y comparte solo lo que hicieron en el colegio o lo que se puede compartir.

## 8. Noticias

Los profesores cuentan lo que pasa en sus cursos con uno de diez diseños, y dirección revisa antes de publicar. Cada noticia sale con el nombre, el color y el logo del colegio. **Viene apagado.**

**Para encenderlo**, abre la pestaña **Noticias**. Hay tres interruptores:
- **En la intranet, para escribirlas.** Aparece «Noticias» en el menú. Con solo este ya se pueden descargar las imágenes para Instagram, el mural o un correo.
- **En la app, para estudiantes y apoderados.** Ven las de todo el colegio y las de su curso.
- **En una página pública.** Está en la dirección de la intranet, terminada en `/noticias/`. La puede ver cualquiera, sin entrar a nada. No sale en Google, pero el enlace se puede compartir.

**Para usar fotos**, conecta el Google Drive del colegio en la pestaña «Materiales» (sección 7). Es la misma conexión del banco. Sin eso, funcionan los diseños sin foto: titular, dato, fecha, ficha y aviso.

**Anota las autorizaciones de imagen.** En la misma pestaña, abre cada curso y marca «Sí» o «No» según lo que firmó cada apoderado o apoderada. También puedes subirlo en «Estudiantes», con la columna «Autoriza imagen». Quien no tiene registro cuenta como no autorizado.

**Qué hace cada uno:**
- **Los profesores** tocan «Nueva noticia», eligen el diseño y escriben. Si ponen una foto, marcan qué estudiantes aparecen. Si el texto no cabe entero en algún tamaño, la vista previa lo avisa. Con «Enviar a la dirección», queda por revisar. Desde la agenda, «Hacer noticia» abre una salida o una reunión con los datos puestos.
- **Dirección** (cuentas con «Administración» o «Directivo») ve lo que está por revisar. Puede corregir, devolver con un comentario o publicar. Al publicar elige si sale en la app, si sale en la página pública y si llega una notificación. También puede retirar una noticia publicada o borrarla.
- **Las familias** la ven en la app, en «Noticias», y las dos últimas en el inicio.

**Si a un estudiante le falta la autorización**, la noticia con su foto no se puede enviar ni publicar. Si una familia la retira después, márcalo en esta pestaña: las noticias publicadas donde aparece se quitan solas de la app y de la página pública. Las imágenes que ya se descargaron o se subieron a Instagram hay que borrarlas a mano.

**Para descargar la imagen**, abre la noticia ya publicada y toca el tamaño: publicación o historia de Instagram, sitio web u hoja carta en PDF. También puedes bajar los cuatro juntos.

## 9. Respaldo

- **«Descargar respaldo»** baja un archivo con todos los datos del colegio. Guárdalo en un lugar seguro: trae RUT y notas. Del banco de materiales trae la lista y de las noticias, el texto; los archivos y las fotos están en el Google Drive del colegio. Si la descarga se corta, la página lo dice: descárgalo de nuevo.
- **Cada noche se guarda una copia sola.** Si algún día algo no se pudo copiar, aparece un aviso en «Inicio» y en esta pestaña: escríbenos.
- En la misma pestaña está el **registro** de todo lo que cambió la administración.

## Preguntas frecuentes

**Un profesor olvidó su contraseña.**
Toca «Primera vez u olvidé mi contraseña» y crea una nueva con el código que le llega al correo.

**Me llegó un código que no pedí.**
Alguien escribió tu contraseña en otro equipo. No le des el código a nadie y crea una contraseña nueva con «Primera vez u olvidé mi contraseña»: se cierran las sesiones abiertas en todos los equipos.

**¿Y en la sala de profesores?**
Al entrar, marca «Este computador lo usan otras personas». La sesión se cierra al cerrar la pestaña o a los 30 minutos sin uso, y no queda nada en el equipo. Lo que se estaba escribiendo se recupera al volver a entrar en esa misma pestaña.

**Un profesor dejó el colegio.**
En «Profesores», toca «Sacar»: sus sesiones se cierran al instante. Lo que anotó se queda.

**No le llega el código.**
- Revisa la carpeta de spam.
- Revisa que su correo esté bien escrito en «Profesores».
- Solo se puede pedir un código por minuto.

**Una familia no recibe las notificaciones.**
- En Android, que abra la app y toque «Activar avisos». Si dice que están bloqueados, que permita las notificaciones del sitio en los ajustes del navegador.
- En iPhone (iOS 16.4 o más nuevo), primero tiene que tocar Compartir › «Agregar a inicio» y abrir la app desde ese ícono. Ahí aparece «Activar avisos».
- En «Ajustes» de la app está «Enviar una prueba», para revisar que lleguen.

**Una familia tiene dos hijos en el colegio.**
Entra con el primero y, en «Ajustes», toca «Agregar otro estudiante» con el RUT y el código del segundo.

**¿Puedo usarla en el celular?**
Sí. Desde el menú del navegador, toca «Agregar a la pantalla de inicio» y queda como una app. En un equipo propio se puede crear un PIN de 4 números para entrar más rápido.

**Dice que el Google Drive no responde.**
Abre la pestaña «Materiales» y toca «Probar la conexión»: ahí aparece la causa. Lo más común:
- *Falta el permiso:* abre el proyecto en script.google.com con la cuenta del colegio, ejecuta «probar» y acepta.
- *El Drive está lleno:* borra lo que no usen, vacía la papelera de Drive o amplía el espacio de la cuenta.
- *Hay que conectar de nuevo:* usa el **mismo proyecto** de Apps Script de la primera vez. Con otro proyecto u otra cuenta, los archivos antiguos no se podrían descargar desde la intranet (siguen en el Drive anterior).

**Al publicar el script no aparece «Cualquier usuario».**
La cuenta es de Google Workspace y el administrador lo tiene restringido. Pídele que lo permita para esa cuenta o usa una cuenta de Gmail del colegio.

**Una familia no ve un material.**
Revisa que el material tenga marcado el curso del estudiante, que no diga «Solo profesores» y que no esté escondido. También que «En la app, para estudiantes y apoderados» esté encendido.

**Una noticia no se puede publicar.**
Al abrirla dice qué falta. Lo más común es la autorización de imagen de alguien que aparece en la foto: anótala en la pestaña «Noticias», o cambia la foto.

**Una familia no ve una noticia.**
Revisa que esté publicada con «En la app» marcado y que sea para todo el colegio o para su curso.

**¿Cómo hacen las pruebas y las hojas de respuestas?**
Desde el grupo «Pruebas» del menú: «Mis pruebas», «Crear prueba», «Corregir con la cámara», «Resultados por curso» y «Ayuda de pruebas». Es CorrigeYa dentro de la intranet, con los colores y la letra del colegio. Los cursos de cada profe llegan solos, uno por asignatura, con la lista, el N° de lista y quién es PIE, más el nombre y el logo del colegio para el membrete. Desde ahí arman pruebas y guías, imprimen las hojas de respuestas y las corrigen con la cámara del celular. La intranet nunca le manda el RUT a CorrigeYa, y CorrigeYa no le manda notas ni pruebas a la intranet.
- Si cambia una lista, cámbiala en la intranet y, en «Resultados por curso», toca «Actualizar las listas».
- Las pruebas, las hojas corregidas y sus notas quedan **en el computador de cada profe**, en el navegador donde trabaja (en un computador compartido, cada profe tiene las suyas aparte). No se guardan en el servidor del colegio.
- **Para no perderlas:** en «Resultados por curso», tarjeta «💾 Respaldo», toca «Crear respaldo» de vez en cuando (la app lo recuerda) y guarda el archivo en Google Drive, en el correo o en un pendrive. Para seguir en otro computador, ahí mismo: «Restaurar un respaldo…». El respaldo trae todo: la prueba abierta, las correcciones guardadas con sus fotos (en tamaño más chico), las pruebas y las notas.
- **Las fotos no se guardan para siempre:** el computador conserva las de las últimas 30 correcciones y hasta 120 días; las más antiguas se borran solas (las notas y las respuestas quedan). Si las necesitas por más tiempo, crea un respaldo antes.
- **Para borrar lo viejo de una vez:** en «Resultados por curso», tarjeta «🧹 Limpiar», cada profe elige qué borrar y desde cuándo. Antes se descarga un respaldo. Solo borra lo suyo en ese computador (y en su nube de CorrigeYa, si la usa); no toca las notas de la intranet.
- **Ojo:** se borran si en ese computador se limpian los datos del navegador, si se usa una ventana de incógnito o de invitado, o si el equipo tiene un «congelador» que lo deja como nuevo al reiniciar. En esos equipos, respalda al terminar cada vez.
- Quien ya usaba CorrigeYa en corrigeya.cl: allá «Crear respaldo» y aquí «Restaurar un respaldo…».
- Si tu colegio no lo usa, apágalo en Administración › Colegio › Módulos.

**¿Reemplaza el libro de clases?**
No. Es un apoyo. «Pasar al libro de clases» muestra las notas listas para copiarlas al libro oficial.

**¿Se pueden cargar notas desde un Excel?**
Sí, con «Cargar Excel», en las notas del curso. Sirve el de otra plataforma o uno propio, con los nombres y una o más columnas de notas; si trae una hoja por curso, toma la de ese curso. Cuando un nombre del archivo no calza con uno solo de la lista, por ejemplo el de un hermano que ya no está en el curso, pregunta quién es: nunca le pone la nota a otra persona sin avisar.

**¿Qué pasa si dos personas, o el computador y el celular, tienen abierta la misma evaluación?**
Se guardan los cambios de los dos y la página lo dice. Si cambiaron la nota del mismo estudiante, queda la última; la anterior está en «Versiones anteriores».

**¿Puedo recuperar una evaluación borrada?**
Sí. En el curso, toca «Recuperar una evaluación borrada». Se guardan 4 meses.
