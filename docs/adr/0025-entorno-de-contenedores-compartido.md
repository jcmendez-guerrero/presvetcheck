# ADR-25 · Entorno de contenedores compartido en np

- **Estado:** aceptada (JC, 2026-12-26)
- **Especificación:** `specs/034-shared-container-environment/`

## Contexto

La app tenía su propio entorno de Container Apps y su propia subred. Ya hay un entorno compartido con acceso privado a
PostgreSQL y Key Vault, y mantener dos no aporta nada.

## Decisión

- `infra/np` recibe el ID de un entorno existente (`entornoId`). No crea ni modifica entornos ni redes.
- El nombre de la app y el sufijo de los jobs son parámetros. Una app no puede cambiar de entorno: se crea otra al lado,
  se comprueba y después se mueve el dominio.
- La subred compartida se admite en el cortafuegos del storage con su punto de servicio. Se hace con órdenes
  documentadas y no en Bicep, para que este proyecto no pueda sobrescribir una red que usan otros.

## Alternativas

- **Punto de conexión privado para el storage**: no toca la subred compartida, pero añade un recurso con coste mensual.
- **Conservar la creación del entorno como opción**: mantiene justo lo que se quiere retirar.

## Consecuencias

- Cualquier app del entorno compartido tiene ruta de red hasta el storage; el acceso lo siguen decidiendo los permisos.
- Los registros técnicos van al área de trabajo del entorno compartido. Application Insights sigue en la propia, que no se
  puede borrar.
- Mover el dominio exige emitir otro certificado y supone una interrupción breve.
