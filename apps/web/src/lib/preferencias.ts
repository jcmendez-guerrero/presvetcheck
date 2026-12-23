/** Preferencias de presentación de este equipo. Nunca lanzan: sin almacenamiento se usa el valor por defecto. */
export function leerPreferencia<T extends string>(clave: string, valores: readonly T[], porDefecto: T): T {
  try {
    const guardado = localStorage.getItem(clave);
    return valores.find((v) => v === guardado) ?? porDefecto;
  } catch {
    return porDefecto;
  }
}

export function guardarPreferencia(clave: string, valor: string): void {
  try {
    localStorage.setItem(clave, valor);
  } catch {
    /* almacenamiento no disponible: la elección dura lo que la página abierta */
  }
}
