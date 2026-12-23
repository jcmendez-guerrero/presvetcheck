/** Genera apps/api/openapi.json a partir de las rutas (OpenAPI generado, SPEC §7). */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { generarContrato } from './generar-contrato';

const { contrato } = await generarContrato();
writeFileSync(resolve(import.meta.dirname, '../../openapi.json'), `${JSON.stringify(contrato, null, 2)}\n`);
console.log('openapi.json generado');
