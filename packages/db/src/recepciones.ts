import { ne } from 'drizzle-orm';
import { recepcionLinea } from './schema';

/** Línea anulada tras finalizar: se conserva con su contramovimiento en `recepcion_ajuste`, pero no es una entrada. */
export const LINEA_ANULADA = 'ANULADA';
export const lineaVigente = ne(recepcionLinea.estado, LINEA_ANULADA);
