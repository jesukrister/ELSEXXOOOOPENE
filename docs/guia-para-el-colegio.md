# Guía para dejar lista la intranet y la app del colegio

*Para la persona del colegio que tiene permiso de «Administración».*

## Entrar la primera vez

1. Abre la dirección de la intranet que te enviamos (termina en `/intranet/`).
2. Escribe tu correo y toca **«Primera vez u olvidé mi contraseña»**.
3. Te llega un código de 6 números al correo. Escríbelo y crea tu contraseña.
4. En el menú, abre **«Administración del colegio»**.

En **Inicio** verás la lista «Para dejar lista la intranet». Cada paso queda en verde cuando está hecho.

## 1. Colegio

- **Datos básicos:** nombre, logo (PNG o JPG, idealmente cuadrado) y color principal.
- **Módulos:** solo aparecen los que marques. Los de la intranet y los de la app van en grupos separados.
- **Ícono de la app:** sale solo del logo. Al guardar, la app de las familias usa tu logo en la pantalla del celular.
- **Anotaciones:** el cargo y los correos que reciben las faltas graves y gravísimas (hasta 6). Por ejemplo, Inspectoría General o Convivencia Escolar.
- **Notas:** el peso de las notas de proceso (el producto vale el resto) y el día en que empieza el 2° semestre.

## 2. Cursos

- Agrega los cursos en el orden en que quieres verlos, por ejemplo «1° básico A».
- Escribe las asignaturas de cada curso separadas por coma. Si dejas el campo vacío, se usan las asignaturas de base.
- Elige al **profesor o profesora jefe** de cada curso. También puede marcarse solo desde la intranet si el curso no tiene jefe.

## 3. Estudiantes

Sube un Excel o CSV con una fila de títulos. Las columnas pueden ir en cualquier orden:

| RUT | Nombre | Curso | Correo (opcional) |
|---|---|---|---|
| 12.345.678-9 | Rojas Díaz, Ana María | 7° básico A | |

- **El nombre:** escríbelo como «Apellidos, Nombres», con coma. Así la lista queda por apellido y en la sala aparece «Ana Rojas».
- **Columnas separadas:** también sirven, con títulos como Nombres, Apellido paterno y Apellido materno.
- **Antes de guardar:** el sistema muestra cuántos estudiantes están bien y qué filas tienen problemas, por ejemplo un RUT mal escrito.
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
- **Para invitar:** usa **«Invitar»** o **«Invitar a todos»**. A cada profesor le llega un correo con el enlace y los pasos para entrar.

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

## 7. Respaldo

- **«Descargar respaldo»** baja un archivo con todos los datos del colegio. Guárdalo en un lugar seguro: trae RUT y notas.
- En la misma pestaña está el **registro** de todo lo que cambió la administración.

## Preguntas frecuentes

**Un profesor olvidó su contraseña.**
Toca «Primera vez u olvidé mi contraseña» y crea una nueva con el código que le llega al correo.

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

**¿Puedo recuperar una evaluación borrada?**
Sí. En el curso, toca «Recuperar una evaluación borrada». Se guardan 4 meses.
