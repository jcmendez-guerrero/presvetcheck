# Quickstart: validar la API para personas, agentes y servicios

Detalles en [contracts/api.md](contracts/api.md), [contracts/acceso.md](contracts/acceso.md) y
[data-model.md](data-model.md).

## Preparación

```bash
pnpm i
```

```bash
pnpm lint && pnpm typecheck && pnpm test
```

Los tests usan un verificador de accesos inyectado (`auth.verificar`): nunca llaman a Entra.

## 1. El contrato está completo y al día (US1)

```bash
pnpm --filter @mmx/api openapi && git diff --exit-code apps/api/openapi.json
```

Esperado: sin diferencias. `contrato.test.ts` comprueba que toda operación tiene identificador, resumen, respuesta,
errores y permiso, y que la lista de operaciones sin describir está vacía al terminar.

## 2. Nada sin identificar (US1)

`acceso.test.ts` recorre todas las rutas registradas sin acceso. Esperado: `401` en todas salvo las públicas de
contracts/api.md, incluidas `/api/docs` y `/api/openapi.json`.

## 3. Datos personales (US2)

`privacidad.test.ts` siembra valores centinela en todos los campos personales y recorre las operaciones abiertas.

| Quién                                          | Esperado                                                                               |
| ---------------------------------------------- | -------------------------------------------------------------------------------------- |
| Agente y servicio                              | ningún centinela en cuerpo, cabeceras, errores ni registro técnico; `X-Datos-Omitidos` |
| Persona                                        | misma respuesta que hoy y una fila en `acceso_api` con `datos_titular`                 |
| Persona, con `acceso_api` sin poder escribirse | error, sin datos                                                                       |

## 4. Agente (US3)

Con `API_CLIENTES=escritura` y un agente con `recepciones:leer` y `recepciones:escribir`, en nombre de un empleado:

1. crear una recepción, repetir la petición 100 veces con la misma clave → una sola recepción;
2. añadir una línea con el `ETag` → correcto; repetir con el `ETag` antiguo → `412`;
3. finalizar o dispensar → `403 ACTO_RESERVADO`, también en nombre de administración;
4. abrir la recepción en la app → «Preparado por …»; finalizarla → consta la persona como empleado en el registro;
5. con `API_CLIENTES=lectura`, crear → `403`; con `off`, también leer → `403`, y la app sigue igual para las personas.

## 5. Servicio (US4)

| Caso                                                    | Esperado                                                     |
| ------------------------------------------------------- | ------------------------------------------------------------ |
| Con `existencias:leer`, pide existencias / movimientos  | `200` / `403 PERMISO_INSUFICIENTE`                           |
| Con rol `empleado` asignado en Entra, intenta dispensar | `403 ACTO_RESERVADO`                                         |
| De baja (`activo: false`)                               | `403` en la petición siguiente                               |
| 121 peticiones en un minuto                             | `429` con `Retry-After`; una sola fila de rechazo por minuto |

## 6. Integración y rendimiento

```bash
pnpm test:int
```

En PostgreSQL 16: guardas de `acceso_api`, dos ediciones simultáneas de una recepción y dos peticiones simultáneas con la
misma clave. SC-008: tiempo de las consultas del mostrador con y sin un cliente a 120 peticiones por minuto; menos del
10 % de diferencia.

## 7. En el entorno de pruebas, a mano (R12)

**Al publicar el PR 1**: `/.auth/me` no sirve en `np`, porque no guarda los accesos (_token store_). Se fusiona en un
momento tranquilo y se entra enseguida con cada rol, antes de promoverlo. Si alguien no puede entrar, el registro técnico
dice «sesión de la plataforma rechazada» con los nombres de los datos de su sesión, nunca los valores: se revierte el PR
y se corrige R2 con esos nombres.

**Antes de construir el acceso de clientes**, y solo con datos de prueba:

1. un acceso de otra aplicación registrada y uno de una identidad gestionada llegan a la API;
2. si llega `Authorization`, o qué trae la cabecera de la plataforma (`azp`, `scp`, `idtyp`, o sus nombres largos);
3. qué recibe una petición sin acceso hecha con `curl`.

Anotar los resultados en Confluence, no en el repositorio.
