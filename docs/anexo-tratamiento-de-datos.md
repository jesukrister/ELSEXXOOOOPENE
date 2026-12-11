# Anexo: encargo de tratamiento de datos personales

> **Borrador.** Se basa en la Ley N° 19.628 sobre protección de la vida privada, modificada por la Ley N° 21.719, que rige desde diciembre de 2026. Revísalo con un abogado. Los textos entre [corchetes] se completan.

Este anexo es parte del contrato de prestación de servicios Intranet Docente entre [PROVEEDOR] (el «Encargado») y [SOSTENEDOR] / [COLEGIO] (el «Responsable»).

## 1. Roles

- **El Colegio es el responsable de los datos.** Decide para qué se usan y quién accede a ellos.
- **El Proveedor es el encargado.** Trata los datos solo por cuenta del Colegio, siguiendo sus instrucciones y solo para prestar el Servicio.

## 2. Qué datos se tratan

| De quién | Qué datos |
|---|---|
| Funcionarios | Nombre, correo institucional, cursos y asignaturas, permiso de administración. La contraseña y el PIN se guardan solo como huella cifrada, nunca en texto. |
| Estudiantes | RUT, nombre, curso, correo (opcional). |
| | Notas y evaluaciones. |
| | Tipo de apoyo (PIE, PACI, evaluación diferenciada u otro), asignaturas y medidas de apoyo. |
| | Anotaciones de conducta según el reglamento del Colegio. |
| | Registro de entrevistas con estudiantes y apoderados. |
| | Orden de la sala y de la lista. |
| Apoderados | Solo lo que el profesor anote en el registro de entrevistas, por ejemplo quién asistió y los acuerdos. |

**Datos de niños, niñas y adolescentes.** Casi todos los datos son de menores de edad. Por eso las partes acuerdan cuidados especiales:

- El Servicio **no tiene campos para diagnósticos ni datos de salud**, y advierte que no se escriban.
- El RUT de los estudiantes no llega al navegador de los profesores: se usan identificadores cifrados.
- Solo la administración del Colegio ve el RUT.
- Los correos de aviso de anotaciones no incluyen el RUT.

## 3. Para qué se usan

Los datos se usan solo para prestar el Servicio:

- registrar y mostrar notas;
- apoyar a los estudiantes que lo necesitan;
- organizar la sala;
- registrar anotaciones y entrevistas;
- avisar las faltas graves a las personas que el Colegio indique;
- enviar códigos de acceso.

El Proveedor **no** usa los datos para publicidad, para hacer perfiles ni para entrenar modelos, ni los vende o cede a terceros.

## 4. Medidas de seguridad

- **Una base de datos por colegio:** separada de las de otros clientes.
- **Conexión cifrada (HTTPS)** siempre.
- **Contraseñas protegidas:** se guardan con PBKDF2 y sal propia. Después de varios intentos fallidos hay bloqueo, y el PIN se borra tras 5 intentos fallidos.
- **Sesiones:** firmadas y con vencimiento.
- **Acceso por cuenta:** cada profesor ve solo sus cursos. El profesor jefe ve su curso. Solo la administración ve todo.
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
2. Luego borra la base de datos del Colegio y sus copias dentro de **[30] días**.
3. El Proveedor confirma el borrado por escrito.

No guarda copias, salvo las que una ley le obligue a conservar.

&nbsp;

| Por el Encargado | Por el Responsable |
|---|---|
| Nombre: | Nombre: |
| Firma: | Firma: |
