import { createClient } from 'redis';
import type {
  EventoTiempoReal,
  LimitadorCodigoRetiro,
  PublicadorTiempoReal,
  ResultadoIntentoCodigo,
} from '../aplicacion/puertos.js';

export const MAX_INTENTOS_CODIGO_RETIRO = 5;
export const VENTANA_CODIGO_RETIRO_SEG = 15 * 60;

/** Publicador en memoria para pruebas unitarias o entornos sin Redis. */
export class PublicadorTiempoRealMemoria implements PublicadorTiempoReal {
  private readonly oyentes = new Set<(evento: EventoTiempoReal) => void>();

  async publicar(evento: EventoTiempoReal): Promise<void> {
    for (const handler of this.oyentes) {
      handler(evento);
    }
  }

  suscribir(handler: (evento: EventoTiempoReal) => void): () => void {
    this.oyentes.add(handler);
    return () => {
      this.oyentes.delete(handler);
    };
  }
}

export interface RedisPubSubClient {
  readonly isOpen: boolean;
  on(event: 'error', listener: (err: unknown) => void): unknown;
  connect(): Promise<unknown>;
  duplicate(): RedisPubSubClient;
  subscribe(channel: string, listener: (message: string) => void): Promise<unknown>;
  publish(channel: string, message: string): Promise<unknown>;
  quit(): Promise<unknown>;
}

export interface RedisKvClient {
  readonly isOpen: boolean;
  on(event: 'error', listener: (err: unknown) => void): unknown;
  connect(): Promise<unknown>;
  get(key: string): Promise<string | null>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
  ttl(key: string): Promise<number>;
  del(key: string): Promise<unknown>;
  quit(): Promise<unknown>;
}

export interface RedisTiempoRealConfig {
  readonly redisUrl: string;
  readonly channel: string;
  readonly clientFactory?: (opts: {
    url: string;
    socket: { connectTimeout: number };
  }) => RedisPubSubClient;
}

/**
 * T020 — Tiempo real multi-instancia con Redis pub/sub (R7, SC-004).
 * Cada instancia recibe cambios por suscripción y los reenvía a sus clientes SSE locales.
 */
export class PublicadorTiempoRealRedis implements PublicadorTiempoReal {
  private readonly oyentes = new Set<(evento: EventoTiempoReal) => void>();
  private pubClient: RedisPubSubClient | null = null;
  private subClient: RedisPubSubClient | null = null;
  private conectando: Promise<void> | null = null;

  constructor(private readonly config: RedisTiempoRealConfig) {}

  private async asegurarConexion(): Promise<void> {
    if (this.pubClient?.isOpen && this.subClient?.isOpen) return;
    if (this.conectando) return this.conectando;

    this.conectando = (async () => {
      const factory =
        this.config.clientFactory ?? ((opts) => createClient(opts) as unknown as RedisPubSubClient);
      const pub = factory({
        url: this.config.redisUrl,
        socket: { connectTimeout: 2000 },
      });
      const sub = pub.duplicate();
      pub.on('error', () => {});
      sub.on('error', () => {});
      await pub.connect();
      await sub.connect();
      await sub.subscribe(this.config.channel, (mensaje) => {
        try {
          const evento = JSON.parse(mensaje) as EventoTiempoReal;
          for (const handler of this.oyentes) {
            handler(evento);
          }
        } catch {
          // Mensaje malformado ignorado para no interrumpir el stream.
        }
      });
      this.pubClient = pub;
      this.subClient = sub;
    })().finally(() => {
      this.conectando = null;
    });

    return this.conectando;
  }

  async publicar(evento: EventoTiempoReal): Promise<void> {
    try {
      await this.asegurarConexion();
      await this.pubClient!.publish(this.config.channel, JSON.stringify(evento));
    } catch {
      // Degradación controlada: notifica localmente si Redis no responde en este instante.
      for (const handler of this.oyentes) {
        handler(evento);
      }
    }
  }

  suscribir(handler: (evento: EventoTiempoReal) => void): () => void {
    this.oyentes.add(handler);
    void this.asegurarConexion().catch(() => {});
    return () => {
      this.oyentes.delete(handler);
    };
  }

  async close(): Promise<void> {
    const tareas: Promise<unknown>[] = [];
    if (this.subClient?.isOpen) tareas.push(this.subClient.quit());
    if (this.pubClient?.isOpen) tareas.push(this.pubClient.quit());
    await Promise.allSettled(tareas);
    this.subClient = null;
    this.pubClient = null;
  }
}

/** Limitador en memoria (5 fallos / 15 min) para pruebas unitarias (R2). */
export class LimitadorCodigoRetiroMemoria implements LimitadorCodigoRetiro {
  private readonly intentos = new Map<string, { cuenta: number; expiraEn: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  private obtenerVigente(pedidoId: string): { cuenta: number; expiraEn: number } | null {
    const actual = this.intentos.get(pedidoId);
    if (!actual) return null;
    if (actual.expiraEn <= this.now()) {
      this.intentos.delete(pedidoId);
      return null;
    }
    return actual;
  }

  async verificarBloqueo(pedidoId: string): Promise<ResultadoIntentoCodigo> {
    const actual = this.obtenerVigente(pedidoId);
    const cuenta = actual?.cuenta ?? 0;
    const restantes = Math.max(0, MAX_INTENTOS_CODIGO_RETIRO - cuenta);
    if (cuenta >= MAX_INTENTOS_CODIGO_RETIRO && actual) {
      return {
        bloqueado: true,
        intentosRestantes: 0,
        reintentarEnSegundos: Math.max(1, Math.ceil((actual.expiraEn - this.now()) / 1000)),
      };
    }
    return { bloqueado: false, intentosRestantes: restantes };
  }

  async registrarFallo(pedidoId: string): Promise<ResultadoIntentoCodigo> {
    const actual = this.obtenerVigente(pedidoId);
    const expiraEn = actual ? actual.expiraEn : this.now() + VENTANA_CODIGO_RETIRO_SEG * 1000;
    const cuenta = (actual?.cuenta ?? 0) + 1;
    this.intentos.set(pedidoId, { cuenta, expiraEn });
    const restantes = Math.max(0, MAX_INTENTOS_CODIGO_RETIRO - cuenta);
    return {
      bloqueado: cuenta >= MAX_INTENTOS_CODIGO_RETIRO,
      intentosRestantes: restantes,
      ...(cuenta >= MAX_INTENTOS_CODIGO_RETIRO
        ? { reintentarEnSegundos: Math.max(1, Math.ceil((expiraEn - this.now()) / 1000)) }
        : {}),
    };
  }

  async limpiar(pedidoId: string): Promise<void> {
    this.intentos.delete(pedidoId);
  }
}

/** Limitador de código de retiro respaldado por Redis (5 fallos / 15 min, R2). */
export class LimitadorCodigoRetiroRedis implements LimitadorCodigoRetiro {
  private client: RedisKvClient | null = null;

  constructor(
    private readonly config: {
      readonly redisUrl: string;
      readonly prefix: string;
      readonly clientFactory?: (opts: {
        url: string;
        socket: { connectTimeout: number };
      }) => RedisKvClient;
    },
  ) {}

  private clave(pedidoId: string): string {
    return `${this.config.prefix}:retiro:${pedidoId}`;
  }

  private async getClient(): Promise<RedisKvClient> {
    if (this.client?.isOpen) return this.client;
    const factory =
      this.config.clientFactory ?? ((opts) => createClient(opts) as unknown as RedisKvClient);
    const client = factory({
      url: this.config.redisUrl,
      socket: { connectTimeout: 1000 },
    });
    client.on('error', () => {});
    await client.connect();
    this.client = client;
    return client;
  }

  async verificarBloqueo(pedidoId: string): Promise<ResultadoIntentoCodigo> {
    const client = await this.getClient();
    const key = this.clave(pedidoId);
    const raw = await client.get(key);
    const cuenta = raw ? Number(raw) : 0;
    const restantes = Math.max(0, MAX_INTENTOS_CODIGO_RETIRO - cuenta);
    if (cuenta >= MAX_INTENTOS_CODIGO_RETIRO) {
      const ttl = await client.ttl(key);
      return {
        bloqueado: true,
        intentosRestantes: 0,
        reintentarEnSegundos: ttl > 0 ? ttl : VENTANA_CODIGO_RETIRO_SEG,
      };
    }
    return { bloqueado: false, intentosRestantes: restantes };
  }

  async registrarFallo(pedidoId: string): Promise<ResultadoIntentoCodigo> {
    const client = await this.getClient();
    const key = this.clave(pedidoId);
    const cuenta = await client.incr(key);
    if (cuenta === 1) {
      await client.expire(key, VENTANA_CODIGO_RETIRO_SEG);
    }
    const restantes = Math.max(0, MAX_INTENTOS_CODIGO_RETIRO - cuenta);
    if (cuenta >= MAX_INTENTOS_CODIGO_RETIRO) {
      const ttl = await client.ttl(key);
      return {
        bloqueado: true,
        intentosRestantes: 0,
        reintentarEnSegundos: ttl > 0 ? ttl : VENTANA_CODIGO_RETIRO_SEG,
      };
    }
    return { bloqueado: false, intentosRestantes: restantes };
  }

  async limpiar(pedidoId: string): Promise<void> {
    const client = await this.getClient();
    await client.del(this.clave(pedidoId));
  }

  async close(): Promise<void> {
    if (this.client?.isOpen) {
      await this.client.quit().catch(() => {});
    }
    this.client = null;
  }
}
