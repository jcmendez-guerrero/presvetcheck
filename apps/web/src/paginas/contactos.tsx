import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  textoMotivoContacto,
  type CompletarContactoBody,
  type ConciliacionContactos,
  type ContactoEncontrado,
  type ContactoPorRevisar,
  type DecisionDiferencia,
  type DiferenciaContacto,
  type PendientesContactos,
  type ResolverContactoBody,
} from '@mmx/shared';
import { ApiError, get, post, put } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fecha } from '../lib/textos';
import { DatosContacto } from '../componentes/ficha-veterinario';
import { Pagina } from '../componentes/layout';
import { Boton, Campo, Cargando, Mensaje, Tarjeta } from '../componentes/ui';

const ENTIDAD = { veterinario: 'Veterinario', clinica: 'Clínica' } as const;

const ESTADO: Record<ContactoPorRevisar['estado'], string> = {
  sin_registrar: 'Sin registrar en Siweb360',
  incompleto: 'Faltan datos para registrarlo en Siweb360',
  pendiente: 'En espera: se registrará solo en Siweb360',
  dudoso: 'Puede que ya esté en Siweb360: hay que decidir cuál es',
  por_comprobar: 'No se sabe si se ha guardado en Siweb360',
  fallido: 'Siweb360 no lo ha aceptado',
  registrado: 'Registrado en Siweb360',
  no_disponible: 'Ya no está disponible en Siweb360',
};

const CAMPO: Record<DiferenciaContacto['campo'], string> = {
  nombre: 'Nombre',
  telefono: 'Teléfono',
  email: 'Correo',
  cif: 'CIF',
  direccion: 'Dirección',
  ciudad: 'Ciudad',
  provincia: 'Provincia',
  codigoPostal: 'Código postal',
  clinica: 'Clínica',
};

/** Campo de Siweb360 que no se ha podido comparar; las notas no son un campo de la ficha. */
const nombreCampo = (c: string) => (c === 'notas' ? 'Notas' : (CAMPO[c as keyof typeof CAMPO] ?? c));

type Accion = (f: () => Promise<unknown>, ok: string) => Promise<void>;

/** Veterinarios y clínicas como proveedores de Siweb360 (specs/027): por revisar, diferencias y conciliaciones. */
export function Contactos() {
  const { tiene } = useAuth();
  const gestion = tiene('veterinaria_responsable', 'admin');
  const qc = useQueryClient();
  const [p, setP] = useState<'revisar' | 'diferencias' | 'conciliaciones'>('revisar');
  const [msg, setMsg] = useState<{ t: 'ok' | 'error'; m: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const q = useQuery({
    queryKey: ['contactos-pendientes'],
    queryFn: () => get<PendientesContactos>('/api/contactos/pendientes'),
  });
  const hacer: Accion = async (f, ok) => {
    setOcupado(true);
    setMsg(null);
    try {
      await f();
      setMsg({ t: 'ok', m: ok });
    } catch (e) {
      setMsg({ t: 'error', m: e instanceof ApiError ? e.message : 'No se ha podido guardar' });
    } finally {
      await qc.invalidateQueries();
      setOcupado(false);
    }
  };
  if (q.error) return <Mensaje tipo="error">{(q.error as Error).message}</Mensaje>;
  if (!q.data) return <Cargando />;
  const { porRevisar, diferencias } = q.data;
  const pestana = (id: typeof p, texto: string) => (
    <Boton
      role="tab"
      aria-selected={p === id}
      variante={p === id ? 'secundario' : 'contorno'}
      onClick={() => setP(id)}
    >
      {texto}
    </Boton>
  );
  return (
    <Pagina
      titulo="Veterinarios y clínicas"
      descripcion="Los veterinarios y las clínicas de las recetas se registran solos como proveedores en Siweb360. Aquí está lo que necesita que alguien lo mire."
    >
      <div className="flex flex-wrap gap-2" role="tablist">
        {pestana('revisar', `Por revisar (${porRevisar.length})`)}
        {pestana('diferencias', `Diferencias (${diferencias.length})`)}
        {gestion && pestana('conciliaciones', 'Conciliaciones')}
      </div>
      {!gestion && <Mensaje tipo="info">Lo resuelven administración o la veterinaria responsable.</Mensaje>}
      {msg && <Mensaje tipo={msg.t}>{msg.m}</Mensaje>}
      {p === 'revisar' && (
        <Tarjeta titulo="Por revisar">
          {!porRevisar.length && <Mensaje tipo="info">No hay nada por revisar.</Mensaje>}
          <ul className="divide-y">
            {porRevisar.map((c) => (
              <PorRevisar
                key={`${c.entidad}-${c.id}-${c.estado}`}
                c={c}
                gestion={gestion}
                admin={tiene('admin')}
                ocupado={ocupado}
                hacer={hacer}
              />
            ))}
          </ul>
        </Tarjeta>
      )}
      {p === 'diferencias' && (
        <Tarjeta titulo="Diferencias">
          {!diferencias.length && <Mensaje tipo="info">No hay diferencias por resolver.</Mensaje>}
          <ul className="divide-y">
            {diferencias.map((d) => (
              <Diferencia
                key={d.id}
                d={d}
                gestion={gestion}
                verReceta={tiene('empleado', 'veterinaria_responsable')}
                ocupado={ocupado}
                hacer={hacer}
              />
            ))}
          </ul>
        </Tarjeta>
      )}
      {p === 'conciliaciones' && <Conciliaciones admin={tiene('admin')} ocupado={ocupado} hacer={hacer} />}
    </Pagina>
  );
}

export function Diferencia({
  d,
  gestion,
  verReceta,
  ocupado,
  hacer,
}: {
  d: DiferenciaContacto;
  gestion: boolean;
  verReceta: boolean;
  ocupado: boolean;
  hacer: Accion;
}) {
  const opciones: [DecisionDiferencia, string][] =
    d.campo === 'clinica'
      ? [
          ['ha_cambiado', 'Ha cambiado de clínica'],
          ['trabaja_en_las_dos', 'Trabaja en las dos'],
          ['es_un_error', 'Es un error'],
        ]
      : [
          ['usar_nuevo', `Usar «${d.valorNuevo}»`],
          ['mantener', `Mantener «${d.valorConocido ?? 'sin dato'}»`],
        ];
  return (
    <li className="flex flex-col gap-2 py-3" data-testid="diferencia">
      <p>
        <strong>{d.nombre}</strong> · {ENTIDAD[d.entidad]} · {CAMPO[d.campo]}
      </p>
      <dl className="grid gap-x-4 sm:grid-cols-[auto_1fr]">
        <dt className="font-medium">En la ficha de la app</dt>
        <dd>{d.valorConocido ?? 'Sin dato'}</dd>
        <dt className="font-medium">{d.origen === 'receta' ? 'En la receta' : 'En Siweb360'}</dt>
        <dd>{d.valorNuevo}</dd>
      </dl>
      <p className="text-sm text-texto-atenuado">
        Detectada el {fecha(d.fecha.slice(0, 10))}
        {d.recetaId && verReceta && (
          <>
            {' · '}
            <Link to="/recetas/$id/revision" params={{ id: d.recetaId }} className="underline">
              Ver la receta
            </Link>
          </>
        )}
      </p>
      {gestion && (
        <div className="flex flex-wrap gap-2">
          {opciones.map(([decision, texto]) => (
            <Boton
              key={decision}
              variante="secundario"
              tamano="sm"
              disabled={ocupado}
              onClick={() =>
                void hacer(
                  () => post(`/api/contactos/diferencias/${d.id}/resolver`, { decision }),
                  'Diferencia resuelta',
                )
              }
            >
              {texto}
            </Boton>
          ))}
        </div>
      )}
    </li>
  );
}

export function PorRevisar({
  c,
  gestion,
  admin,
  ocupado,
  hacer,
}: {
  c: ContactoPorRevisar;
  gestion: boolean;
  admin: boolean;
  ocupado: boolean;
  hacer: Accion;
}) {
  const [notasRevisadas, setNotasRevisadas] = useState(false);
  const ruta = `/api/contactos/${c.entidad}/${c.id}`;
  const resolver = (body: ResolverContactoBody, ok: string) =>
    hacer(() => post(`${ruta}/resolver`, body), ok);
  const detenido = ['dudoso', 'por_comprobar', 'fallido', 'no_disponible'].includes(c.estado);
  // Sin los datos mínimos, la API rechaza cualquiera de estas decisiones.
  const decidible = detenido && !c.falta;
  // Con un contacto ya creado por la app, otro lo duplicaría: se reintenta el mismo.
  const puedeCrear = detenido && (c.contactId === null || c.estado === 'no_disponible');
  return (
    <li className="flex flex-col gap-2 py-3" data-testid="por-revisar">
      <p>
        <strong>{c.nombre}</strong> · {ENTIDAD[c.entidad]}
      </p>
      <p className="text-sm">
        {ESTADO[c.estado]}.{c.motivo && ` ${textoMotivoContacto(c.motivo)}`}
        {c.falta && c.falta !== c.motivo && ` ${textoMotivoContacto(c.falta)}`}
        {c.notasPendientes && c.motivo !== 'NOTAS_DANADAS' && ' Sus notas en Siweb360 están sin actualizar.'}
      </p>
      {gestion && c.mismas.length > 0 && (
        <div className="flex flex-col gap-1 text-sm">
          <p>La app ya conoce una clínica con este nombre. Si es la misma, se juntan las dos fichas:</p>
          <ul className="divide-y rounded-xl border border-borde px-3">
            {c.mismas.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <strong>{x.nombre}</strong> · {x.direccion ?? 'Sin dirección'}
                </span>
                <Boton
                  variante="secundario"
                  tamano="sm"
                  disabled={ocupado}
                  aria-label={`Es la misma: ${x.nombre}, ${x.direccion ?? 'sin dirección'}`}
                  onClick={() =>
                    void resolver({ accion: 'es_la_misma', fichaId: x.id }, 'Las dos fichas ya son una')
                  }
                >
                  Es la misma
                </Boton>
              </li>
            ))}
          </ul>
        </div>
      )}
      {gestion && c.falta && <Completar c={c} ruta={ruta} ocupado={ocupado} hacer={hacer} />}
      {gestion && decidible && <Candidatos ruta={ruta} ocupado={ocupado} resolver={resolver} />}
      {gestion && decidible && (
        <div className="flex flex-wrap gap-2">
          {puedeCrear && (
            <Boton
              variante="secundario"
              tamano="sm"
              disabled={ocupado}
              onClick={() => void resolver({ accion: 'crear_nuevo' }, 'Se dará de alta en Siweb360')}
            >
              No es ninguno: crear nuevo
            </Boton>
          )}
          <Boton
            variante="secundario"
            tamano="sm"
            disabled={ocupado}
            onClick={() => void resolver({ accion: 'reintentar' }, 'Se volverá a intentar')}
          >
            Reintentar
          </Boton>
        </div>
      )}
      {gestion && c.notasPendientes && c.estado === 'registrado' && (
        <div className="flex flex-col items-start gap-2">
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={notasRevisadas}
              onChange={(e) => setNotasRevisadas(e.target.checked)}
            />
            He mirado las notas de este contacto en Siweb360 y no hay nada que se pueda perder
          </label>
          <Boton
            variante="secundario"
            tamano="sm"
            disabled={ocupado || !notasRevisadas}
            onClick={() =>
              void resolver({ accion: 'escribir_notas', confirmar: true }, 'Se escribirán las notas')
            }
          >
            Escribir las notas
          </Boton>
        </div>
      )}
      {admin && c.motivo === 'YA_ES_CLIENTE' && (
        <Boton
          variante="secundario"
          tamano="sm"
          className="self-start"
          disabled={ocupado}
          onClick={() => void resolver({ accion: 'visto' }, 'Quitado de la lista')}
        >
          Visto
        </Boton>
      )}
    </li>
  );
}

type Datos = Extract<
  keyof CompletarContactoBody,
  'numColegiado' | 'colegio' | 'direccion' | 'telefono' | 'cif'
>;
const ETIQUETA_DATO: Record<Datos, string> = {
  numColegiado: 'Nº de colegiado',
  colegio: 'Colegio (provincia)',
  direccion: 'Dirección',
  telefono: 'Teléfono',
  cif: 'CIF',
};

/** Pide solo lo que impide el alta. */
function Completar({
  c,
  ruta,
  ocupado,
  hacer,
}: {
  c: ContactoPorRevisar;
  ruta: string;
  ocupado: boolean;
  hacer: Accion;
}) {
  const [v, setV] = useState<CompletarContactoBody>({});
  const campos: Datos[] =
    c.entidad === 'clinica'
      ? ['direccion', 'telefono', 'cif']
      : c.falta === 'FALTA_COLEGIO'
        ? ['colegio']
        : ['numColegiado', 'colegio'];
  const datos = Object.fromEntries(Object.entries(v).filter(([, x]) => x?.trim()));
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void hacer(() => put(ruta, datos), 'Datos guardados');
      }}
    >
      {campos.map((k) => (
        <Campo
          key={k}
          etiqueta={ETIQUETA_DATO[k]}
          value={v[k] ?? ''}
          onChange={(e) => setV({ ...v, [k]: e.target.value })}
        />
      ))}
      <Boton type="submit" variante="secundario" disabled={ocupado || !Object.keys(datos).length}>
        Guardar
      </Boton>
    </form>
  );
}

/** Contactos de Siweb360 que pueden ser este. Se piden al abrirlos: cada consulta va a Siweb360. */
function Candidatos({
  ruta,
  ocupado,
  resolver,
}: {
  ruta: string;
  ocupado: boolean;
  resolver: (body: ResolverContactoBody, ok: string) => Promise<void>;
}) {
  const [abierto, setAbierto] = useState(false);
  const q = useQuery({
    queryKey: ['contacto-candidatos', ruta],
    queryFn: () => get<{ candidatos: ContactoEncontrado[] }>(`${ruta}/candidatos`),
    enabled: abierto,
    retry: false,
    refetchOnWindowFocus: false,
  });
  if (!abierto)
    return (
      <Boton variante="texto" tamano="sm" className="self-start" onClick={() => setAbierto(true)}>
        Ver los contactos parecidos de Siweb360
      </Boton>
    );
  if (q.error) return <Mensaje tipo="error">{(q.error as Error).message}</Mensaje>;
  if (!q.data) return <Cargando texto="Buscando en Siweb360…" />;
  if (!q.data.candidatos.length) return <p className="text-sm">No hay ninguno parecido en Siweb360.</p>;
  return (
    <ul className="divide-y rounded-xl border border-borde px-3 text-sm">
      {q.data.candidatos.map(
        (x) =>
          x.contactId !== null && (
            <li key={x.contactId} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <DatosContacto c={x} />
              <Boton
                variante="secundario"
                tamano="sm"
                disabled={ocupado}
                aria-label={`Es este: ${x.nombre}`}
                onClick={() =>
                  void resolver(
                    { accion: 'relacionar', contactId: x.contactId! },
                    'Relacionado con el contacto de Siweb360',
                  )
                }
              >
                Es este
              </Boton>
            </li>
          ),
      )}
    </ul>
  );
}

const RESULTADO: Record<ConciliacionContactos['estado'], string> = {
  en_curso: 'En curso',
  completa: 'Completa',
  incompleta: 'Incompleta: Siweb360 falló o se cortó',
};

function Conciliaciones({ admin, ocupado, hacer }: { admin: boolean; ocupado: boolean; hacer: Accion }) {
  const q = useQuery({
    queryKey: ['contactos-conciliaciones'],
    queryFn: () => get<{ conciliaciones: ConciliacionContactos[] }>('/api/contactos/conciliaciones'),
    refetchInterval: (x) =>
      x.state.data?.conciliaciones.some((c) => c.estado === 'en_curso') ? 3000 : false,
  });
  return (
    <Tarjeta
      titulo="Conciliaciones"
      subtitulo="Cada lunes se compara lo que sabe la app con Siweb360. Lo que falta se completa y lo que no coincide pasa a «Diferencias»."
      acciones={
        admin && (
          <Boton
            disabled={ocupado}
            onClick={() =>
              void hacer(
                () => post('/api/contactos/conciliar'),
                'Conciliación en marcha: puede tardar unos minutos',
              )
            }
          >
            Conciliar ahora
          </Boton>
        )
      }
    >
      {q.error && <Mensaje tipo="error">{(q.error as Error).message}</Mensaje>}
      {q.data && !q.data.conciliaciones.length && (
        <Mensaje tipo="info">Todavía no se ha hecho ninguna.</Mensaje>
      )}
      <ul className="divide-y">
        {q.data?.conciliaciones.map((c) => (
          <li key={c.id} className="py-2">
            <strong>{fecha(c.inicio.slice(0, 10))}</strong> · {c.origen === 'semanal' ? 'Semanal' : 'Manual'}{' '}
            · {RESULTADO[c.estado]}
            {c.resumen && (
              <p className="text-sm">
                Revisados: {c.resumen.revisados} · Completados: {c.resumen.completados} · Diferencias nuevas:{' '}
                {c.resumen.diferencias} · Ya no disponibles: {c.resumen.noDisponibles} · Sin comparar:{' '}
                {c.resumen.noComparados}
                {c.resumen.noComparables.length > 0 &&
                  ` · Siweb360 no permite leer: ${c.resumen.noComparables.map(nombreCampo).join(', ')}`}
              </p>
            )}
          </li>
        ))}
      </ul>
    </Tarjeta>
  );
}
