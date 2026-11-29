import { createClient } from 'redis';
import type { EstadoOperativoProducto, MenuPublicadoCacheado } from './horarios.js';

// Caché Redis versionada del catálogo público (T007 / research D-08).
// La clave de datos incluye un número de versión que se incrementa atómicamente con INCR en cada
// modificación. Así, una lectura lenta en curso que termine después de una invalidación escribe
// en la versión anterior (vN) y nunca contamina la versión nueva (vN+1). Si Redis falla, la lectura
// degrada de forma segura consultando directamente PostgreSQL.

export interface DatosPublicosCacheados {
  menus: MenuPublicadoCacheado[];
  disponibilidadPorProducto: Record<string, EstadoOperativoProducto>;
}

export interface CatalogoCacheConfig {
  redisUrl: string;
  prefix: string;
  ttlSeconds?: number;
}

const TIMEOUT_MS = 800;

function withTimeout<T>(op: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    op,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Redis timeout')), TIMEOUT_MS);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export class CatalogoCache {
  private readonly client: ReturnType<typeof createClient>;
  private readonly ttlSeconds: number;
  private connectPromise: Promise<void> | null = null;

  constructor(private readonly config: CatalogoCacheConfig) {
    this.ttlSeconds = config.ttlSeconds ?? 60;
    this.client = createClient({
      url: config.redisUrl,
      socket: { connectTimeout: TIMEOUT_MS, reconnectStrategy: false },
    });
    this.client.on('error', () => {});
  }

  private get versionKey(): string {
    return `${this.config.prefix}:version`;
  }

  private dataKey(version: string): string {
    return `${this.config.prefix}:publico:v${version}`;
  }

  private async ensureConnected(): Promise<boolean> {
    if (this.client.isReady) return true;
    try {
      if (!this.connectPromise) {
        this.connectPromise = withTimeout(this.client.connect()).then(
          () => {
            this.connectPromise = null;
          },
          (err) => {
            this.connectPromise = null;
            throw err;
          },
        );
      }
      await this.connectPromise;
      return this.client.isReady;
    } catch {
      return false;
    }
  }

  async obtenerOCargar(
    loader: () => Promise<DatosPublicosCacheados>,
  ): Promise<DatosPublicosCacheados> {
    let versionAlLeer: string | null = null;
    if (await this.ensureConnected()) {
      try {
        versionAlLeer = (await withTimeout(this.client.get(this.versionKey))) ?? '0';
        const raw = await withTimeout(this.client.get(this.dataKey(versionAlLeer)));
        if (raw) return JSON.parse(raw) as DatosPublicosCacheados;
      } catch {
        versionAlLeer = null;
      }
    }

    const datos = await loader();

    if (versionAlLeer !== null && this.client.isReady) {
      try {
        await withTimeout(
          this.client.set(this.dataKey(versionAlLeer), JSON.stringify(datos), {
            EX: this.ttlSeconds,
          }),
        );
      } catch {
        // Degradación segura: si Redis falla al escribir caché, devolvemos los datos de BD.
      }
    }
    return datos;
  }

  async invalidar(): Promise<void> {
    if (!(await this.ensureConnected())) return;
    try {
      await withTimeout(this.client.incr(this.versionKey));
    } catch {
      // Si Redis no responde, el TTL y la degradación directa a Postgres protegen la lectura.
    }
  }

  async close(): Promise<void> {
    if (this.client.isOpen) {
      try {
        await this.client.quit();
      } catch {
        this.client.destroy();
      }
    }
  }
}
