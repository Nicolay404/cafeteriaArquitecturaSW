import { describe, expect, it } from 'vitest';
import { assertSha, runStaging } from '../../scripts/deploy/staging.js';
import type { Step } from '../../scripts/deploy/staging.js';

// T046 — secuencia del staging local: empaquetar → liberar → smoke; se detiene en el primer fallo.
const sha = 'a'.repeat(40);
const candidate = 'cand-0123456789ab';

async function run(codes: number[], output = `manifiesto candidates/${candidate}.json`) {
  const steps: Step[] = [];
  const lines: string[] = [];
  const code = await runStaging({
    sha,
    base: 5100,
    log: (line) => lines.push(line),
    run: async (step) => {
      steps.push(step);
      return { code: codes[steps.length - 1] ?? 0, output };
    },
  });
  return { code, steps, lines };
}

describe('runStaging', () => {
  it('empaqueta ese SHA, libera el candidato informado y pasa el smoke con su versión', async () => {
    const result = await run([0, 0, 0]);
    expect(result.code).toBe(0);
    expect(result.steps.map((s) => s.command.join(' '))).toEqual([
      `pnpm candidate:package --sha ${sha}`,
      `pnpm release --candidate ${candidate} --env staging`,
      'pnpm test:smoke',
    ]);
    expect(result.steps[2]!.env).toEqual({
      SMOKE_WEB_URL: 'http://127.0.0.1:5100',
      SMOKE_API_URL: 'http://127.0.0.1:5101',
      SMOKE_ENV: 'staging',
      SMOKE_VERSION: sha,
    });
    expect(result.lines.at(-1)).toMatch(/Staging correcto/);
  });

  it.each([
    ['empaquetar', [2], 1],
    ['liberar', [0, 3], 2],
    ['el smoke', [0, 0, 4], 3],
  ])('si falla %s devuelve su código y no sigue', async (_, codes, executed) => {
    const result = await run(codes);
    expect(result.code).toBe(codes.at(-1));
    expect(result.steps).toHaveLength(executed);
    expect(result.lines.join('\n')).toMatch(/FALLO/);
  });

  it('sin identificador de candidato no libera nada', async () => {
    const result = await run([0], 'salida sin identificador');
    expect(result.code).toBe(1);
    expect(result.steps).toHaveLength(1);
  });

  it('solo admite un SHA completo', () => {
    expect(assertSha(sha)).toBe(sha);
    for (const bad of [undefined, '', 'abc', `${sha}; rm -rf /`, 'Z'.repeat(40)])
      expect(() => assertSha(bad)).toThrow(/SHA completo/);
  });
});
