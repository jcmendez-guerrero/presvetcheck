import { Link } from '@tanstack/react-router';
import { Mensaje } from './ui';

const TEXTO: Record<string, string> = {
  CLINICA_DISTINTA: 'Este veterinario figuraba en otra clínica.',
  DATO_DISTINTO: 'Algún dato del veterinario o de la clínica no coincide con su ficha.',
};

/** Avisos al guardar una receta (specs/027). No bloquean: la dispensación sigue igual. */
export function AvisosContacto({ avisos }: { avisos: string[] }) {
  const textos = avisos.flatMap((a) => TEXTO[a] ?? []);
  if (!textos.length) return null;
  return (
    <Mensaje tipo="aviso">
      {textos.join(' ')} Puedes seguir: administración o la veterinaria responsable lo revisará en{' '}
      <Link to="/contactos" className="underline">
        Veterinarios y clínicas
      </Link>
      .
    </Mensaje>
  );
}
