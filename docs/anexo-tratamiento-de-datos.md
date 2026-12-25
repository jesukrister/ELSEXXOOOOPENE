# Anexo: encargo de tratamiento de datos personales

> **Borrador.** Se basa en la Ley N° 19.628 sobre protección de la vida privada, modificada por la Ley N° 21.719, que empieza a regir el 15 de octubre de 2027 (la Ley N° 21.855 postergó la fecha original, de diciembre de 2026). Revísalo con un abogado. Los textos entre [corchetes] se completan.

Este anexo es parte del contrato de prestación de servicios Intranet Docente y App del colegio entre [PROVEEDOR] (el «Encargado») y [SOSTENEDOR] / [COLEGIO] (el «Responsable»).

## 1. Roles

- **El Colegio es el responsable de los datos.** Decide para qué se usan y quién accede a ellos.
- **El Proveedor es el encargado.** Trata los datos solo por cuenta del Colegio, siguiendo sus instrucciones y solo para prestar el Servicio.

## 2. Qué datos se tratan

| De quién | Qué datos |
|---|---|
| Funcionarios | Nombre, correo institucional, cursos y asignaturas, permiso de administración o de directivo. La contraseña y el PIN se guardan solo como huella cifrada, nunca en texto. Los avisos que publican en la App y los materiales que suben al Banco de materiales, con su nombre como autor. Quién escribió y quién aprobó cada noticia. |
| Estudiantes | RUT, nombre, curso, correo (opcional). |
| | Notas y evaluaciones. |
| | Tipo de apoyo (PIE, PACI, evaluación diferenciada u otro), asignaturas y medidas de apoyo. |
| | Anotaciones de conducta según el reglamento del Colegio. |
| | Registro de entrevistas con estudiantes y apoderados. |
| | Orden de la sala y de la lista. |
| | Si el Colegio activa las noticias: si su apoderado o apoderada autorizó el uso de su imagen, las fotos donde aparece y en cuáles aparece. |
| Apoderados | Lo que el profesor anote en el registro de entrevistas, por ejemplo quién asistió y los acuerdos. |
| Apoderados y estudiantes que usan la App (plan «Intranet + App») | El código de acceso de cada estudiante, guardado como huella y cifrado; cuándo entraron por última vez. Si activan las notificaciones, la dirección de notificaciones de su navegador (un identificador que entrega el navegador, sin nombre ni número de teléfono). No se piden ni se guardan nombres, correos ni teléfonos de los apoderados. |

**Datos de niños, niñas y adolescentes.** Casi todos los datos son de menores de edad. Por eso las partes acuerdan cuidados especiales:

- El Servicio **no tiene campos para diagnósticos ni datos de salud**, y advierte que no se escriban.
- El RUT de los estudiantes no llega al navegador de los profesores: se usan identificadores cifrados.
- Solo la administración del Colegio ve el RUT.
- Los correos de aviso de anotaciones no incluyen el RUT.
- En la App, cada familia ve solo los datos de su estudiante. Las notificaciones al celular **no traen la nota ni datos sensibles**: dicen, por ejemplo, «Ana: Matemática (Prueba 2). Mírala en la app». El celular pide ese texto al servidor del Colegio; el servicio de notificaciones del navegador solo recibe un aviso vacío.
- Las anotaciones que ve la familia muestran la falta según el reglamento, nunca el comentario que escribió el profesor.
- El Banco de materiales es para material de estudio, no para datos de estudiantes, y así se advierte al subir un archivo. De cada material se cuenta cuántas veces se abre en la App, sin registrar qué estudiante o familia lo abrió.

- **Fotos de estudiantes en las noticias:** al poner una foto se marca qué estudiantes aparecen. Si a uno le falta la autorización de imagen, el Servicio no deja publicarla. Si el Colegio anota que alguien la retiró, las noticias publicadas con su foto dejan de mostrarse. Las familias y el público ven solo la imagen final, nunca la foto original ni la lista de quienes aparecen. La página pública de noticias pide a los buscadores que no la muestren.

## 3. Para qué se usan

Los datos se usan solo para prestar el Servicio:

- registrar y mostrar notas;
- apoyar a los estudiantes que lo necesitan;
- organizar la sala;
- registrar anotaciones y entrevistas;
- avisar las faltas graves a las personas que el Colegio indique;
- enviar códigos de acceso;
- en la App, mostrar a cada familia las notas, la agenda, los avisos y (si el Colegio lo activa) las anotaciones de su estudiante, y avisarle al celular cuando hay algo nuevo;
- si el Colegio activa el Banco de materiales, guardar los materiales que suben los profesores y mostrarlos a los demás profesores y, en la App, a los estudiantes de los cursos que correspondan;
- si el Colegio activa las noticias, guardar las que escriben los profesores y mostrar las que aprueba el equipo directivo en la intranet y, según lo que elija el Colegio, en la App y en una página pública;
- dar a los directivos un resumen de notas por curso.

El Proveedor **no** usa los datos para publicidad, para hacer perfiles ni para entrenar modelos, ni los vende o cede a terceros.

## 4. Medidas de seguridad

- **Una base de datos por colegio:** separada de las de otros clientes.
- **Conexión cifrada (HTTPS)** siempre.
- **Contraseñas protegidas:** se guarda solo una huella (PBKDF2 con 600.000 vueltas, sal propia y una llave que está fuera de la base de datos). Después de varios intentos fallidos hay que esperar, y el PIN se borra tras 5 intentos fallidos.
- **Segundo paso:** las cuentas de administración y de directivos confirman con un código al correo en cada equipo nuevo. El Colegio puede exigirlo a todos los profesores.
- **Sesiones:** firmadas y con vencimiento. Se cierran todas al cambiar la contraseña o al sacar la cuenta. En un computador compartido, también al cerrar la pestaña o a los 30 minutos sin uso. La administración pide la contraseña una vez al día.
- **Pruebas:** antes de publicar cada versión se repiten ataques simulados con datos inventados (adivinar claves, ver datos de otros cursos o familias, código malicioso en textos y archivos).
- **Sin inteligencia artificial sobre los datos:** los datos del Colegio no se envían a servicios de inteligencia artificial.
- **Acceso por cuenta:** cada profesor ve solo sus cursos. El profesor jefe ve su curso. Solo la administración ve todo. Cada familia ve solo a su estudiante.
- **Códigos de la App:** 8 letras y números al azar por estudiante. Hay límite de intentos por conexión y por estudiante, con bloqueo temporal. Al cambiar un código, el anterior deja de servir y los celulares que entraron con él dejan de recibir avisos.
- **Banco de materiales:** los archivos se guardan en la cuenta de Google Drive del propio Colegio, con un permiso que solo alcanza a los archivos que creó el Servicio. En cada descarga el servidor revisa quién la pide, y los enlaces de descarga vencen a los 10 minutos.
- **Fotos de las noticias:** se guardan en la misma cuenta de Google Drive del Colegio, sin los datos que agrega el celular (como el lugar donde se tomó). Los enlaces para verlas en la intranet y en la App vencen a las 6 horas. Una copia de cada imagen puede quedar hasta un día en la memoria intermedia de Cloudflare, y antes de mostrarla siempre se revisa el permiso.
- **Registro de cambios:** cada cambio de la administración queda anotado.
- **Copias de seguridad:** una antes de cada cambio (4 meses), una completa cada noche (30 días) y la posibilidad de volver la base a un momento de los últimos 30 días.
- **Datos fuera de repositorios:** no se guardan en repositorios de código ni en planillas personales del Proveedor.
- **Acceso del Proveedor:** el Proveedor accede a los datos del Colegio solo para dar soporte o restaurar una copia, y solo cuando el Colegio lo pide.

## 5. Subencargados

El Colegio autoriza al Proveedor a usar estos proveedores de infraestructura:

| Proveedor | Para qué | Dónde |
|---|---|---|
| Cloudflare, Inc. | Servidor y base de datos del Servicio (Workers y D1) | Centros de datos fuera de Chile ([región elegida al instalar]) |
| Google LLC | Envío de correos con códigos de acceso y avisos (Google Apps Script) | Fuera de Chile |
| Google LLC, en la cuenta de Google del Colegio | Guardar los archivos del Banco de materiales y las fotos de las noticias (Google Drive), solo si el Colegio los activa. La cuenta es del Colegio y se rige por las condiciones que el Colegio tenga con Google. | Fuera de Chile |
| Servicios de notificaciones de los navegadores (Google, Apple, Mozilla, según el celular de cada familia) | Hacer llegar el aviso al celular (plan «Intranet + App»). Reciben solo un aviso vacío, sin texto ni datos personales. | Fuera de Chile |

- El Proveedor avisa al Colegio con [30] días de anticipación si agrega o cambia un subencargado. El Colegio puede oponerse por motivos fundados.
- **Transferencia internacional:** los datos se guardan en servidores fuera de Chile. El Proveedor usa proveedores que aplican cláusulas contractuales tipo y medidas de seguridad reconocidas internacionalmente, de forma que se cumplan las exigencias de la ley chilena para transferir datos al extranjero.

## 6. Deberes del Proveedor

1. Tratar los datos solo según las instrucciones del Colegio y para los fines de este anexo.
2. Mantener la reserva de los datos, también después de terminar el contrato. Todas las personas que trabajen con el Proveedor tienen el mismo deber.
3. **Avisar al Colegio de cualquier incidente de seguridad** que afecte sus datos sin dilación indebida, y a más tardar dentro de **48 horas** desde que lo conozca. El aviso indica:
   - qué pasó;
   - qué datos se afectaron;
   - qué se hizo para contenerlo.

   El Proveedor apoya al Colegio en la notificación a la autoridad y a los afectados cuando corresponda.
4. Ayudar al Colegio a responder las solicitudes de las personas: acceso, rectificación, supresión, oposición, portabilidad y bloqueo.
5. Dar al Colegio la información necesaria para demostrar que se cumple este anexo y permitir revisiones razonables, con aviso previo.

## 7. Término

Al terminar el contrato:

1. El Proveedor pone a disposición del Colegio todos sus datos en un archivo completo por **[30] días**.
2. Luego borra la base de datos del Colegio y sus copias dentro de **[30] días**. Los archivos del Banco de materiales y las fotos de las noticias quedan en el Google Drive del Colegio.
3. El Proveedor confirma el borrado por escrito.

No guarda copias, salvo las que una ley le obligue a conservar.

&nbsp;

| Por el Encargado | Por el Responsable |
|---|---|
| Nombre: | Nombre: |
| Firma: | Firma: |
