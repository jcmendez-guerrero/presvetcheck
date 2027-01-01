# Quickstart: comprobar el DNI en la ficha

## Requisitos

`pnpm i` y, para la prueba a mano, `pnpm dev` con `AUTH_MODE=dev` y `EXTRACTOR=fake`. Usa solo DNI sintéticos
(`12345678Z`).

## Pruebas automáticas

```bash
pnpm --filter @mmx/api exec vitest run test/receta-dni-enmascarado.test.ts
```

```bash
pnpm lint && pnpm typecheck && pnpm test
```

## Recorrido a mano

| #   | Paso                                                                          | Resultado esperado                                                            |
| --- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 1   | Revisa una receta de perro, escribe el DNI, marca «He comprobado…» y dispensa | En «Datos para el registro de salidas» el DNI se ve completo                  |
| 2   | Pulsa «Dejar pendiente» y abre la receta desde Pendientes                     | El DNI se ve completo                                                         |
| 3   | En Registros, mira las salidas con datos del propietario                      | El DNI sale enmascarado                                                       |
| 4   | Cambia una cifra por otra que no cuadre con la letra                          | Aviso de que se revise la letra                                               |
| 5   | Deja el DNI correcto y guarda el registro                                     | Vuelve a Pendientes y la receta ya no está                                    |
| 6   | Abre de nuevo `/recetas/<id>/registro`                                        | DNI enmascarado, con la ayuda «Oculto porque el registro ya está completado…» |
| 7   | Guarda sin tocar el DNI                                                       | Se conserva el original                                                       |
