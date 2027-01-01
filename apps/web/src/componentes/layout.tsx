import { useEffect, useState, type ReactNode } from 'react';
import { Outlet, useRouterState } from '@tanstack/react-router';
import { useAuth } from '../lib/auth';
import { guardarPreferencia, leerPreferencia } from '../lib/preferencias';
import { ProveedorMovil } from '../lib/movil';
import { AvisosMovil } from './movil-pc';
import { PaginaAcceso } from './pagina-acceso';
import { SesionCaducada } from './sesion-caducada';
import { ProveedorAsistente } from './asistente';
import { BarraMovil, Sidebar } from './sidebar';
import { Topbar, type ModoTema } from './topbar';

export type { ModoTema };

export function Layout() {
  const { config, estado } = useAuth();
  const anchoCompleto = useRouterState({
    select: (s) => s.matches.some((m) => m.staticData?.anchoCompleto),
  });

  const [tema, setTema] = useState<ModoTema>(() =>
    leerPreferencia('mmx-tema-ui', ['claro', 'oscuro', 'sistema'], 'sistema'),
  );
  const [menuPlegado, setMenuPlegado] = useState(
    () => leerPreferencia('mmx-menu-lateral', ['plegado', 'desplegado'], 'desplegado') === 'plegado',
  );

  const [menuMovilAbierto, setMenuMovilAbierto] = useState(false);

  // Aplicar tema en <html> según selección y preferencias del sistema
  useEffect(() => {
    const aplicarTema = () => {
      const raiz = document.documentElement;
      const prefiereOscuro = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const esOscuro = tema === 'oscuro' || (tema === 'sistema' && prefiereOscuro);

      if (esOscuro) {
        raiz.classList.add('dark');
        raiz.style.colorScheme = 'dark';
      } else {
        raiz.classList.remove('dark');
        raiz.style.colorScheme = 'light';
      }
      guardarPreferencia('mmx-tema-ui', tema);
    };

    aplicarTema();

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const cambioSistema = () => {
      if (tema === 'sistema') aplicarTema();
    };

    mediaQuery.addEventListener('change', cambioSistema);
    return () => mediaQuery.removeEventListener('change', cambioSistema);
  }, [tema]);

  // Sin sesión activa no se muestra nada de la aplicación (ni cabecera ni menú).
  if (estado !== 'activa' && estado !== 'caducada') return <PaginaAcceso estado={estado} />;

  return (
    <ProveedorMovil>
      <div className="min-h-screen flex bg-fondo text-texto transition-colors duration-150 w-full max-w-full overflow-x-clip">
        {/* Columna principal de contenido con Topbar primero en el DOM */}
        <div className="flex flex-1 flex-col min-w-0 order-2 w-full max-w-full overflow-x-clip">
          {/* Al imprimir (albarán de retirada, specs/018) solo sale el contenido de la página. */}
          {/* `contents`: con una caja propia de su altura, la cabecera adhesiva no se quedaría arriba. */}
          <div className="contents print:hidden">
            <Topbar alAbrirMenuMovil={() => setMenuMovilAbierto(true)} tema={tema} alCambiarTema={setTema} />
          </div>

          {/* Banner de modo demostración */}
          {config?.stock === 'demo' && (
            <p className="bg-dorado-bg px-4 py-1 text-center text-sm font-bold text-dorado shrink-0 print:hidden">
              Modo demostración: stock sintético, sin conexión con Siweb360 ·{' '}
              {config.extractor === 'fake'
                ? 'lectura de recetas SIMULADA (EXTRACTOR=fake)'
                : 'lectura de recetas real (Document Intelligence)'}
            </p>
          )}

          <div className="print:hidden">
            <AvisosMovil />
          </div>

          <main
            className={`flex-1 px-4 pt-4 pb-[calc(var(--altura-barra)+24px)] sm:pt-6 ${anchoCompleto ? 'w-full max-w-none xl:px-6' : 'mx-auto w-full max-w-7xl'}`}
          >
            <ProveedorAsistente>
              <Outlet />
            </ProveedorAsistente>
          </main>
          {estado === 'caducada' && <SesionCaducada />}
        </div>

        {/* Barra lateral por 4 secciones + drawer móvil (posicionada a la izquierda en pantalla con order-1) */}
        <div className="contents print:hidden">
          <Sidebar
            abiertoMovil={menuMovilAbierto}
            alCerrarMovil={() => setMenuMovilAbierto(false)}
            tema={tema}
            alCambiarTema={setTema}
            plegado={menuPlegado}
            alCambiarPlegado={(plegado) => {
              setMenuPlegado(plegado);
              guardarPreferencia('mmx-menu-lateral', plegado ? 'plegado' : 'desplegado');
            }}
          />
        </div>
        <BarraMovil />
      </div>
    </ProveedorMovil>
  );
}

export function Pagina({
  titulo,
  descripcion,
  children,
  acciones,
}: {
  titulo: string;
  descripcion?: ReactNode;
  children: ReactNode;
  acciones?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight text-marca">{titulo}</h1>
          {descripcion && <p className="mt-1 text-sm text-texto-atenuado">{descripcion}</p>}
        </div>
        {acciones}
      </div>
      {children}
    </div>
  );
}
