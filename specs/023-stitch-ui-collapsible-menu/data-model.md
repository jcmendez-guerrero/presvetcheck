# Data Model: Nuevo estilo visual y menú lateral plegable

Sin cambios en base de datos, API, esquemas zod ni variables de entorno.

## Preferencia del menú lateral

| Campo  | Dónde                                    | Valores                 | Por defecto  |
| ------ | ---------------------------------------- | ----------------------- | ------------ |
| Estado | `localStorage`, clave `mmx-menu-lateral` | `plegado`, `desplegado` | `desplegado` |

- Pertenece al navegador del puesto. No contiene datos personales y no se envía al servidor.
- Un valor ausente, desconocido o ilegible equivale a `desplegado`.
- Si no se puede guardar, el estado vale hasta recargar y no se muestra ningún error.
- La lectura y escritura seguras se comparten con la preferencia de tema (`mmx-tema-ui`), que hoy fallaría al arrancar si
  el navegador bloquea el almacenamiento.

## Transiciones

| Desde      | Acción                     | Hasta                                    |
| ---------- | -------------------------- | ---------------------------------------- |
| Desplegado | «Plegar menú»              | Plegado, y se guarda                     |
| Plegado    | «Desplegar menú»           | Desplegado, y se guarda                  |
| Cualquiera | Ventana a menos de 1024 px | Se ve el cajón; la preferencia no cambia |
| Cajón      | Ventana a 1024 px o más    | Vuelve el estado guardado                |
