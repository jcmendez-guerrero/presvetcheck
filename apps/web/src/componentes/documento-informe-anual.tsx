import type { ReactNode } from 'react';
import type { InformeAnual, VersionInformeAnual } from '@mmx/shared';
import { fecha } from '../lib/textos';

/** Tabla de concepto y unidades del modelo; la última fila es el total. */
function TablaUnidades({ titulo, filas }: { titulo: string; filas: [string, number | null][] }) {
  return (
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr>
          <th scope="col" className="border border-black p-2 text-left">
            {titulo}
          </th>
          <th scope="col" className="w-32 border border-black p-2 text-right">
            UNIDADES
          </th>
        </tr>
      </thead>
      <tbody>
        {filas.map(([concepto, unidades], i) => (
          <tr key={concepto} className={i === filas.length - 1 ? 'font-bold' : ''}>
            <th
              scope="row"
              className={`border border-black p-2 text-left ${i === filas.length - 1 ? '' : 'font-normal'}`}
            >
              {concepto}
            </th>
            <td className="border border-black p-2 text-right">{unidades ?? 'Sin dato'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const Apartado = ({ titulo, children }: { titulo?: string; children: ReactNode }) => (
  <section className="flex flex-col gap-2 break-inside-avoid">
    {titulo && <h3 className="font-bold">{titulo}</h3>}
    {children}
  </section>
);

type Datos = Pick<InformeAnual, 'anio' | 'establecimiento' | 'calculo' | 'diferencia' | 'explicacion'> &
  Partial<Pick<VersionInformeAnual, 'version' | 'creadoAt'>>;

/**
 * Documento del informe anual con el modelo del garante (specs/030, contracts/ui.md «Textos fijos»). Sin `version` es un
 * borrador; con ella, la copia guardada.
 */
export function DocumentoInformeAnual({ informe }: { informe: Datos }) {
  const { anio, establecimiento: e, diferencia, version } = informe;
  const { balance: b, noConformes: n, fraccionadas: f } = informe.calculo;
  return (
    <article
      aria-label={`Documento del informe anual ${anio}`}
      className="relative flex flex-col gap-5 bg-white p-6 text-black print:p-0"
    >
      <style>{'@page { size: A4; margin: 18mm; }'}</style>
      {version ? (
        <p className="self-end text-right text-sm">
          Versión {version}, definitiva desde el {fecha(informe.creadoAt)}
          {version > 1 && <span className="block">Sustituye a la versión {version - 1}</span>}
        </p>
      ) : (
        // En papel, `fixed` la repite en todas las páginas.
        <p className="self-end rounded border-2 border-black px-3 py-1 text-xl font-extrabold print:fixed print:inset-0 print:m-auto print:h-fit print:w-fit print:-rotate-45 print:border-0 print:text-8xl print:opacity-15">
          BORRADOR
        </p>
      )}
      <header className="text-center">
        <p className="text-sm">REAL DECRETO 666/2023 (ART. 23.7) — REGLAMENTO (UE) 2019/6</p>
        <h2 className="text-xl font-extrabold">INSPECCIÓN ANUAL DE MEDICAMENTOS VETERINARIOS {anio}</h2>
      </header>
      <Apartado titulo="IDENTIFICACIÓN DEL ESTABLECIMIENTO">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="font-bold">Nombre establecimiento:</dt>
          <dd>{e?.nombre ?? 'Sin rellenar'}</dd>
          <dt className="font-bold">NIF:</dt>
          <dd>{e?.nif ?? 'Sin rellenar'}</dd>
          <dt className="font-bold">Dirección - Población:</dt>
          <dd>{e ? `${e.direccion} - ${e.poblacion}` : 'Sin rellenar'}</dd>
        </dl>
      </Apartado>
      <Apartado titulo="BALANCE ANUAL DE EXISTENCIAS">
        <TablaUnidades
          titulo="CONCEPTO"
          filas={[
            [`EXISTENCIAS INICIALES A 1.01.${anio}`, b.iniciales],
            [`ENTRADAS ${anio}`, b.entradas],
            [`SALIDAS ${anio} (*)`, b.salidas],
            [`TOTAL EXISTENCIAS A 31.12.${anio}`, b.total],
          ]}
        />
      </Apartado>
      <Apartado>
        <p className="text-sm">
          (*) En las salidas están incluidas, a su vez, las correspondientes a los medicamentos veterinarios
          no conformes, que corresponden a:
        </p>
        <TablaUnidades
          titulo="MV NO CONFORMES"
          filas={[
            [`CADUCADOS ${anio}`, n.caducados],
            [`ROTOS/DETERIORADOS ${anio}`, n.rotos],
            [`RETIRADOS DEL MERCADO ${anio}`, n.retiradosMercado],
            [`DEVOLUCIONES A PROVEEDOR ${anio}`, n.devolucionesProveedor],
            [`ERROR DE DISPENSACIÓN ${anio}`, n.errorDispensacion],
            ['TOTAL MV NO CONFORMES', n.total],
          ]}
        />
      </Apartado>
      <Apartado titulo={`SALIDAS FRACCIONADAS ${anio}`}>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th scope="col" className="border border-black p-2 text-left">
                ENTREGAS FRACCIONADAS
              </th>
              <th scope="col" className="border border-black p-2 text-left">
                CAJAS
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-black p-2">{f.entregas}</td>
              <td className="border border-black p-2">{f.cajas}</td>
            </tr>
          </tbody>
        </table>
        <p className="text-sm">Estas cajas ya están incluidas en las salidas.</p>
      </Apartado>
      <p className="text-sm">
        Destino de los productos no conformes: entrega a gestor de residuos autorizado o devolución a
        proveedores autorizados.
      </p>
      <Apartado titulo="RESULTADO Y FIRMA">
        {diferencia === null ? (
          <p className="font-bold">Existencias sin confirmar</p>
        ) : (
          <>
            <p>
              <strong>{diferencia ? 'EXISTEN DIFERENCIAS' : 'NO EXISTEN DIFERENCIAS'}</strong> en las
              existencias de medicamentos a final de {anio}.
            </p>
            {diferencia !== 0 && (
              <>
                <p>
                  Unidades que {diferencia < 0 ? 'faltan' : 'sobran'}: {Math.abs(diferencia)}
                </p>
                <p className="whitespace-pre-line">Explicación: {informe.explicacion ?? 'Sin rellenar'}</p>
              </>
            )}
          </>
        )}
        <p className="mt-4">
          En ............................., a ...... de ............................ de ........
        </p>
        <p>Por el ESTABLECIMIENTO DISPENSADOR</p>
        <p className="mt-12">Fdo.: _______________________________ Representante Legal</p>
      </Apartado>
    </article>
  );
}
