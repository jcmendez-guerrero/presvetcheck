# Quickstart: Especies de destino según el estándar de CIMAVet

## Preparación

```bash
pnpm i
pnpm nomenclator:fetch --si-falta
pnpm dev
```

Contratos en [contracts/api.md](./contracts/api.md); reglas en [data-model.md](./data-model.md).

## Pruebas automáticas

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm test:int
```

Después, las e2e de `apps/web`.

## Comprobación manual

1. **Receta (US1)**: revisar una receta, buscar «burr» y elegir «Burros». Pide responder si es productora de alimentos y no
   deja confirmar sin respuesta. Cronometrarlo con alguien que no conozca la pantalla: encontrarla y elegirla debe llevar
   menos de 10 segundos (SC-005).
2. **Especie base (US1)**: elegir «Perras gestantes» con CLAVUBAY. No aparece «No autorizado» ni se marca cascada.
3. **Comparador (US2)**: comparar dos medicamentos de caballo con «Caballos». La especie coincide. «Equino» no está en la
   lista.
4. **Sin especie (US2)**: comparar desde una receta sin especie. Pide elegirla.
5. **Venta (US2)**: vender sin receta sin indicar especie. El registro muestra las autorizadas del medicamento.
6. **Histórico (US3)**: importar salidas con «Perro», «canina» y «conejillo». El registro muestra «Perros», «Perros» y
   «conejillo», y la última columna, los textos originales.
7. **Conciliar (US3)**: con la veterinaria responsable, asignar «conejillo» en Pendientes. Cambian el registro y Análisis.
   Con el rol de empleado, la tarjeta no aparece.
