import type { EventoEntrega } from '../../packages/contracts/src/telemetry.js';
import type { TelemetrySource } from '../../apps/worker/src/telemetry/sources.js';

// Datos SINTÉTICOS para ensayar los paneles en local mientras no haya aprobación para recoger la
// actividad real del equipo (T067). Los identificadores de persona (9001, 9002, 9003) no son de
// nadie. Todo evento lleva `sintetico: true` para no confundirlo con producción.

const sha = (n: number) => n.toString(16).padStart(40, '0');
const ACTORS = [9001, 9002, 9003];

export function syntheticEvents(now: Date, days = 14): EventoEntrega[] {
  const events: EventoEntrega[] = [];
  const at = (daysAgo: number, hour: number) =>
    new Date(now.getTime() - daysAgo * 86_400_000 - hour * 3_600_000).toISOString();
  const push = (
    source: EventoEntrega['source'],
    externalId: string,
    tipo: EventoEntrega['tipo'],
    occurredAt: string,
    payload: EventoEntrega['payload'],
    attempt = 1,
    deploymentId?: string,
  ) =>
    events.push({
      source,
      externalId: `sintetico-${externalId}`,
      attempt,
      tipo,
      occurredAt,
      ...(deploymentId ? { deploymentId } : {}),
      payload: { ...payload, sintetico: true },
    });

  for (let day = days; day >= 1; day--) {
    const actorId = ACTORS[day % ACTORS.length]!;
    const reviewer = ACTORS[(day + 1) % ACTORS.length]!;
    const type = ['feat', 'fix', 'test', 'docs'][day % 4]!;
    push('github', `commit-${day}`, 'commit', at(day, 8), {
      sha: sha(day),
      tipo: type,
      alcance: 'plataforma',
      actorId,
    });
    push('github', `pr-${day}`, 'pr_abierto', at(day, 7), { numero: day, actorId });
    push('github', `review-${day}`, 'revision', at(day, 5), {
      numero: day,
      estado: 'approved',
      actorId: reviewer,
    });
    push('github', `pr-${day}`, 'pr_fusionado', at(day, 3), { numero: day, abiertoMs: 14_400_000 });
    // Un fallo intermitente cada cinco días: se conserva junto al reintento que pasó.
    if (day % 5 === 0)
      push('actions', `run-${day}`, 'ejecucion', at(day, 3), {
        job: 'Calidad del PR',
        rama: 'main',
        sha: sha(day),
        resultado: 'failure',
        durationMs: 240_000,
      });
    push(
      'actions',
      `run-${day}`,
      'ejecucion',
      at(day, 2),
      {
        job: 'Calidad del PR',
        rama: 'main',
        sha: sha(day),
        resultado: 'success',
        durationMs: 200_000 + (day % 4) * 20_000,
      },
      day % 5 === 0 ? 2 : 1,
    );
    push('sonar', `analisis-${day}`, 'calidad', at(day, 2), {
      gate: day === 9 ? 'ERROR' : 'OK',
      cobertura: 82 + (day % 6),
      bugs: day === 9 ? 1 : 0,
      vulnerabilidades: 0,
      duplicacion: 1.2,
    });
    if (day % 3 === 0) {
      const failed = day === 6;
      push(
        'deploy',
        `dep-${day}`,
        'despliegue',
        at(day, 1),
        {
          entorno: 'staging',
          candidato: `cand-${day}`,
          resultado: failed ? 'fallido' : 'correcto',
        },
        1,
        `sintetico-dep-${day}`,
      );
      if (failed)
        push(
          'deploy',
          `dep-${day}`,
          'rollback',
          at(day, 1),
          {
            entorno: 'staging',
            candidato: `cand-${day}`,
            restaurado: true,
            restauracionMs: 180_000,
          },
          1,
          `sintetico-dep-${day}`,
        );
    }
  }
  return events;
}

export function syntheticSource(
  source: EventoEntrega['source'],
  now: () => Date = () => new Date(),
): TelemetrySource {
  return {
    source,
    usaCursor: false,
    collect: async () => syntheticEvents(now()).filter((event) => event.source === source),
  };
}
