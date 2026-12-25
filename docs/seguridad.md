# Seguridad de la intranet y la app

*Para la dirección, el sostenedor o la persona de informática del colegio. Explica cómo se cuidan los datos de los estudiantes y qué le toca a cada uno.*

## Lo esencial

- **Cada colegio tiene su propio servidor y su propia base de datos.** Los datos de un colegio nunca se mezclan con los de otro.
- **Ninguna inteligencia artificial recibe datos del colegio.** Las notas, los nombres y los RUT no se mandan a ningún servicio de IA. Al programar se usaron herramientas de IA, y por eso mismo el sistema se ataca a sí mismo antes de publicarse: en cada versión se repiten ataques simulados con colegios inventados. Si uno resulta, la versión no se publica.
- **El RUT de los estudiantes no llega al computador de los profesores.** Solo lo ve la administración del colegio.

## Qué podría pasar y cómo se evita

| Riesgo | Cómo se cuida |
|---|---|
| Alguien adivina una contraseña | Tienen que ser de 10 letras o más y no se aceptan las típicas. Con 5 errores hay que esperar, y cada vez más. Vale igual si prueban cientos al mismo tiempo. |
| Alguien consigue la contraseña de la dirección ([así empezó](https://www.edweek.org/technology/what-schools-should-know-about-the-powerschool-data-breach/2025/01) la filtración de PowerSchool, una plataforma escolar de Estados Unidos, en 2024) | Con la contraseña no basta: en un equipo nuevo se pide además un código que llega al correo. El correo avisa que alguien la escribió. El colegio puede pedírselo a todos los profesores. |
| Queda abierta la sesión en la sala de profesores | Al marcar «Este computador lo usan otras personas», la sesión se cierra al cerrar la pestaña o a los 30 minutos sin uso, y no quedan datos en el equipo. La administración pide la contraseña una vez al día. |
| Un profesor mira cursos que no son suyos | El servidor revisa el permiso en cada pedido, no solo en la pantalla. Las entrevistas las ven solo quien las escribió y la jefatura confirmada por la administración. |
| Una familia mira datos de otra | El código de cada estudiante abre solo sus datos. El RUT solo no sirve, y la app nunca dice si un RUT es de un estudiante del colegio. |
| Alguien esconde código en un texto, una foto o un archivo | Todo texto se muestra como texto. Los archivos se revisan por dentro y se entregan aislados. Además, el navegador tiene orden de no correr nada de afuera ni mandar datos a otros sitios. |
| Llega un Excel hecho para dañar | Se abre en un proceso aparte, que no ve la página, ni la sesión, ni la red, y que se corta si se demora. De ahí solo salen textos y números. |
| Se filtra una copia de la base de datos | Las contraseñas no se guardan, solo una huella que no se puede revertir. Los códigos de las familias están cifrados. La llave vive fuera de la base: con la copia no se puede entrar. |
| Se borra o se cambia algo por error | Se guarda una copia antes de cada cambio y otra completa cada noche. Todo cambio de la administración queda con nombre y hora. |

## Qué le toca al colegio

1. **Activar la verificación en dos pasos** en los correos institucionales, sobre todo en los de dirección y administración. Quien entra a ese correo puede pedir una contraseña nueva.
2. **Dar «Administración» solo a quien la necesita**, idealmente dos personas. Nadie comparte cuentas.
3. **Sacar de la lista a quien deja el colegio** el mismo día (*Administración › Profesores › Sacar*). Se cierran sus sesiones al instante.
4. **Marcar la casilla** «Este computador lo usan otras personas» en la sala de profesores, la biblioteca y las salas.
5. **Cuidar el respaldo y las hojas de códigos.** El respaldo trae RUT y notas: guárdalo en un lugar con acceso restringido, no en un pendrive ni en un correo.
6. **No escribir diagnósticos ni datos de salud** en ningún campo.

## Si pasa algo

- **Alguien pudo ver una contraseña:** en la entrada, «Primera vez u olvidé mi contraseña». Al crear la nueva se cierran las sesiones abiertas en todos los equipos.
- **Llegó un código que nadie pidió:** no se lo des a nadie y cambia la contraseña.
- **Una familia perdió su código:** *Administración › App › Cambiar*. El anterior deja de servir.
- **Hay sospecha de que se vieron datos:** mira el registro (*Administración › Respaldo*) y avísale al proveedor. El plazo para que el proveedor avise de un incidente está en el anexo de tratamiento de datos.

## Lo que esto no cubre

- **Un equipo con virus o un correo robado.** Quien controla el computador de una persona ve lo mismo que ella.
- **Lo que se copia afuera.** Una planilla descargada o una foto de la pantalla ya no están bajo el control de la intranet.
- **Las bibliotecas de otros.** Hay una sola: la que abre los Excel (SheetJS 0.18.5, igual byte a byte a la oficial). Tiene dos fallas publicadas ([una](https://github.com/advisories/GHSA-4r6h-8v6p-xvw6) y [otra](https://github.com/advisories/GHSA-5pgg-2g8v-p4x9)); por eso corre aislada, y los ataques simulados las prueban en cada versión.
- **Una auditoría externa.** Los ataques simulados los hace quien desarrolla el sistema. Si el colegio lo exige, se puede contratar una revisión independiente.
