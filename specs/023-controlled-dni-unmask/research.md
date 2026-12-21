# Research: Consulta justificada del DNI completo

Comprobado en el código el 2026-12-19, sobre `8891572`.

## R1. Dónde se guarda el rastro

- **Decisión**: en `audit_event`, con `appendAudit`. Tres acciones nuevas: `dni_consulta`, `dni_exportacion` y
  `dni_denegado`. Sin tabla ni migración nuevas.
- **Motivo**: ya es de solo inserción (triggers y permisos revocados), va encadenada con hashes que el job semanal
  verifica y no se purga. Es lo que piden FR-014, FR-015 y FR-017.
- **Textos libres**: `appendAudit` tapa los DNI y NIE de `motivo`, `nota`, `explicacion`, `referencia` y `destinatario`
  antes de calcular el hash. No toca lotes, albaranes ni identificadores, porque dañaría la trazabilidad.
- **Pendiente**: un nombre escrito a mano no se detecta y el apunte no caduca, mientras que la constitución pide borrar los
  datos personales a los 5 años. Lo decide quien lleva la protección de datos (T045).
- **Alternativa descartada**: tabla `consulta_dni`. Repetiría las mismas garantías con otra migración y otros triggers.
- **Nota**: los apuntes antiguos `exportar_dni_completo` también se enseñan en la lista, como «sin motivo registrado».

## R2. Orden entre el apunte y la entrega

- **Decisión**: preparar el dato en memoria, confirmar la transacción del apunte y solo entonces responder. Si el apunte
  falla, la petición falla y no sale nada.
- **Motivo**: así el número de DNI del apunte es el real y no hay apuntes de ficheros que no se pudieron generar. Un
  corte durante la descarga deja el apunte, que es el error seguro.

## R3. Forma de la API

- **Decisión**: rutas nuevas bajo `/api/registros/dni`, con `POST` para consultar y exportar. Se elimina `dniCompleto` de
  `GET /api/registros/salidas`.
- **Motivo**: con `GET`, la referencia del requerimiento quedaría en direcciones e historiales. Al quitar el parámetro,
  no queda ninguna forma de exportar sin motivo (FR-010). No lo usa ninguna pantalla. Quien aún lo mande recibe el DNI
  enmascarado, porque el esquema ignora los parámetros desconocidos.
- **Alternativa descartada**: añadir motivo y referencia al `GET` actual.

## R4. Permisos e intentos denegados

- **Decisión**: `ConsultaDniService.exigirPermiso` comprueba rol `admin` y doble factor antes de validar el cuerpo
  (`preValidation`). Si falla,
  guarda `dni_denegado` y lanza `PROHIBIDO`.
- **Motivo**: `requiereRol` como `preHandler` corta antes de poder dejar rastro (FR-016).
- Si el propio apunte de la denegación falla, la petición se deniega igualmente.

## R5. Lista de motivos

- **Decisión**: `config/rules/motivos-dni.v1.yaml`, añadido a `RULE_FILES` con su esquema zod. El apunte guarda el código
  del motivo y la versión `motivos-dni.v1@hash`.
- **Motivo**: la constitución pide las reglas legales en `config/rules`, versionadas y fuera de la interfaz (FR-004).
- **Efecto**: cambia la versión compuesta de las reglas que se guarda en cada evaluación, como con cualquier fichero
  nuevo. No cambia ninguna decisión de dispensación.

## R6. DNI en los textos del formulario

- **Decisión**: `contieneDni(texto)` en `packages/domain/src/dni.ts`: forma de DNI o NIE **con letra**, con separadores
  opcionales, también pegado a una palabra, y sin exigir que la letra sea correcta. Los dos patrones se mueven desde `packages/assistant/src/pii.ts`,
  que pasa a importarlos.
- **Motivo**: un número de ocho cifras sin letra puede ser un expediente y no debe rechazarse.
- **Límite**: `1234-5678-Z` no cuenta, porque es también la forma de un expediente. No detecta nombres ni pasaportes; por eso el formulario pide no escribirlos.

## R7. Ficha de la receta: todos los sitios por los que sale el DNI

`GET /api/recetas/:id` devuelve hoy el DNI en cuatro sitios: `confirmacion.titular.dni`, `extraido.titular.dni`,
`extraccion.receta.titularDni` (valor y evidencia) y `extraccion.ocrTexto`.

- **Decisión**: la ruta, no `RecetasService.obtener`, aplica `enmascararFicha` cuando `primeraDispensacionAt` no es nulo.
  Los campos de DNI pasan por `maskDni`. En la extracción, además, se enmascara en todos los textos cualquier DNI o NIE y
  cualquier grupo aislado de ocho cifras, porque el OCR puede perder la letra.
- **Motivo**: `DispensacionesService` llama a `obtener` por dentro y necesita el dato real. `primeraDispensacionAt` se
  pone en la primera entrega y no se quita al anular, justo lo que pide la especificación.
- **Efecto aceptado**: un número de ocho cifras que no sea un DNI también se verá enmascarado en el texto leído; sigue
  en la imagen.

## R8. No perder el DNI al guardar una ficha enmascarada

- **Decisión**: función pura `resolverDni(recibido, guardado, mascara)`, solo tras la primera dispensación: si `recibido`
  es `mascara`, conserva
  `guardado`; si contiene `*` y no coincide, error `DNI_INVALIDO`; en otro caso, usa `recibido`. Se aplica en
  `completarRegistro` **y en `confirmar`**.
- **Motivo**: `confirmar` solo rechaza `DISPENSADA`, así que una receta `DISPENSADA_PARCIAL` se puede volver a confirmar y
  guardaría `****5678Z` encima del DNI.
- La web no debe avisar de «letra incorrecta» cuando el campo lleva la máscara sin tocar.

## R9. Cómo sabe la pantalla qué filas tienen DNI

- **Decisión**: `Tabla` gana un campo opcional `salidasConDni: (string | null)[]`, paralelo a `filas`, con el id de la
  salida si tiene algún DNI. Solo se rellena en JSON, para administración, en «Ver salidas» y «Todas las salidas».
- **Motivo**: las filas son matrices sin id. CSV y XLSX no leen el campo, así que no cambian (SC-006).
- **Con `specs/020`**: su tabla filtra y ordena en el navegador, por lo que el id debe seguir a la fila original y no a
  la posición en pantalla.

## R10. DNI de quien retira un psicótropo

- **Decisión**: `Salida` gana `dniRetira` y `tieneDni`. Solo la exportación nueva enseña la columna «DNI DE QUIEN RETIRA».
- **Motivo**: el dato ya se guarda cifrado en `dispensacion.dni_retira_enc`; falta leerlo.

## R11. Volver a enmascarar a los 2 minutos

- **Decisión**: el DNI vive solo en el estado del diálogo, con un temporizador de 120 s; no pasa por la caché de consultas
  de la web. Las respuestas llevan `Cache-Control: no-store`.
- **Motivo**: cerrar el diálogo o cambiar de pantalla lo desmonta y borra el dato.

## R12. Orden respecto a `specs/020`

- **Decisión**: implementar sobre `main` cuando `020-registries-table-navigation` esté fusionada. El servidor se puede
  hacer antes.
- **Motivo**: 020 sustituye la tabla de `registros.tsx` por `<TablaRegistro/>`, con una columna de acciones donde encaja
  «Ver DNI completo».

## R13. Otros documentos de identidad

- **Decisión**: `documentoValido(valor, tipo)` en el dominio, con tipo `DNI`, `NIE` u `OTRO`. La API lo recibe en
  `propietario.tipoDocumento` y `tipoDocumentoRetira`; sin tipo, admite DNI o NIE como antes. No se guarda el tipo: no hay
  migración, y un DNI o NIE se reconoce por su forma.
- **Motivo**: sin esto, una persona con pasaporte no podía comprar online ni retirar un psicótropo.
- **Límite**: de un pasaporte no se puede comprobar si es correcto. La máscara nunca enseña más de la mitad del número.

## R14. Registros técnicos

- **Decisión**: cada línea del log de la API (`hooks.streamWrite` de pino) y de los jobs pasa por `taparDnis`, además de las
  claves ya redactadas.
- **Motivo**: la redacción por clave no ve un DNI dentro de un mensaje o de una dirección.

## R15. Nombre de quien consulta

- **Decisión**: en la tabla existente `usuario`, que se crea o actualiza con cada consulta, exportación o intento
  denegado. El apunte solo guarda el id. `retention-sweep` borra los nombres sin actividad en 5 años.
- **Motivo**: el apunte no se puede corregir ni borrar, y un nombre sí debe poder corregirse y tener un plazo (FR-015a).
- **Efecto**: los apuntes antiguos se enseñan con el nombre actual y, borrado el nombre, con el id.
- **Pendiente**: quien lleva la protección de datos confirma el plazo y lo añade al Registro de Actividades de
  Tratamiento (T045).
- **Alternativa descartada**: el nombre dentro del apunte. Quedaría para siempre.
