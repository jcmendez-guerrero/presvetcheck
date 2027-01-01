import type { FastifyError, FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { DomainError, textoError, type CodigoError } from '@mmx/shared';

const ESTADO: Partial<Record<CodigoError, number>> = {
  VALIDACION: 400,
  NO_AUTORIZADO: 401,
  PROHIBIDO: 403,
  NO_ENCONTRADO: 404,
  MEDICAMENTO_NO_EN_SISTEMA: 422,
  FRACCION_NO_VALIDA: 422,
  DNI_RETIRA_OBLIGATORIO: 422,
  DNI_NO_CONSTA: 422,
  DNI_ILEGIBLE: 422,
  CONFLICTO: 409,
  ANULACION_DUPLICADA: 409,
  TRANSICION_NO_PERMITIDA: 409,
  SIWEB_NO_DISPONIBLE: 503,
  SKU_NO_TEST: 400,
  SKU_NO_ENCONTRADO: 404,
  CIMAVET_NO_DISPONIBLE: 503,
  EXTRACTOR_NO_CONFIGURADO: 503,
  SIWEB_ESCRITURA_DESACTIVADA: 409,
  SIWEB_PROVEEDOR_NO_EXISTE: 404,
  SIWEB_PROVEEDOR_CIF_DISTINTO: 409,
  SIWEB_PROVEEDOR_YA_VINCULADO: 409,
  ASISTENTE_DESACTIVADO: 409,
  ASISTENTE_NO_DISPONIBLE: 503,
  ASISTENTE_LIMITE_MENSUAL: 429,
  ASISTENTE_CONVERSACION_AJENA: 403,
  ASISTENTE_CONVERSACION_CERRADA: 409,
  RECETA_LINEA_NO_ENCONTRADA: 404,
  TICKET_YA_FINALIZADO: 409,
  TICKET_CANTIDAD_INSUFICIENTE: 422,
  MODO_RETROSPECTIVO_DESHABILITADO: 403,
  RECETA_YA_VINCULADA: 409,
  ALTA_MANUAL_DESHABILITADA: 403,
  MEDICAMENTO_NO_SELECCIONADO: 422,
  ESPECIE_NO_SELECCIONADA: 422,
  ESPECIE_PRODUCCION_SIN_RESPONDER: 422,
  FECHA_ORIGINAL_INVALIDA: 422,
  RETIRADA_CN_DESCONOCIDO: 404,
  RETIRADA_REFERENCIA_ALERTA: 400,
  RETIRADA_NOTA_OBLIGATORIA: 400,
  RETIRADA_PROVEEDOR_OBLIGATORIO: 400,
  RETIRADA_PROVEEDOR_MIXTO: 400,
  RETIRADA_YA_ANULADA: 409,
  IDEMPOTENCIA_OBLIGATORIA: 400,
  CLIENTE_NO_AUTORIZADO: 403,
  PERMISO_INSUFICIENTE: 403,
  ACTO_RESERVADO: 403,
  IDEMPOTENCIA_EN_CURSO: 409,
  VERSION_OBSOLETA: 412,
  IDEMPOTENCIA_DISTINTA: 422,
  DATO_PERSONAL_NO_ADMITIDO: 422,
  VERSION_OBLIGATORIA: 428,
  LIMITE_PETICIONES: 429,
  MEDICAMENTO_YA_ENTREGADO: 409,
  MEDICAMENTO_NO_DISPENSABLE: 409,
  CONTACTO_YA_RELACIONADO: 409,
  CONTACTO_INCOMPLETO: 409,
  SIWEB_CONTACTOS_DESACTIVADO: 409,
  INFORME_ANIO_SIN_TERMINAR: 409,
  INFORME_LISTA_SIN_ACTUALIZAR: 409,
  INFORME_LINEAS_SIN_CONFIRMAR: 409,
  INFORME_JUSTIFICACION_OBLIGATORIA: 422,
  INFORME_CONFIRMACION_TERMINADA: 409,
  INFORME_INCOMPLETO: 409,
  INFORME_CIFRAS_CAMBIADAS: 409,
  INFORME_MOTIVO_CORRECCION: 422,
  DEVOLUCION_CLIENTE_SIN_DISPENSACION: 422,
  DEVOLUCION_CLIENTE_NO_ENCONTRADA: 409,
};

/** Código HTTP de cada error de dominio. */
export const estadoHttp = (code: CodigoError): number => ESTADO[code] ?? 422;

/**
 * Errores con `code` estable y mensaje en español; nunca se devuelven datos personales ni el
 * cuerpo de la petición (SPEC §9.2).
 */
export function registrarErrores(app: FastifyInstance) {
  app.setErrorHandler((err: FastifyError | DomainError | Error, req, reply) => {
    if (err instanceof DomainError) {
      const status = estadoHttp(err.code);
      if (status >= 500) req.log.warn({ code: err.code }, 'error de dependencia');
      // El mensaje concreto del dominio ("Indica el nombre del producto") si lo hay; si no, el genérico del código.
      const mensaje = err.message && err.message !== err.code ? err.message : textoError(err.code);
      return reply.status(status).send({ error: { code: err.code, mensaje, detalles: err.details ?? null } });
    }
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.status(400).send({
        error: {
          code: 'VALIDACION',
          mensaje: textoError('VALIDACION'),
          // Solo rutas y mensajes, nunca los valores enviados.
          detalles: err.validation.map((v) => ({ campo: v.instancePath, mensaje: v.message })),
        },
      });
    }
    const fe = err as FastifyError;
    if (fe.statusCode && fe.statusCode < 500) {
      return reply
        .status(fe.statusCode)
        .send({ error: { code: 'VALIDACION', mensaje: textoError('VALIDACION'), detalles: null } });
    }
    // Drizzle añade «params: …» al mensaje (y por tanto a la pila) y los parámetros pueden ser datos personales:
    // se cortan. De la causa original se conserva el código; el mensaje, salvo en errores de Postgres (llevan
    // `severity`), porque ahí puede incluir el valor rechazado («invalid input syntax for type uuid: "…"»). Nunca
    // `detail`, que lleva valores de filas.
    const mensajeSinParams = err.message.split('\nparams:')[0] ?? '';
    const causa = (err as { cause?: { name?: string; code?: string; message?: string; severity?: string } })
      .cause;
    req.log.error(
      {
        err: {
          name: err.name,
          message: mensajeSinParams,
          // Con función: en una cadena de reemplazo `$&` o `$'` se interpretarían y volverían a pegar los parámetros.
          stack: err.stack?.replace(err.message, () => mensajeSinParams),
        },
        // Fuera de `err`: el serializador de pino trata `err.cause` por su cuenta y perdería el código.
        ...(causa && {
          causa: {
            name: causa.name,
            code: causa.code,
            ...(!causa.severity && { message: causa.message }),
          },
        }),
      },
      'error no controlado',
    );
    return reply.status(500).send({
      error: {
        code: 'ERROR_INTERNO',
        mensaje: 'Se ha producido un error. Inténtalo de nuevo.',
        detalles: null,
      },
    });
  });
}
