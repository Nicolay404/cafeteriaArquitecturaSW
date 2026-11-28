import { spawn } from 'node:child_process';
import { localEnvironments } from './local-adapters.js';
import { portBase } from './release-local.js';
import { isMain } from '../local-environment.js';

// T046 — staging automático en LOCAL (alcance-local.md): empaqueta el commit actual como candidato,
// lo libera a staging (migración previa, API y worker antes que la web, smoke por versión; si algo
// falla se conserva la versión anterior y se alerta: lo hace el orquestador) y después pasa el smoke
// de navegador contra ese candidato. Se detiene en el primer paso que falle.

export interface Step {
  name: string;
  command: string[];
  env?: Record<string, string>;
}

export interface StepResult {
  code: number;
  output: string;
}

export type Runner = (step: Step) => Promise<StepResult>;

const CANDIDATE = /cand-[0-9a-f]{12}/g;

export async function runStaging(deps: {
  run: Runner;
  sha: string;
  base: number;
  log: (line: string) => void;
}): Promise<number> {
  const { run, sha, log } = deps;
  const execute = async (step: Step) => {
    log(`→ ${step.name}`);
    const result = await run(step);
    if (result.code !== 0) log(`FALLO en «${step.name}» (código ${result.code})`);
    return result;
  };

  const packaged = await execute({
    name: 'empaquetar el candidato',
    command: ['pnpm', 'candidate:package', '--sha', sha],
  });
  if (packaged.code !== 0) return packaged.code;
  const candidate = packaged.output.match(CANDIDATE)?.at(-1);
  if (!candidate) {
    log('FALLO: el empaquetado no informó el identificador del candidato');
    return 1;
  }
  const released = await execute({
    name: `liberar ${candidate} a staging`,
    command: ['pnpm', 'release', '--candidate', candidate, '--env', 'staging'],
  });
  if (released.code !== 0) return released.code;

  const ports = localEnvironments(deps.base).staging;
  const smoke = await execute({
    name: 'smoke de navegador contra staging',
    command: ['pnpm', 'test:smoke'],
    env: {
      SMOKE_WEB_URL: `http://127.0.0.1:${ports.web}`,
      SMOKE_API_URL: `http://127.0.0.1:${ports.api}`,
      SMOKE_ENV: 'staging',
      SMOKE_VERSION: sha,
    },
  });
  if (smoke.code === 0) log(`Staging correcto con ${candidate} (${sha.slice(0, 7)})`);
  return smoke.code;
}

/** Ejecuta un paso mostrando su salida y guardándola. Los argumentos son fijos, salvo el SHA validado. */
export const spawnStep: Runner = (step) =>
  new Promise((resolve, reject) => {
    const [command, ...args] = step.command;
    const child = spawn(command!, args, {
      env: { ...process.env, ...step.env },
      // En Windows pnpm es un .cmd y necesita el intérprete.
      shell: process.platform === 'win32',
    });
    let output = '';
    for (const stream of [child.stdout, child.stderr])
      stream.on('data', (chunk: Buffer) => {
        const text = chunk.toString();
        output += text;
        process.stdout.write(text);
      });
    child.once('error', reject);
    child.once('close', (code) => resolve({ code: code ?? 1, output }));
  });

export function assertSha(value: string | undefined): string {
  if (!value || !/^[0-9a-f]{40}$/.test(value))
    throw new Error('Se espera el SHA completo del commit (40 hexadecimales)');
  return value;
}

if (isMain(import.meta.url)) {
  void (async () => {
    const head = await spawnStep({ name: 'SHA actual', command: ['git', 'rev-parse', 'HEAD'] });
    const sha = assertSha(process.env['STAGING_SHA'] ?? head.output.trim());
    process.exitCode = await runStaging({
      run: spawnStep,
      sha,
      base: portBase(),
      log: (line) => console.log(line),
    });
  })().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'No se pudo liberar a staging');
    process.exitCode = 1;
  });
}
