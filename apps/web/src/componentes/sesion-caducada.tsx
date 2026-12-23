import { LogIn } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { Boton, Dialogo } from './ui';

/** Aviso bloqueante cuando la sesión caduca mientras se trabaja; no se redirige sin avisar (FR-007). */
export function SesionCaducada() {
  const { iniciarSesion } = useAuth();
  return (
    <Dialogo
      rol="alertdialog"
      titulo="Tu sesión ha caducado"
      icono={<LogIn className="h-5 w-5" />}
      ancho="max-w-md"
      pie={<Boton onClick={iniciarSesion}>Volver a iniciar sesión</Boton>}
    >
      <p>Los cambios sin guardar de esta pantalla se pueden perder.</p>
    </Dialogo>
  );
}
