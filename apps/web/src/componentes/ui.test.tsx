import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { ratioContraste } from '../estilos.test';
import { EstadoBusqueda } from './estado-busqueda';
import { Boton, Campo, Cargando, Dialogo, Etiqueta, Info, Mensaje, Pildora, Tarjeta } from './ui';

describe('Primitivas de UI (apps/web/src/componentes/ui.tsx)', () => {
  describe('Tarjeta', () => {
    it('renderiza estructura estándar con clases de elevación, bordes y temas claro/oscuro', () => {
      const html = renderToString(
        <Tarjeta titulo="Título de Prueba" subtitulo="Subtítulo informativo">
          <p>Contenido interno</p>
        </Tarjeta>,
      );

      // Elemento raíz semántico section
      expect(html).toContain('<section');
      expect(html).toContain('rounded-xl');
      expect(html).toContain('bg-superficie');
      expect(html).toContain('border-borde');
      expect(html).toContain('shadow-xs');
      expect(html).toContain('text-marca');
      expect(html).toContain('text-texto-atenuado');
      expect(html).toContain('Título de Prueba');
      expect(html).toContain('Subtítulo informativo');
      expect(html).toContain('Contenido interno');
    });

    it('renderiza variante destacada con borde de acento y sombra pronunciada', () => {
      const html = renderToString(
        <Tarjeta destacada titulo="Tarjeta Destacada">
          <span>Contenido destacado</span>
        </Tarjeta>,
      );

      expect(html).toContain('border-2');
      expect(html).toContain('border-marca/40');
      expect(html).toContain('shadow-md');
    });

    it('renderiza contenedor de acciones cuando se proporcionan', () => {
      const html = renderToString(
        <Tarjeta acciones={<button type="button">Acción</button>}>
          <div>Cuerpo</div>
        </Tarjeta>,
      );

      expect(html).toContain('mt-4 flex flex-wrap items-center gap-3');
      expect(html).toContain('Acción');
    });
  });

  describe('Boton', () => {
    it('variante principal: usa estilos de alto contraste en claro y oscuro', () => {
      const html = renderToString(<Boton variante="principal">Guardar</Boton>);

      expect(html).toContain('bg-accion');
      expect(html).toContain('text-sobre-accion');
      expect(html).toContain('hover:bg-accion-hover');

      // No debe suprimir el outline accesible por defecto
      expect(html).not.toContain('outline-none');
      expect(html).not.toContain('focus:outline-none');
    });

    it('variantes secundario, contorno, peligro y texto aplican sus clases respectivas', () => {
      const secundario = renderToString(<Boton variante="secundario">Secundario</Boton>);
      expect(secundario).toContain('bg-secundario text-marca');

      const contorno = renderToString(<Boton variante="contorno">Contorno</Boton>);
      expect(contorno).toContain('border-borde-campo');

      const peligro = renderToString(<Boton variante="peligro">Eliminar</Boton>);
      expect(peligro).toContain('bg-noconforme-bg text-noconforme');

      const texto = renderToString(<Boton variante="texto">Cancelar</Boton>);
      expect(texto).toContain('text-marca underline');
    });

    it('todas las tallas miden al menos 44 px de alto', () => {
      expect(renderToString(<Boton tamano="sm">Pequeño</Boton>)).toContain('min-h-11');
      expect(renderToString(<Boton tamano="md">Medio</Boton>)).toContain('min-h-11');
      expect(renderToString(<Boton tamano="lg">Grande</Boton>)).toContain('min-h-12');
    });

    it('estado cargando desactiva el botón y muestra spinner accesible', () => {
      const html = renderToString(<Boton cargando>Procesando</Boton>);

      expect(html).toContain('disabled=""');
      expect(html).toContain('aria-busy="true"');
      expect(html).toContain('animate-spin');
    });
  });

  describe('Dialogo y Pildora', () => {
    it('Dialogo se anuncia con su título y no ofrece otro cierre que los botones del pie', () => {
      const html = renderToString(
        <Dialogo titulo="Dispensar igualmente" idTitulo="titulo-x" pie={<Boton>Cancelar</Boton>}>
          <p>Cuerpo</p>
        </Dialogo>,
      );
      expect(html).toContain('role="dialog"');
      expect(html).toContain('aria-modal="true"');
      expect(html).toContain('aria-labelledby="titulo-x"');
      expect(html).toMatch(/<h2 id="titulo-x"[^>]*>Dispensar igualmente/);
      expect(html.match(/<button/g)).toHaveLength(1);
    });

    it('Pildora lleva icono y texto, nunca solo color', () => {
      const html = renderToString(
        <Pildora tono="dispensar" icono={<svg aria-hidden="true" />}>
          Confirmado
        </Pildora>,
      );
      expect(html).toContain('<svg');
      expect(html).toContain('Confirmado');
      expect(html).toContain('text-dispensar');
    });
  });

  describe('Info y Accesibilidad de Foco', () => {
    it('Info incluye anillo accesible focus-visible:ring-2 focus-visible:ring-dorado y rol tooltip', () => {
      const html = renderToString(<Info texto="Texto de aclaración legal" />);

      // Elemento interactivo para teclado
      expect(html).toContain('tabindex="0"');
      expect(html).toContain('aria-label="Ayuda"');
      expect(html).toContain('focus-visible:ring-2');
      expect(html).toContain('focus-visible:ring-dorado');

      // Tooltip accesible
      expect(html).toContain('role="tooltip"');
      expect(html).toContain('Texto de aclaración legal');
    });

    it('tooltip de Info mantiene alto contraste (>= 4.5:1) con fondo oscuro invariable en claro y oscuro', () => {
      const html = renderToString(<Info texto="Texto de aclaración legal" />);

      // Debe utilizar bg-mmx-noche con text-white para asegurar alto contraste (16.97:1) en ambos temas
      expect(html).toContain('bg-mmx-noche');
      expect(html).toContain('text-white');
      // No debe usar bg-texto que en modo oscuro cambiaría a #f2f8f9 causando colisión de contraste (1.07:1)
      expect(html).not.toContain('bg-texto');

      // Verificación matemática del ratio de contraste W3C WCAG 2.1
      const fondoTooltip = '#002028'; // --color-mmx-noche
      const textoTooltip = '#ffffff'; // text-white
      const contraste = ratioContraste(fondoTooltip, textoTooltip);
      expect(contraste).toBeGreaterThanOrEqual(4.5);
      expect(contraste).toBeGreaterThanOrEqual(7.0); // Cumple AAA (16.97:1)
    });
  });

  describe('Etiqueta', () => {
    it('renderiza texto base y soporte para ayuda', () => {
      const html = renderToString(<Etiqueta texto="Dosis prescrita" />);
      expect(html).toContain('font-medium text-texto');
      expect(html).toContain('Dosis prescrita');
    });

    it('renderiza badge "Revisar" con dorado accesible en ambos modos cuando dudoso=true', () => {
      const html = renderToString(<Etiqueta texto="Código Nacional" dudoso />);

      expect(html).toContain('Revisar');
      expect(html).toContain('bg-dorado-bg');
      expect(html).toContain('text-dorado');
      expect(html).toContain('ring-1 ring-dorado/30');
    });
  });

  describe('Campo', () => {
    it('renderiza input con etiqueta y borde estándar', () => {
      const html = renderToString(<Campo etiqueta="Número de colegiado" placeholder="12345" />);

      expect(html).toContain('Número de colegiado');
      expect(html).toContain('border-borde');
      expect(html).toContain('bg-superficie');
      expect(html).toContain('placeholder="12345"');
    });

    it('renderiza estado de error accesible con aria-invalid y texto no conforme', () => {
      const html = renderToString(<Campo etiqueta="Firma" error="Firma no válida" />);

      expect(html).toContain('aria-invalid="true"');
      expect(html).toContain('border-noconforme');
      expect(html).toContain('bg-noconforme-bg');
      expect(html).toContain('Firma no válida');
    });

    it('renderiza estado dudoso con borde y fondo dorado', () => {
      const html = renderToString(<Campo etiqueta="Lote" dudoso />);

      expect(html).toContain('border-dorado');
      expect(html).toContain('bg-dorado-bg/50');
      expect(html).toContain('Revisar');
    });
  });

  describe('Mensaje y Cargando', () => {
    it('Mensaje aplica clases regulatorias y roles ARIA apropiados', () => {
      const error = renderToString(<Mensaje tipo="error">Error crítico</Mensaje>);
      expect(error).toContain('role="alert"');
      expect(error).toContain('bg-noconforme-bg');
      expect(error).toContain('text-noconforme');

      const aviso = renderToString(<Mensaje tipo="aviso">Aviso importante</Mensaje>);
      expect(aviso).toContain('role="status"');
      expect(aviso).toContain('bg-sustituir-bg');
      expect(aviso).toContain('text-sustituir');

      const ok = renderToString(<Mensaje tipo="ok">Completado</Mensaje>);
      expect(ok).toContain('role="status"');
      expect(ok).toContain('bg-dispensar-bg');
      expect(ok).toContain('text-dispensar');

      const info = renderToString(<Mensaje tipo="info">Nota informativa</Mensaje>);
      expect(info).toContain('role="status"');
      expect(info).toContain('bg-pedir-bg');
      expect(info).toContain('text-pedir');
    });

    it('Cargando muestra animación accesible y texto', () => {
      const html = renderToString(<Cargando texto="Verificando receta…" />);
      expect(html).toContain('role="status"');
      expect(html).toContain('animate-spin');
      expect(html).toContain('Verificando receta…');
    });
  });

  describe('EstadoBusqueda (buscadores de medicamentos)', () => {
    const html = (estado: Parameters<typeof EstadoBusqueda>[0]['estado'], resultados = 0) =>
      renderToString(
        <EstadoBusqueda estado={estado} texto=" amoxi " resultados={resultados} onReintentar={() => {}} />,
      ).replaceAll('<!-- -->', ''); // marcas de React entre trozos de texto

    it('buscando: zona de estado anunciada, icono decorativo y texto «Buscando»', () => {
      const h = html('buscando');
      expect(h).toContain('role="status"');
      expect(h).toContain('aria-live="polite"');
      expect(h).toContain('animate-spin');
      expect(h).toContain('aria-hidden="true"');
      expect(h).toContain('Buscando «amoxi»…');
    });

    it('error ofrece «Volver a intentar» y vacío no se confunde con error', () => {
      expect(html('error')).toContain('Volver a intentar');
      expect(html('vacio')).toContain('No se ha encontrado ningún medicamento con «amoxi»');
      expect(html('vacio')).not.toContain('No se ha podido consultar');
    });

    it('resultados: el número solo se anuncia al lector de pantalla', () => {
      const h = html('resultados', 4);
      expect(h).toContain('sr-only');
      expect(h).toContain('resultados');
    });
  });
});
