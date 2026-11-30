/** Devuelve el origen sin barra final; lanza si el entorno o el destino no están permitidos. */
export function assertSafeTarget(
  environment: string | undefined,
  target: string | undefined,
): string;
