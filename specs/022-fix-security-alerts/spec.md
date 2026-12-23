# Feature Specification: Corrección de las alertas de seguridad abiertas (diciembre de 2026)

**Feature Branch**: `022-fix-security-alerts`

**Created**: 2026-12-22

**Status**: Draft

**Input**: User description: "fix all the dependabot alerts and vulnerabilities"

## Contexto

Es la segunda ronda de corrección después de `specs/001-fix-github-vulnerabilities/`. La política ya está decidida en
la [ADR-16](../../docs/adr/0016-dependencias-vulnerables-y-excepciones.md) y aquí solo se aplica.

Situación a 2026-12-22:

- **10 alertas de dependencias abiertas en GitHub**: 1 crítica, 4 altas, 4 medias y 1 baja, en 5 librerías.
- **1 alerta de análisis de código abierta**, de gravedad alta.
- **0 alertas de secretos expuestos**.
- **4 avisos más que la auditoría local detecta y GitHub no muestra como abiertos**: uno crítico (vite), dos medios
  (semver, en dos líneas de versión) y uno medio (minimatch) que GitHub descartó automáticamente.

### Dependencias afectadas

| Librería        | Versión actual | Corrige desde | Máx.        | Avisos                                                        | Dónde se usa                                                   | Figura abierta en GitHub      |
| --------------- | -------------- | ------------- | ----------- | ------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------- |
| vite            | 6.4.5          | 6.4.6         | **Crítica** | GHSA-p4f5-76q4-ffq7                                           | Servidor de desarrollo y compilación de la web                 | No                            |
| cross-spawn     | 7.0.6          | 7.1.1         | **Crítica** | GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f | Herramientas de desarrollo (los avisos solo afectan a Windows) | Sí (#101, #97, #102)          |
| unzipper        | 0.10.14        | 0.12.5        | Alta        | GHSA-2756-j7rr-9464                                           | Ejecución: la trae la librería de hojas de cálculo             | Sí (#103)                     |
| minimatch       | 11.0.3         | 11.0.8        | Alta        | GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4, GHSA-hqmv-qgp3-jx75 | Herramientas de desarrollo                                     | Sí (#94, #99); el tercero, no |
| fast-xml-parser | 5.11.2         | 5.12.1        | Media       | GHSA-7cfw-w2rf-f3jc, GHSA-474x-hrwr-fgx4                      | Ejecución: respuestas del almacén de ficheros                  | Sí (#95, #91)                 |
| glob            | 14.0.3         | 14.0.6        | Media       | GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g                      | Ejecución: servido de la web; también desarrollo               | Sí (#93, #104)                |
| semver          | 7.8.5 y 6.3.1  | 7.8.6 y 6.3.2 | Media       | GHSA-rfgr-cjwv-66j6                                           | Herramientas de desarrollo                                     | No                            |

Dos casos merecen atención:

- **vite**: el aviso afecta a servidores de desarrollo accesibles desde la red. El modo de demostración del proyecto
  abre el servidor a la red local para emparejar el móvil, así que el riesgo es real aunque no llegue a producción.
- **unzipper**: la librería de hojas de cálculo que la trae también lee los ficheros que se suben en la importación
  de datos. La investigación confirma que la importación usa otra vía de lectura que no pasa por unzipper
  ([research.md](./research.md), R3). Aun así, se corrige.

### Código propio

| Alerta                                 | Ubicación                                          | Qué procesa                                     |
| -------------------------------------- | -------------------------------------------------- | ----------------------------------------------- |
| #8, tiempo de proceso desproporcionado | `packages/domain/src/fraccion.ts`, `parseFraccion` | Texto de fracciones autorizadas del Nomenclátor |

### Excepciones que parecen caducadas

| Excepción de la ADR-16                        | Qué ha cambiado                                                                |
| --------------------------------------------- | ------------------------------------------------------------------------------ |
| EXC-01 (deepmerge, GHSA-gcqx-w48m-w2h4)       | El aviso se retiró el 2026-11-16                                               |
| EXC-06 (minimatch 3 y 5, GHSA-g3hv-75wg-m249) | El aviso cubre ahora solo desde la versión 7; las versiones 3 y 5 quedan fuera |

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Proteger el sistema en producción (Priority: P1)

Como responsable del sistema, quiero que ni las librerías que se ejecutan en producción ni el código propio tengan
vulnerabilidades conocidas, para que un fichero o un texto preparado a propósito no pueda escribir ficheros en el
servidor ni dejarlo sin responder.

**Why this priority**: es lo único que afecta al entorno real y a los datos de la farmacia.

**Independent Test**: con solo esta historia, no queda ningún aviso de unzipper, fast-xml-parser ni glob, ni la
alerta #8, y las exportaciones, la importación, los ficheros guardados, la web y la dispensación fraccionada
funcionan igual.

**Acceptance Scenarios**:

1. **Given** los avisos de unzipper, fast-xml-parser y glob, **When** se aplica la corrección, **Then** ninguna copia
   instalada de esas librerías está en un rango vulnerable.
2. **Given** una exportación y una importación de hoja de cálculo, **When** se ejecutan tras la corrección, **Then**
   dan el mismo resultado que antes.
3. **Given** un texto de fracciones de 100 000 caracteres construido para el peor caso (p. ej. paréntesis de apertura
   repetidos), **When** se interpreta, **Then** termina en menos de 1 segundo.
4. **Given** los textos de fracciones ya cubiertos por las pruebas, **When** se interpretan tras el cambio, **Then**
   el resultado es idéntico.

---

### User Story 2 - Proteger los equipos de desarrollo y la integración continua (Priority: P1)

Como desarrollador, quiero que las herramientas de desarrollo no tengan vulnerabilidades conocidas, para que trabajar
en el proyecto o enseñar una demostración no exponga mi equipo ni las credenciales del repositorio.

**Why this priority**: no llega a producción, pero incluye los dos avisos críticos, uno de ellos con ejecución remota
de código en un modo que el proyecto usa.

**Independent Test**: con solo esta historia, no queda ningún aviso de vite, cross-spawn, minimatch ni semver, y las
comprobaciones, la compilación y las pruebas de extremo a extremo siguen pasando.

**Acceptance Scenarios**:

1. **Given** los avisos de vite, cross-spawn, minimatch y semver, **When** se aplica la corrección, **Then** ninguna
   copia instalada está en un rango vulnerable, incluidas las que GitHub no mostraba.
2. **Given** el modo de demostración abierto a la red local, **When** se arranca tras la corrección, **Then** el
   móvil se sigue pudiendo emparejar.

---

### User Story 3 - Dejar al día el registro de excepciones (Priority: P2)

Como responsable del sistema, quiero que el registro de excepciones refleje la realidad, para que una excepción que ya
no hace falta no oculte un problema nuevo.

**Why this priority**: no corrige una vulnerabilidad, pero la política exige actualizar el registro en el mismo cambio.

**Independent Test**: se compara el registro con las versiones forzadas y con la lista de avisos ignorados en la
integración continua; las tres fuentes coinciden.

**Acceptance Scenarios**:

1. **Given** EXC-01 y EXC-06, **When** se confirma que su aviso ya no aplica, **Then** pasan a «retirada (fecha)» sin
   borrar la fila, y su aviso deja de ignorarse en la integración continua en el mismo PR.
2. **Given** una versión que haya que forzar o cambiar, **When** se aplica, **Then** tiene su fila vigente con motivo,
   fecha, responsable y condición de revisión.

---

### Edge Cases

- **Varias copias de una librería** (semver, minimatch, glob): se corrigen todas las afectadas. Las que están fuera del
  rango del aviso no se tocan.
- **Forzados que ya existen**: minimatch y glob ya están forzados (EXC-04 y EXC-05), pero a versiones que hoy son
  vulnerables. Se ajusta el forzado existente en lugar de añadir otro.
- **La librería de hojas de cálculo no admite la versión corregida de unzipper**: no tiene versión nueva. Si forzarla
  rompe la importación o la exportación, solo se descarta el aviso si se demuestra que el código vulnerable no se
  alcanza con datos externos; si se alcanza, hay que decidir con el responsable antes de seguir.
- **Avisos nuevos durante el trabajo**: se incluyen si afectan a las librerías de esta spec. Los demás se tratan aparte,
  salvo que sean altos o críticos de ejecución.
- **Texto de fracciones con paréntesis sin cerrar o anidados**: el resultado debe ser el mismo que hoy.

## Requirements _(mandatory)_

### Functional Requirements

**Dependencias**

- **FR-001**: Ninguna copia instalada de las 7 librerías del Contexto MUST quedar dentro del rango vulnerable de los
  avisos listados, figuren o no como abiertos en GitHub.
- **FR-002**: Cada corrección MUST seguir el orden de preferencia de la ADR-16: subir la dependencia directa, refrescar
  el bloqueo de versiones, subir el paquete que la trae, forzar la versión acotada por rango y, por último, descartar.
- **FR-003**: Un aviso MUST NOT descartarse salvo que no haya versión corregida alcanzable **y** conste la evidencia de
  que el código vulnerable no se alcanza con datos externos.
- **FR-004**: La corrección MUST NOT cambiar el comportamiento visible de las exportaciones, la importación de datos,
  el guardado y la lectura de ficheros ni el servido de la web.

**Código propio**

- **FR-005**: La interpretación del texto de fracciones autorizadas MUST tardar un tiempo proporcional a la longitud
  del texto y MUST devolver el mismo resultado que hoy en todos los casos ya cubiertos por pruebas.
- **FR-006**: MUST existir una prueba nueva con un texto patológico largo que verifique el tiempo acotado. No tiene que
  fallar con el código actual: la investigación muestra que la expresión señalada nunca recibe paréntesis
  ([research.md](./research.md), R5), así que la prueba protege frente a regresiones.
- **FR-007**: La alerta #8 MUST cerrarse corrigiendo el código, no descartándola.

**Registro y entrega**

- **FR-008**: Cada versión forzada y cada descarte MUST tener una fila vigente en la tabla de la ADR-16, y la lista de
  avisos ignorados en la integración continua MUST ser exactamente la de los descartes vigentes.
- **FR-009**: EXC-01 y EXC-06 MUST revisarse y, si se confirma que su aviso ya no aplica, retirarse según la ADR-16.
- **FR-010**: Las dependencias (con su registro) y el código propio MUST entregarse en 2 PR independientes, cada uno
  revisable y revertible por separado.
- **FR-011**: Todas las comprobaciones del proyecto MUST pasar en cada PR, incluidas las de integración y las de extremo
  a extremo, sin modificar los resultados esperados de las pruebas existentes.

### Key Entities

- **Aviso de seguridad**: vulnerabilidad publicada. Identificador, gravedad, librería, rango afectado y versión corregida.
- **Alerta**: aparición de un aviso en el repositorio. Número, estado (abierta, corregida, descartada) y origen.
- **Excepción**: versión forzada o alerta descartada. Motivo, fecha, responsable, condición de revisión y estado.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: Tras fusionar, las alertas abiertas en la rama principal pasan de 11 (10 de dependencias y 1 de código)
  a 0. Las descartadas, si las hay, cumplen FR-003.
- **SC-002**: La auditoría local pasa de 14 avisos (2 críticos) a 0, sin contar los descartes vigentes. Es el
  número de avisos listados; el resumen de `pnpm audit` cuenta 15 (3 críticos).
- **SC-003**: El 100 % de las pruebas existentes pasa sin cambiar sus resultados esperados.
- **SC-004**: Un texto de fracciones patológico de 100 000 caracteres se procesa en menos de 1 segundo.
- **SC-005**: No hay ninguna diferencia entre el registro de excepciones, las versiones forzadas y los avisos ignorados.
- **SC-006**: El personal no percibe ningún cambio en recetas, dispensación, recepciones, informes ni exportaciones.

## Assumptions

- «Todas las vulnerabilidades» incluye las alertas de dependencias, la de análisis de código y los avisos que solo
  detecta la auditoría local.
- El alcance es el del 2026-12-22, con la regla para avisos nuevos descrita en los casos límite.
- Los PR de actualización periódica ya abiertos por Dependabot (35, 36, 44, 45 y 54) quedan fuera. Solo se aprovechan
  si contienen una corrección necesaria.
- La prevención (propuestas automáticas y revisión de dependencias en cada PR) ya existe desde la spec 001 y no se amplía.
- No se sustituye ninguna librería ni se sube de versión mayor más allá de lo que exija una corrección.
- El trabajo parte de la rama principal, no de la rama actual, para no mezclarlo con otros cambios. El bloqueo de
  versiones es hoy idéntico en ambas.
- GitHub cierra las alertas al analizar la rama principal, de modo que SC-001 se comprueba después de fusionar.
