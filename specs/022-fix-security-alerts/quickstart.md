# Quickstart: validar la corrección de las alertas de seguridad

## Requisitos previos

- Node 22 (`nvm use`), pnpm 9.15.9 y Docker en marcha.
- Muestra del Nomenclátor: `pnpm nomenclator:fetch --si-falta`.

## Comprobaciones comunes a los 2 PR

```bash
pnpm i --frozen-lockfile
```

```bash
pnpm lint && pnpm typecheck && pnpm test
```

```bash
pnpm build && pnpm test:int && pnpm test:e2e
```

## PR 1 — Dependencias y registro

```bash
pnpm audit
```

Esperado: «No known vulnerabilities found» (SC-002).

| Qué                             | Cómo                                                        | Esperado                                                     |
| ------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------ |
| Solo un forzado nuevo (R1)      | `git diff origin/main -- package.json`                      | Cambian los de glob y minimatch, y se añade el de unzipper   |
| Bloqueo sin cambios ajenos (R2) | `git diff --stat origin/main -- pnpm-lock.yaml`             | Solo lo descrito en R2                                       |
| Registro coherente (SC-005)     | Comparar `pnpm.overrides`, la tabla de la ADR-16 y `ci.yml` | Una fila vigente por forzado; ningún `allow-ghsas`           |
| Paquetes compilados             | T007 de [tasks.md](./tasks.md)                              | El _worker_ lista sus jobs y la API responde en `/api/ready` |
| Almacén de ficheros             | T008 de [tasks.md](./tasks.md), contra Azurite              | Mismo contenido, listado correcto y error reconocido         |
| Importación y exportación       | Pruebas de `packages/reports` y `apps/api`                  | Pasan sin cambiar los resultados esperados                   |
| Demostración en red local       | `pnpm demo` y emparejar un móvil con el QR                  | El móvil abre la aplicación (solo en una red de confianza)   |

## PR 2 — Código propio

```bash
pnpm --filter @mmx/domain test
```

Esperado: las tablas de `fraccion.test.ts` no cambian y el caso patológico nuevo termina en menos de 1 s.

## Después de fusionar

Cuando GitHub haya analizado `main`:

```bash
gh api "repos/jcmendez-guerrero/presvetcheck/dependabot/alerts?state=open" --jq length
```

```bash
gh api "repos/jcmendez-guerrero/presvetcheck/code-scanning/alerts?state=open" --jq length
```

Esperado: 0 en ambos (SC-001).
