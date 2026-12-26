/**
 * Qué puede usar un agente o un servicio, y con qué permiso `{área}:{modo}` (specs/028, contracts/acceso.md).
 * Una operación que no está aquí es solo para personas.
 */
export type Modo = 'leer' | 'escribir';

const POR_AREA = {
  medicamentos: {
    leer: [
      'GET /api/medicamentos/buscar',
      'GET /api/medicamentos/presentaciones/:cn/resumen',
      'GET /api/medicamentos/:nregistro',
      'GET /api/medicamentos/:nregistro/equivalentes',
      'POST /api/medicamentos/comparar',
      'POST /api/scan/parse',
    ],
  },
  existencias: { leer: ['GET /api/stock/:cn/fefo'] },
  recetas: {
    leer: [
      'GET /api/recetas/:id',
      'POST /api/recetas/:id/comprobar',
      'POST /api/recetas/:id/evaluar',
      'GET /api/sustituciones/:id',
    ],
    escribir: ['POST /api/sustituciones'],
  },
  recepciones: {
    leer: ['GET /api/recepciones', 'GET /api/recepciones/:id'],
    escribir: [
      'POST /api/recepciones',
      'PUT /api/recepciones/:id',
      'POST /api/recepciones/:id/descartar',
      'POST /api/recepciones/:id/lineas',
      'PUT /api/recepciones/:id/lineas/:lineaId',
      'DELETE /api/recepciones/:id/lineas/:lineaId',
    ],
  },
  pedidos: {
    leer: ['GET /api/pedidos'],
    escribir: ['POST /api/pedidos', 'POST /api/pedidos/:id/:estado'],
  },
  retiradas: { leer: ['GET /api/retiradas', 'GET /api/retiradas/:id'] },
  trazabilidad: { leer: ['POST /api/trazabilidad/buscar', 'GET /api/trazabilidad/recorrido'] },
  pendientes: { leer: ['GET /api/pendientes'] },
  conciliacion: {
    leer: [
      'GET /api/recetas/:id/conciliacion',
      'GET /api/conciliacion/tickets',
      'GET /api/conciliacion/tickets/:ticketId',
    ],
    escribir: ['POST /api/conciliacion/tickets/vincular', 'POST /api/conciliacion/tickets/desvincular'],
  },
} satisfies Record<string, Partial<Record<Modo, string[]>>>;

export type Area = keyof typeof POR_AREA;

/** `MÉTODO /ruta` → permiso que necesita. */
export const ABIERTAS: ReadonlyMap<string, { area: Area; modo: Modo }> = new Map(
  Object.entries(POR_AREA).flatMap(([area, modos]) =>
    Object.entries(modos).flatMap(([modo, rutas]) =>
      rutas.map((r) => [r, { area: area as Area, modo: modo as Modo }] as const),
    ),
  ),
);
