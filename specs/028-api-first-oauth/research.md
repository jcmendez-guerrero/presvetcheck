# Research: API como puerta principal, con contrato OpenAPI y acceso OAuth

Fase 0 de [plan.md](plan.md). Lo marcado con ⚠ no está documentado por Microsoft y se comprueba en el entorno de
pruebas antes de abrir el acceso (R12).

## R1. Quién emite los accesos

- **Decision**: Entra ID para los tres casos. Personas: igual que hoy. Agentes: código de autorización con PKCE en nombre
  de la persona. Servicios: identidad gestionada de Azure.
- **Rationale**: ADR-06 ya lo eligió. La API solo comprueba; no guarda contraseñas ni emite accesos (FR-009, FR-015).
- **Alternatives considered**: servidor OAuth propio (descartado en ADR-06). Alta dinámica de clientes: Entra no admite
  RFC 7591, y su alternativa (_Client ID Metadata Documents_) está en vista previa y no se recomienda en producción, así
  que cada agente se registra a mano.

## R2. Distinguir persona, agente y servicio

- **Decision**: una función pura `clasificarIdentidad(claims, clientIdPropio)`, la misma para la cabecera `Authorization`
  y para la que inyecta Container Apps:

  | Condición, en este orden                                                                                   | Identidad  |
  | ---------------------------------------------------------------------------------------------------------- | ---------- |
  | `idtyp = app`, o hay `azp` y no hay `scp`                                                                  | servicio   |
  | hay `scp` y `azp` es otra aplicación                                                                       | agente     |
  | hay `scp` y `azp` es la propia app                                                                         | persona    |
  | cabecera de Container Apps de una sesión del navegador: ninguno de esos datos, con su nombre corto o largo | persona    |
  | cualquier otra cosa                                                                                        | se deniega |

- **Rationale**: en un acceso delegado, `roles` lleva los roles de la persona, y en uno de aplicación los que se hayan
  asignado a esa aplicación. Mirar solo `roles`, como hoy, confunde a los tres. Aplicarla también a la cabecera de
  Container Apps cubre el caso ⚠ de que la plataforma no reenvíe `Authorization`: un agente nunca pasaría por persona.
- **Nombres largos**: la cabecera de la plataforma puede traer los datos con otro nombre, como ya pasa hoy con `oid` y los
  roles (`usuarioDesdePrincipal`). `azp` (también `appid`), `scp` e `idtyp` se leen con todos los nombres que se observen
  en R12. Sin eso, un agente cuya cabecera use nombres largos pasaría por persona.
- **Al publicarlo en `np`** hay que comprobar que entra la sesión real de un navegador (R12): si trajera algo que esta tabla no
  reconoce, nadie podría entrar.
- **Registro en Entra**: accesos v2 (`requestedAccessTokenVersion = 2`), _claim_ opcional `idtyp` activado, y un rol
  `servicio` solo para aplicaciones, distinto de los de personas, como recomienda Microsoft.
- **Consecuencia**: un _id token_ enviado como `Bearer` deja de valer. La app web lo enviaba si la plataforma guardaba los accesos (_token
  store_); ya no: entra con la sesión, y la plataforma la identifica en su cabecera.

## R3. Alta, baja y permisos de los clientes

- **Decision**: tabla `cliente_api`, consultada en cada petición, sin caché. Se gestiona con `GET` y
  `PUT /api/admin/clientes`, solo administración con doble factor y con apunte en `audit_event`.
- **Rationale**: la baja surte efecto al momento (FR-014). Confiar en Entra no bastaría: los accesos de una identidad
  gestionada pueden guardarse unas 24 horas y no se pueden refrescar antes. Los identificadores no se versionan, porque
  el repositorio es público.
- **Personas que pierden el acceso**: sus agentes caen al caducar el acceso, entre 60 y 90 minutos por defecto. MUST NOT
  configurarse en la empresa una duración mayor.
- **Alternatives considered**: variable de entorno con la lista (sin rastro ni último uso); roles de Entra por área
  (tardan en retirarse y duplican el registro).

## R4. Qué puede hacer cada cliente

- **Decision**: un único mapa en `apps/api/src/acceso.ts`, con una entrada por operación abierta: área y modo (leer o
  escribir). Lo que no está en el mapa es de personas. La lista completa está en
  [contracts/acceso.md](contracts/acceso.md).
- **Rationale**: se revisa en un fichero y falla cerrado (FR-008, FR-017c). Un agente pasa además por el `requiereRol` de
  siempre con los roles de su persona, de modo que tiene la intersección (FR-013).
- **En Entra** hay dos permisos delegados, `datos.leer` y `datos.escribir`, que son lo que la persona acepta.
- **Personas**: un _hook_ `onRoute` impide arrancar si una ruta no pública no declara roles o `soloIdentidad`.

## R5. Interruptor

- **Decision**: una variable, `API_CLIENTES` = `off` (por defecto) | `lectura` | `escritura`.
- **Rationale**: cubre los dos interruptores de FR-016 sin combinaciones sin sentido.

## R6. Contrato completo y siempre al día

- **Decision**: seguir generándolo desde las rutas (`pnpm --filter @mmx/api openapi`).
  - `operationId` se deriva del método y la ruta en el `transform` de Swagger: estable y sin escribir 129 a mano.
  - Errores, roles (`x-roles`), área (`x-area`) y modo (`x-modo`) se añaden en ese mismo `transform`. Una operación sin
    `x-area` está reservada a personas.
  - Ninguna ruta de `/api` puede ocultarse del contrato, salvo la que lo sirve: así la pantalla no tiene vías ajenas a él
    (FR-006).
  - CI regenera el fichero y falla si cambia. `oasdiff` compara con la rama base y falla ante un cambio incompatible que
    no esté en su lista de excepciones, donde se declara.
  - Retirada con 90 días: `deprecated` y fecha en `x-sunset`.
- **Rationale**: ninguna dependencia nueva en la app; `oasdiff` solo en CI, fijado por SHA como las demás acciones.
- **Alternatives considered**: escribir el contrato a mano y generar el código (reescribir 129 rutas que funcionan).

## R7. Describir las respuestas sin romper la pantalla

- **Riesgo**: al declarar una respuesta, el serializador **quita** los campos no descritos. Un olvido haría desaparecer un
  dato de la pantalla sin error.
- **Decision**: en `NODE_ENV=test` el serializador compara y **falla** si el manejador devuelve un campo no descrito; en
  producción lo quita (FR-003). Un test lista las operaciones aún sin respuesta descrita y esa lista solo puede menguar.
- **Fechas**: varios servicios devuelven `Date`, que `z.string()` rechaza. Un ayudante `FechaHora` las convierte a texto
  ISO. Si una respuesta no cumple su esquema, la petición falla: por eso el orden por áreas del plan.

## R8. Datos personales: marcar, omitir y comprobar

- **Decision**: cada texto del contrato lleva `.meta({ personal })` con `false`, `'titular'`, `'profesional'` (veterinario
  y personal) o `'libre'`. Los uuid también se marcan, porque muchos señalan a una persona. Números, fechas,
  enumerados y booleanos no son personales por su tipo salvo que se marquen. Un `preSerialization` recorre esquema y valor, y para agentes y servicios omite lo marcado y **también lo no
  marcado**; añade `X-Datos-Omitidos: personales`.
- **Rationale**: falla cerrado en ejecución y, además, un test falla si hay un texto o uuid sin marcar o un campo de tipo libre
  (`unknown`, `any`, `record` sin esquema) en una operación abierta. En el contrato, los campos personales dejan de ser
  obligatorios y llevan `x-personal`, para que un cliente generado acepte su ausencia.
- **Entrada**: el mismo recorrido rechaza campos `titular` o `profesional` enviados por un cliente. En los `libre` se
  rechaza un DNI o NIE con `contieneDni()`, que ya aporta specs/023.
- **Búsquedas**: se abren antes que la escritura, así que no esperan a specs/023: se rechaza la búsqueda si toda ella o
  alguna de sus palabras es un DNI o NIE según `dniNieValido()`, que ya existe. Un lote con esa misma forma y letra
  también se rechazaría; es muy improbable y se acepta.
- **Buscar tickets**: el TPV busca también en las observaciones. Un cliente solo recibe los tickets cuyo **número**
  contiene lo buscado; si no, podría averiguar si existe un nombre aunque no se le entregue el texto.
- **Alternatives considered**: clasificar por nombre de campo (`nombre` es a la vez medicamento y propietario); una API
  aparte para clientes (dos contratos que mantener).

## R9. Rastro

- **Decision**: tabla nueva `acceso_api`, de solo inserción, con dos usos: cada petición de un cliente automático
  (FR-030) y cada lectura por una persona de datos del titular (FR-027). Se escribe antes de enviar la respuesta; si
  falla, no se entrega. Las escrituras siguen además en `audit_event`.
- **Rationale**: `audit_event` se encadena con un bloqueo global; meter ahí cada lectura frenaría las dispensaciones
  (SC-008) y esa tabla nunca se purga. El recorrido de R8 ya sabe si la respuesta llevaba datos del titular; imágenes y
  ficheros se declaran en la ruta.
- **Conservación**: 1 año, como el asistente, con `retention-sweep`. **Por confirmar** al revisar el RAT.

## R10. Quién consta como autor

- **Decision**: el identificador de `ctx(req)` pasa a ser `agente:{clave}:{oid}` o `servicio:{clave}`. El de las personas
  no cambia.
- **Rationale**: los apuntes de auditoría y los campos `empleado`, `creadoPor` e `historial` atribuyen bien sin tocar
  cada sitio, y la marca «preparado por» de FR-017e sale de `audit_event`.
- **Cuidado**: el registro oficial de entradas enseña `recepcion.empleado`. Al finalizar una recepción creada por un
  cliente, ese campo pasa a ser la persona que la finaliza, que es quien responde de ella. Sus líneas igual.

## R11. Repeticiones, versiones y límite

- **Repeticiones**: cabecera `Idempotency-Key` obligatoria en los `POST` que escriben. Tabla `idempotencia_api`: se
  inserta la clave antes de actuar y se guarda la respuesta. Misma clave y mismo contenido: misma respuesta. Un `4xx`
  libera la clave; un fallo ambiguo la deja «en curso» y no se reintenta solo, igual que el outbox. Quien llama lo
  resuelve leyendo el registro: si el cambio no está, repite con una clave nueva.
- **Versiones**: columna `version` en `recepcion` y `pedido_pendiente`. Se entrega en `ETag`, y además como campo
  `version` en las listas, porque un pedido solo se puede leer en la lista. El cliente la devuelve en `If-Match`. Un `UPDATE … WHERE estado = 'ABIERTA' AND version = …` la comprueba e incrementa en la transacción. Las
  personas no la envían, pero sus cambios también la incrementan. Cierra además una carrera que existe hoy: editar una
  línea mientras otra persona finaliza.
- **Límite**: se cuentan las filas del último minuto en `acceso_api`. Vale para las dos réplicas que puede haber y no
  añade dependencias. Una ráfaga simultánea puede pasarse por las peticiones que aún no han terminado; se acepta.

- **Tickets**: vincular y desvincular guardan hoy el cambio y su apunte por separado; pasan a una sola transacción.

## R12. Container Apps ⚠

**Primero, al publicar R2 en `np`**: comprobar que una sesión normal de navegador entra. Si se rechaza, el registro
técnico dice los nombres de los datos que trae la cabecera de la plataforma, nunca los valores (`quickstart.md`, 7).

Después, para abrir el acceso de clientes:

Microsoft no documenta, para Container Apps, tres cosas que hay que probar en `np` con un acceso real de otra
aplicación y uno de una identidad gestionada:

1. si se admiten accesos de otras aplicaciones con `allowedApplications` sin definir (la documentación apunta a que sí);
2. si `Authorization` llega a la app, y con qué nombres vienen los datos en la cabecera de la plataforma;
3. si una petición sin acceso que no viene de un navegador recibe `401` o una redirección al inicio de sesión.

- **Decision**: probarlo **antes** de construir el acceso de clientes. Si 1 falla, se añade la lista en Bicep como
  parámetro no versionado. Si 2 falla, R2 funciona igual con la cabecera de la plataforma, siempre que incluya `azp` y
  `scp`; si no los incluye, hay que replantear la entrada de clientes. En ningún caso se relaja la comprobación.

## R13. Consultas que faltan

- **`GET /api/recetas`**: hoy no hay lista. Filtros por fecha y estado, por partes. specs/024 trabaja en una búsqueda
  parecida en otra rama: si se fusiona antes, se amplía la suya.
- **`GET /api/movimientos`**: los registros actuales son tablas de celdas sin nombre de campo, que ni se pueden describir
  ni filtrar por dato personal. La nueva devuelve los mismos movimientos de `RegistrosService` con campos; los registros
  actuales siguen para personas. Máximo un año por petición y 100 filas por parte.

## R14. Fallos de hoy que se corrigen de paso

- Un servicio con rol de persona pasaría por persona (R2).
- Eliminar una línea de recepción no deja apunte, y añadir o acumular la de un medicamento tampoco. Hacen falta para
  FR-017d y SC-005c.
- Las imágenes de recetas se guardan 5 minutos en el navegador; pasan a `no-store` (FR-029).
- `/api/docs` y `/api/openapi.json` dejan de ser públicas. La autenticación debe registrarse **antes** que Swagger para
  cubrirlas; lo comprueba un test.

## R15. Psicótropos en todas las áreas

- **Decision**: `psicotropos:leer` se exige en existencias, recetas, recepciones, pedidos, retiradas, trazabilidad,
  pendientes, conciliación y movimientos. Sin él se omiten esas líneas y la respuesta lleva `psicotroposOmitidos: true`;
  una consulta sobre un único medicamento psicótropo da `PERMISO_INSUFICIENTE`. Escribir sobre uno también lo exige. Si no
  consta si un medicamento lo es, se trata como si lo fuera.
- **Rationale**: exigirlo solo en el registro se salta mirando otra área.
- **Alternatives considered**: solo en el registro (más simple, pero el permiso no protegería nada).

## Fuentes (learn.microsoft.com, consultadas el 2026-12-22)

- `entra/identity-platform/access-token-claims-reference`, `optional-claims-reference`, `claims-validation`
- `entra/identity-platform/scenario-protected-web-api-verification-scope-app-roles`, `configurable-token-lifetimes`
- `entra/identity/managed-identities-azure-resources/managed-identity-best-practice-recommendations`
- `entra/agent-id/client-id-metadata-documents`
- `azure/container-apps/authentication`, `authentication-entra`; `azure/app-service/configure-authentication-provider-aad`
