import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronRight,
  FileText,
  Globe,
  PackageCheck,
  PackageOpen,
  ShoppingBag,
  Stethoscope,
  type LucideIcon,
} from 'lucide-react';
import { get } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Pagina } from '../componentes/layout';
import { claseBoton } from '../componentes/ui';

interface Contadores {
  sustitucionesPendientes: number;
  recetasNoConformes: number;
  discrepanciasAbiertas: number;
  outboxIncidencias: number;
  pedidosRecibidosPendientesEntrega: number;
  registrosPendientes: number;
}

function obtenerEtiquetaRol(roles?: string[]): string {
  if (!roles || roles.length === 0) return 'Personal de Farmacia';
  if (roles.includes('veterinaria_responsable')) return 'Veterinaria Responsable';
  if (roles.includes('empleado')) return 'Personal de Farmacia';
  if (roles.includes('admin')) return 'Administración';
  return 'Personal de Farmacia';
}

function obtenerFechaMadrid(): string {
  try {
    const formatter = new Intl.DateTimeFormat('es-ES', {
      timeZone: 'Europe/Madrid',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    const formateada = formatter.format(new Date());
    return formateada.charAt(0).toUpperCase() + formateada.slice(1);
  } catch {
    return 'Hoy en Madrid';
  }
}

export function Inicio() {
  const { usuario, tiene, config } = useAuth();
  const q = useQuery({
    queryKey: ['inicio', usuario?.id],
    queryFn: () => get<Contadores>('/api/inicio'),
    enabled: !!usuario,
    staleTime: 0,
  });

  const opera = tiene('empleado', 'veterinaria_responsable');
  const fechaMadrid = obtenerFechaMadrid();
  const etiquetaRol = obtenerEtiquetaRol(usuario?.roles);

  return (
    <Pagina
      titulo={`Hola${usuario ? `, ${usuario.nombre}` : ''}`}
      acciones={
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {usuario && (
            <span className="inline-flex items-center gap-2 rounded-full border border-borde bg-superficie px-3 py-1 text-xs font-semibold text-texto shadow-xs">
              <span className="h-2 w-2 rounded-full bg-marca" aria-hidden />
              {etiquetaRol}
            </span>
          )}
          <span className="inline-flex items-center gap-2 rounded-full border border-dispensar/20 bg-dispensar-bg px-3 py-1 text-xs font-semibold text-dispensar">
            <span className="h-2 w-2 rounded-full bg-dispensar" aria-hidden />
            Mostrador activo
          </span>
          <span className="inline-flex items-center gap-2 text-sm font-medium text-texto-atenuado">
            <Calendar className="h-3.5 w-3.5 text-marca shrink-0" aria-hidden />
            <time dateTime={new Date().toISOString().slice(0, 10)}>{fechaMadrid}</time>
          </span>
        </div>
      }
    >
      {/* ── Banners de Alerta Prioritaria (Feature 11) ── */}
      {q.data && q.data.pedidosRecibidosPendientesEntrega > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-pedir/20 bg-pedir-bg p-4 text-sm text-pedir shadow-xs"
        >
          <div className="flex items-center gap-3">
            <PackageCheck className="h-5 w-5 shrink-0 text-pedir" aria-hidden />
            <div>
              <p className="font-bold">Medicamentos pendientes de entrega</p>
              <p className="text-sm">
                {`Hay ${q.data.pedidosRecibidosPendientesEntrega} ${
                  q.data.pedidosRecibidosPendientesEntrega === 1
                    ? 'receta con medicamentos recibidos por entregar.'
                    : 'recetas con medicamentos recibidos por entregar.'
                }`}
              </p>
            </div>
          </div>
          <Link
            to="/pendientes"
            className="inline-flex items-center gap-2 boton rounded-lg border border-pedir bg-superficie px-4 text-sm font-semibold text-pedir hover:underline"
          >
            <span>Gestionar entregas</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </div>
      )}

      {q.data && q.data.registrosPendientes > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sustituir/30 bg-sustituir-bg p-4 text-sm text-sustituir shadow-xs"
        >
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 shrink-0 text-sustituir" aria-hidden />
            <div>
              <p className="font-bold">Registros oficiales pendientes (RD 1157/2021)</p>
              <p className="text-sm">
                {`Hay ${q.data.registrosPendientes} ${
                  q.data.registrosPendientes === 1 ? 'receta dispensada' : 'recetas dispensadas'
                } con los datos del registro por completar.`}
              </p>
            </div>
          </div>
          <Link
            to="/pendientes"
            className="inline-flex items-center gap-2 boton rounded-lg border border-sustituir bg-superficie px-4 text-sm font-semibold text-sustituir hover:underline"
          >
            <span>Completar registro</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </div>
      )}

      {q.data && q.data.pedidosRecibidosPendientesEntrega === 0 && q.data.registrosPendientes === 0 && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-borde bg-superficie px-4 py-2 text-sm font-medium text-texto-atenuado shadow-xs"
        >
          <CheckCircle2 className="h-4 w-4 text-dispensar shrink-0" aria-hidden />
          <span>Sin alertas prioritarias de mostrador · Todos los registros y entregas al día</span>
        </div>
      )}

      {/* ── Accesos del puesto (Feature 12): «Receta» es la acción principal de la pantalla ── */}
      {opera && (
        <section aria-labelledby="acciones-mostrador-titulo">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="acciones-mostrador-titulo" className="text-xl font-bold text-marca">
              Operaciones de mostrador
            </h2>
            <span className="text-sm text-texto-atenuado max-sm:hidden">Accesos rápidos del puesto</span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {/* data-testid obligatorio: "boton-receta" */}
            <Link
              to="/recetas/nueva"
              data-testid="boton-receta"
              className={`col-span-2 sm:col-span-1 ${ACCESO} ${ACCESO_PRINCIPAL}`}
            >
              <Acceso
                icono={FileText}
                verbo="Iniciar"
                titulo="Receta"
                detalle="Dispensación con receta oficial"
              />
            </Link>
            <Link to="/venta" search={{ canal: 'presencial' }} className={`${ACCESO} ${ACCESO_SECUNDARIO}`}>
              <Acceso
                icono={ShoppingBag}
                verbo="Venta"
                titulo="Venta sin receta"
                detalle="Mostrador presencial y zoosanitarios"
              />
            </Link>
            <Link to="/venta" search={{ canal: 'online' }} className={`${ACCESO} ${ACCESO_SECUNDARIO}`}>
              <Acceso
                icono={Globe}
                verbo="Entrega"
                titulo="Pedido online"
                detalle="Entrega de pedidos web y click & collect"
              />
            </Link>
            <Link to="/recepciones" className={`col-span-2 sm:col-span-1 ${ACCESO} ${ACCESO_SECUNDARIO}`}>
              <Acceso
                icono={PackageOpen}
                verbo="Albaranes"
                titulo="Recepción"
                detalle="Entrada de albaranes y verificación FEFO"
              />
            </Link>
          </div>
        </section>
      )}

      {/* Alta manual de recetas dispensadas fuera de la app (specs/011): solo la veterinaria responsable. */}
      {config?.altaManualHabilitada && tiene('veterinaria_responsable') && (
        <Link
          to="/recetas/manual/nueva"
          data-testid="boton-alta-manual"
          className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-borde bg-superficie p-4 text-sm shadow-xs hover:border-marca/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dorado"
        >
          <span className="flex items-center gap-3">
            <FileText className="h-5 w-5 shrink-0 text-marca" aria-hidden />
            <span>
              <span className="block font-bold text-marca">Alta manual de receta</span>
              <span className="text-sm text-texto-atenuado">
                Recetas ya dispensadas fuera de la aplicación, sin imagen
              </span>
            </span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-marca" aria-hidden />
        </Link>
      )}

      {/* ── 4 Tarjetas de Métricas Operativas (Feature 13 - SPEC §2.1) ── */}
      {q.data && (
        <section aria-labelledby="estado-operativo-titulo">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="estado-operativo-titulo" className="text-xl font-bold text-marca">
              Estado operativo
            </h2>
            <span className="text-sm text-texto-atenuado max-sm:hidden">Monitoreo en tiempo real</span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <TarjetaMetrica
              n={q.data.sustitucionesPendientes}
              titulo="Sustituciones pendientes"
              subtitulo="Aprobación veterinaria diferida"
              enlace="/pendientes"
            />
            <TarjetaMetrica
              n={q.data.discrepanciasAbiertas}
              titulo="Discrepancias con el TPV"
              subtitulo="Tickets sin receta asociada"
              enlace="/pendientes"
            />
            <TarjetaMetrica
              n={q.data.recetasNoConformes}
              titulo="Recetas no conformes"
              subtitulo="Defectos formales o bloqueantes"
              enlace="/pendientes"
            />
            <TarjetaMetrica
              n={q.data.outboxIncidencias}
              titulo="Incidencias de sincronización"
              subtitulo="Movimientos pendientes Siweb360"
              enlace="/pendientes"
            />
          </div>
        </section>
      )}

      {/* ── Paneles de Productividad y Normativa (Feature 14) ── */}
      <section aria-labelledby="paneles-productividad-titulo" className="mt-2">
        <h2 id="paneles-productividad-titulo" className="sr-only">
          Herramientas normativas y de consulta
        </h2>

        <div className="grid gap-4 lg:grid-cols-2">
          {/* Panel 1: Libro Oficial de Registro (RD 1157/2021) */}
          <div className="flex flex-col justify-between rounded-xl bg-superficie p-5 border border-borde shadow-xs">
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-marca/10 text-marca shrink-0">
                    <BookOpen className="h-5 w-5" aria-hidden />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-marca">Libro Oficial de Registro</h3>
                    <p className="text-sm text-texto-atenuado">
                      Trazabilidad legal de tratamientos veterinarios
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center rounded-md bg-marca/10 px-2 py-1 text-xs font-semibold text-marca border border-marca/20 shrink-0">
                  RD 1157/2021
                </span>
              </div>

              <div className="mt-4 space-y-2 text-sm text-texto leading-relaxed max-sm:hidden">
                <p className="flex items-start gap-2">
                  <span className="mt-1 h-1.5 w-1.5 rounded-full bg-marca shrink-0" aria-hidden />
                  <span>
                    <strong>Custodia legal 5 años:</strong> Conservación obligatoria de recetas y apuntes
                    registrales para inspección oficial.
                  </span>
                </p>
                <p className="flex items-start gap-2">
                  <span className="mt-1 h-1.5 w-1.5 rounded-full bg-marca shrink-0" aria-hidden />
                  <span>
                    <strong>Inalterabilidad de apuntes:</strong> Secuencia cronológica estricta con
                    contraasientos contables para cualquier corrección.
                  </span>
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-borde pt-3">
              <span className="text-sm text-texto-atenuado">Exportación mensual y trimestral</span>
              <Link to="/registros" className={claseBoton('secundario')}>
                <span>Consultar Libro Oficial</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </div>
          </div>

          {/* Panel 2: Vademécum CIMAVet & Consultas Rápidas */}
          <div className="flex flex-col justify-between rounded-xl bg-superficie p-5 border border-borde shadow-xs">
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-marca/10 text-marca shrink-0">
                    <Stethoscope className="h-5 w-5" aria-hidden />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-marca">Vademécum Oficial CIMAVet</h3>
                    <p className="text-sm text-texto-atenuado">
                      Base oficial de la Agencia Española de Medicamentos (AEMPS)
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center rounded-md bg-marca/10 px-2 py-1 text-xs font-semibold text-marca border border-marca/20 shrink-0">
                  AEMPS
                </span>
              </div>

              <div className="mt-4 space-y-2 text-sm text-texto leading-relaxed max-sm:hidden">
                <p className="flex items-start gap-2">
                  <span className="mt-1 h-1.5 w-1.5 rounded-full bg-marca shrink-0" aria-hidden />
                  <span>
                    <strong>Condiciones de dispensación:</strong> Verificación de psicótropos, estupefacientes
                    y medicamentos de prescripción obligatoria.
                  </span>
                </p>
                <p className="flex items-start gap-2">
                  <span className="mt-1 h-1.5 w-1.5 rounded-full bg-marca shrink-0" aria-hidden />
                  <span>
                    <strong>Vacío terapéutico:</strong> Cascada prescriptiva y prescripción excepcional (Art.
                    112-114 Reglamento UE 2019/6).
                  </span>
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-borde pt-3">
              <span className="text-sm text-texto-atenuado">Fichas técnicas y prospectos oficiales</span>
              <Link to="/vademecum" className={claseBoton('secundario')}>
                <span>Abrir Vademécum</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </Pagina>
  );
}

const ACCESO =
  'group flex flex-col justify-between rounded-xl border p-4 shadow-xs sm:p-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dorado';
const ACCESO_PRINCIPAL = 'border-transparent bg-accion text-sobre-accion hover:bg-accion-hover';
const ACCESO_SECUNDARIO = 'border-borde bg-superficie text-marca hover:border-marca/40';

function Acceso({
  icono: Icono,
  verbo,
  titulo,
  detalle,
}: {
  icono: LucideIcon;
  verbo: string;
  titulo: string;
  detalle: string;
}) {
  return (
    <>
      <span className="flex items-center justify-between">
        <Icono className="h-7 w-7" aria-hidden />
        <span className="flex items-center gap-1 text-sm font-semibold">
          {verbo} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </span>
      </span>
      <span className="mt-4 block">
        <h3 className="text-lg font-bold text-inherit">{titulo}</h3>
        <span className="mt-1 block text-sm max-sm:hidden">{detalle}</span>
      </span>
    </>
  );
}

interface TarjetaMetricaProps {
  n: number;
  titulo: string;
  subtitulo: string;
  enlace: string;
}

function TarjetaMetrica({ n, titulo, subtitulo, enlace }: TarjetaMetricaProps) {
  const alDia = n === 0;

  return (
    <Link
      to={enlace}
      className="group relative flex flex-col justify-between rounded-xl bg-superficie p-4 sm:p-5 border border-borde shadow-xs hover:border-marca/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dorado"
    >
      <div>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="font-titulo text-4xl font-bold text-marca">{n}</p>
          {alDia ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-dispensar-bg px-2 py-1 text-xs font-semibold text-dispensar border border-dispensar/20 shrink-0">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>Al día</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 rounded-full bg-pedir-bg px-2 py-1 text-xs font-semibold text-pedir border border-pedir/20 shrink-0">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-pedir" aria-hidden />
              <span>
                {n} {n === 1 ? 'pendiente' : 'pendientes'}
              </span>
            </span>
          )}
        </div>

        <h3 className="mt-2 text-sm font-bold text-texto">{titulo}</h3>
        <p className="mt-1 text-sm text-texto-atenuado max-sm:hidden">{subtitulo}</p>
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-borde pt-2 max-sm:hidden">
        <span className="text-sm font-medium text-texto-atenuado">Bandeja de pendientes</span>
        <span className="text-sm font-semibold text-marca flex items-center gap-0.5 ">
          Revisar <ChevronRight className="h-3.5 w-3.5" aria-hidden />
        </span>
      </div>

      <span role="status" aria-atomic="true" className="sr-only">
        {n} {titulo}: {alDia ? 'Al día' : `${n} pendientes`}
      </span>
    </Link>
  );
}
