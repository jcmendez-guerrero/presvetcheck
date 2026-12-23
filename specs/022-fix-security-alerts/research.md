# Research: Corrección de las alertas de seguridad abiertas

**Fecha**: 2026-12-22 · **Spec**: [spec.md](./spec.md)

Todo se ensayó en una copia desechable de `origin/main`, con Node 22.23.3 y pnpm 9.15.9, sin tocar el repositorio.

## R1 — Cómo corregir cada dependencia

**Decisión**:

| Librería        | Vía (orden de la ADR-16)     | Cambio                                         | Resultado     |
| --------------- | ---------------------------- | ---------------------------------------------- | ------------- |
| vite            | 1. Dependencia directa       | `^6.4.5` → `^6.4.6` en `apps/web/package.json` | 6.4.6         |
| cross-spawn     | 2. Refrescar el bloqueo      | —                                              | 7.1.2         |
| semver          | 2. Refrescar el bloqueo      | —                                              | 7.8.6 y 6.3.2 |
| fast-xml-parser | 2. Refrescar el bloqueo      | —                                              | 5.12.1        |
| glob            | 4. Ajustar el forzado EXC-04 | `glob@>=10 <14.0.6` → `^14.0.6`                | 14.0.8        |
| minimatch       | 4. Ajustar el forzado EXC-05 | `minimatch@>=9 <11.0.8` → `^11.0.8`            | 11.0.10       |
| unzipper        | 4. Forzado nuevo EXC-08      | `unzipper@<0.12.5` → `^0.12.5`                 | 0.12.5        |

**Motivo**: la auditoría local pasa de 14 avisos a 0 (el resumen de `pnpm audit` cuenta 15) y solo hace falta un forzado nuevo. Las copias de glob 7 y de minimatch 3 y
5 no están afectadas por ningún aviso vigente y no se tocan.

**Alternativas descartadas**:

- Fusionar los PR abiertos de Dependabot: mezclan actualizaciones que no son de seguridad.
- Subir a cross-spawn 8, glob 15 o @fastify/static 11: saltos de versión mayor que ninguna corrección exige.

## R2 — Cómo refrescar el bloqueo sin cambios ajenos

**Decisión**: añadir forzados temporales para las librerías refrescadas, ejecutar `pnpm i --lockfile-only`, quitarlos y
volver a instalar. pnpm conserva las versiones ya bloqueadas porque cumplen el rango del paquete que las pide.

**Motivo**: `pnpm update -r --depth Infinity <paquetes>` solo corrigió vite y además modificó decenas de entradas de Babel.
Con los forzados temporales, los cambios se limitan a las librerías afectadas, a lo que ellas traen y a la eliminación
de copias duplicadas (p. ej. rollup).

**Alternativa descartada**: dejar los forzados fijos. Obligaría a mantener tres excepciones que no hacen falta.

## R3 — unzipper y la librería de hojas de cálculo

**Decisión**: forzar unzipper 0.12.5 y no descartar el aviso.

**Hallazgos**:

- exceljs 4.4.0 es la última versión y pide `^0.10.11`, así que solo queda forzarla.
- exceljs solo usa unzipper en su lector por _streaming_ (`lib/stream/xlsx/workbook-reader.js`). El repositorio no lo usa:
  la importación (`packages/reports/src/importar.ts`) llama a `xlsx.load`, que usa JSZip. El código vulnerable no se
  alcanza hoy con datos externos.
- unzipper 0.12 incluye un `require('@aws-sdk/client-s3')` opcional, solo para leer ZIP de S3. Como `exceljs` acaba dentro
  de los paquetes compilados de la API y del _worker_, `pnpm build` falla: no encuentra esa librería. Se resuelve
  declarándola externa (`external: ['@aws-sdk/client-s3']`) en `apps/api/tsup.config.ts` y `apps/worker/tsup.config.ts`.
  Con ese cambio la compilación pasa y ambos paquetes cargan sus módulos; la llamada queda dentro de una función que el
  repositorio no usa.
- Con 0.12.5, tanto `xlsx.load` como el lector por _streaming_ leen bien un libro de 500 filas.

**Alternativas descartadas**: instalar el SDK de AWS (librería pesada que no se usa); descartar el aviso (la ADR-16 solo lo permite si no hay corrección alcanzable, y la hay);
sustituir exceljs (desproporcionado).

## R4 — Excepciones caducadas

**Decisión**: retirar EXC-01 y EXC-06, y vaciar la lista de avisos ignorados de la integración continua.

**Motivo**:

- EXC-01: GHSA-gcqx-w48m-w2h4 (deepmerge) se retiró el 2026-11-16.
- EXC-06: GHSA-g3hv-75wg-m249 afecta ahora a `minimatch >= 7.0.0, < 11.0.1`. Las copias 3.1.5 y 5.1.9 quedan fuera.

Al no quedar descartes vigentes, se elimina `allow-ghsas` de los tres pasos del job `dependencias`.

## R5 — Alerta #8 de CodeQL (`parseFraccion`)

**Decisión**: eliminar los tres `replace`/`trim` posteriores a `normalizeText` y dejar
`const limpio = normalizeText(texto)`.

**Motivo**: `normalizeText` (`packages/shared/src/text.ts`) ya sustituye por espacios todo lo que no sea letra, cifra o
`% / . , + -`, colapsa los espacios y recorta. La expresión señalada nunca recibe un paréntesis: es código muerto. Por
separado sí es cuadrática (3,9 s con 100 000 «(»), pero dentro de la función no se puede provocar.

**Comprobación**: 300 000 textos aleatorios (paréntesis, separadores, Unicode de compatibilidad y vocabulario del
Nomenclátor) dan el mismo resultado antes y después, y las pruebas existentes de `fraccion.test.ts` pasan.

**Alternativas descartadas**:

- `/\([^()]*\)/g`: es lineal, pero mantiene código muerto y cambia el resultado con paréntesis anidados.
- Descartar la alerta como falso positivo: FR-007 lo impide y borrar el código es más simple.
