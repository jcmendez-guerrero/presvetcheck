# Research: DNI visible al introducir los datos y enmascarado después

## R1. Cuándo termina la introducción de datos

- **Decision**: la ficha se tapa si la receta tiene primera dispensación **y** su registro no está pendiente. Pendiente
  es `confirmacion.registroDiferido` verdadero y `registroCompletadoAt` nulo.
- **Rationale**: es el criterio que ya usan la columna «Registro» de los informes (`packages/reports/src/datos.ts`), la
  lista de Pendientes y `tras-dispensar.tsx`. Pendientes exige además que la receta siga dispensada; aquí no, porque
  anular no cambia la regla (spec, casos límite).
- **Alternatives considered**: destapar solo en la pantalla (el DNI completo tendría que llegar siempre al navegador);
  una ruta aparte para el registro (duplica la ficha y las dos pantallas ya usan esta); una columna nueva (el dato existe).

## R2. Un registro cerrado no se reabre

- **Decision**: en `confirmar`, si `primeraDispensacionAt` no es nulo, `registroDiferido` solo puede seguir siendo
  verdadero si ya lo era. Un borrador lo conserva; una confirmación puede cerrarlo, pero no abrirlo.
- **Rationale**: el valor llega en la petición. Con R1, enviarlo como verdadero en una receta sin registro pendiente
  destaparía el DNI, contra FR-005. Si el registro ya se completó, `registroCompletadoAt` lo impide.
- **Por qué no se mira el estado**: hoy la protección de los borradores solo actúa con `DISPENSADA_PARCIAL`. Al anular
  toda la entrega, la receta vuelve a `CONFIRMADA`, pero conserva `primeraDispensacionAt`. El borrador que la pantalla
  guarda sola lleva `registroDiferido: false`: quitaría el registro pendiente y taparía el DNI en plena revisión.
- **Alternatives considered**: ignorar siempre el valor recibido (impediría cerrarlo al confirmar, como hoy); borrar
  `primeraDispensacionAt` al anular (de esa fecha dependen la validez y la regla de `specs/023`).

## R3. El guardado no cambia

- **Decision**: `conservarDni` sigue actuando desde la primera dispensación, también con el registro pendiente.
- **Rationale**: un DNI completo pasa sin cambios. Si alguien guarda una ficha que se abrió enmascarada antes de este
  cambio, la máscara se sigue reconociendo y se conserva el original (FR-006).
- **Alternatives considered**: usar la condición de R1 (una ficha abierta antes del despliegue guardaría la máscara).

## R4. Otras salidas del DNI

- **Decision**: no se tocan.
- **Rationale**: `enmascararFicha` solo se usa en `GET /api/recetas/:id`. Los registros y reportes enmascaran en
  `packages/reports/src/datos.ts` sin mirar el estado del registro, y la evaluación no devuelve el DNI. Una prueba lo fija
  con el registro pendiente (FR-008).

## R5. Formularios y textos

- **Decision**: no se cambia ningún campo; solo la ayuda de `revision.tsx` y la de `secciones.ts`.
- **Rationale**: los campos de venta, psicótropo, alta manual y oposición ya enseñan lo que se escribe. El alta manual
  pide todos los datos antes de guardar, así que no queda pendiente y sigue tapándose al registrar la entrega.

## R6. El DNI en el navegador después de guardar

- **Decision**: no se añade nada.
- **Rationale**: las pantallas del registro no conservan la ficha al salir (`gcTime: 0`) y la vuelven a pedir al entrar.
  Si se quedan abiertas para leer avisos, enseñan lo que la persona acaba de comprobar (spec, casos límite).
