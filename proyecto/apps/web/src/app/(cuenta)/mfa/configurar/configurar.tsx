'use client';

import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import qrcode from 'qrcode-generator';
import { mfaConfirmarRequest } from '@cafeteria/contracts/cuenta';
import type {
  MfaConfirmarResponse,
  MfaIniciarResponse,
  SesionResponse,
} from '@cafeteria/contracts/cuenta';
import { AccountShell, Button, ErrorSummary, Field, StatusMessage } from '@cafeteria/ui';
import { camposPorNombre, llamar, validar } from '../../cliente-api.ts';
import { SPLIT_SEGURIDAD } from '../../paneles-visuales.ts';

interface QrMatrix {
  size: number;
  cells: { x: number; y: number }[];
}

/** Genera el código QR íntegramente en el navegador; el URI nunca sale de esta pantalla. */
function buildQrMatrix(uri: string): QrMatrix {
  const qr = qrcode(0, 'M');
  qr.addData(uri);
  qr.make();
  const size = qr.getModuleCount();
  const cells: { x: number; y: number }[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (qr.isDark(y, x)) cells.push({ x, y });
    }
  }
  return { size, cells };
}

function formatSecret(secret: string): string {
  return secret.replace(/(.{4})(?=.)/g, '$1 ');
}

function downloadRecoveryCodes(codes: readonly string[]) {
  const text = [
    'Códigos de recuperación — Café de tus ojos',
    'Guárdalos en un lugar seguro. Cada código sirve una sola vez.',
    '',
    ...codes,
    '',
  ].join('\n');
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'codigos-recuperacion-cafeteria.txt';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

type Stage =
  | { kind: 'loading' }
  | { kind: 'unauth' }
  | { kind: 'error'; message: string }
  | { kind: 'setup'; csrf: string; secreto: string; uri: string }
  | { kind: 'done'; codigos: string[] };

export function ConfigurarMfa() {
  const [stage, setStage] = useState<Stage>({ kind: 'loading' });
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [general, setGeneral] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void (async () => {
      const sesion = await llamar<SesionResponse>('sesion', { method: 'GET' });
      if (!active) return;
      if (!sesion.ok) {
        setStage(
          sesion.status === 401
            ? { kind: 'unauth' }
            : { kind: 'error', message: sesion.error.mensaje },
        );
        return;
      }
      const start = await llamar<MfaIniciarResponse>('mfa/activar/iniciar', {
        csrf: sesion.data.csrf,
      });
      if (!active) return;
      if (!start.ok) {
        setStage(
          start.status === 401
            ? { kind: 'unauth' }
            : { kind: 'error', message: start.error.mensaje },
        );
        return;
      }
      setStage({
        kind: 'setup',
        csrf: sesion.data.csrf,
        secreto: start.data.secreto,
        uri: start.data.uri,
      });
    })();
    return () => {
      active = false;
    };
  }, []);

  const qr = useMemo(() => (stage.kind === 'setup' ? buildQrMatrix(stage.uri) : null), [stage]);

  async function copyText(text: string, announcement: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(announcement);
    } catch {
      setCopied('No pudimos copiar automáticamente. Selecciona el texto y cópialo manualmente.');
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (stage.kind !== 'setup') return;
    setAttempt((current) => current + 1);
    setGeneral(null);
    const clean = codigo.replace(/\s+/g, '');
    const checked = validar(mfaConfirmarRequest, { codigo: clean });
    if (!checked.ok) return setError(checked.campos['codigo']);
    setError(undefined);
    setBusy(true);
    const result = await llamar<MfaConfirmarResponse>('mfa/activar/confirmar', {
      body: checked.data,
      csrf: stage.csrf,
    });
    setBusy(false);
    if (result.ok) {
      setCopied(null);
      setStage({ kind: 'done', codigos: result.data.codigosRecuperacion });
      return;
    }
    if (result.status === 401) {
      setStage({ kind: 'unauth' });
      return;
    }
    if (result.error.campos?.length) {
      const byField = camposPorNombre(result.error.campos);
      if (byField['codigo']) return setError(byField['codigo']);
    }
    setGeneral(result.error.mensaje);
  }

  if (stage.kind === 'loading')
    return (
      <AccountShell title="Configurar segundo factor" size="medium">
        <output>Preparando la configuración de tu segundo factor…</output>
      </AccountShell>
    );

  if (stage.kind === 'unauth')
    return (
      <AccountShell title="Tu sesión terminó">
        <StatusMessage kind="error">
          Inicia sesión para configurar el segundo factor de tu cuenta.
        </StatusMessage>
        <p className="cuenta-alternativa">
          <a href="/acceso">Iniciar sesión</a>
        </p>
      </AccountShell>
    );

  if (stage.kind === 'error')
    return (
      <AccountShell
        title="Configurar segundo factor"
        size="medium"
        nav={[{ href: '/cuenta', label: 'Mi cuenta' }]}
      >
        <StatusMessage kind="error">{stage.message}</StatusMessage>
        <p className="cuenta-alternativa">
          <a href="/cuenta">Volver a mi cuenta</a>
        </p>
      </AccountShell>
    );

  if (stage.kind === 'done')
    return (
      <AccountShell
        title="Segundo factor activado"
        intro="Guarda tus códigos de recuperación antes de salir de esta página."
        size="medium"
        nav={[{ href: '/cuenta', label: 'Mi cuenta' }]}
      >
        <StatusMessage kind="warning">
          Estos códigos se muestran una sola vez y no volveremos a enseñártelos. Si pierdes tu
          aplicación de autenticación, cada código te permite entrar una vez.
        </StatusMessage>

        {copied ? <StatusMessage kind="ok">{copied}</StatusMessage> : null}

        <ol className="codigos-lista" aria-label="Códigos de recuperación">
          {stage.codigos.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ol>

        <div className="acciones">
          <Button type="button" onClick={() => downloadRecoveryCodes(stage.codigos)}>
            Descargar códigos (.txt)
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              void copyText(stage.codigos.join('\n'), 'Copiamos todos los códigos de recuperación.')
            }
          >
            Copiar todos
          </Button>
        </div>

        <p className="cuenta-alternativa">
          <a href="/cuenta">Continuar a mi cuenta</a>
        </p>
      </AccountShell>
    );

  const margin = 4;
  const viewSize = qr ? qr.size + margin * 2 : 0;

  return (
    <AccountShell
      title="Configurar segundo factor"
      intro="Añade tu cuenta en una aplicación de autenticación (como Google Authenticator, FreeOTP o Aegis) y confirma con el código de 6 dígitos."
      nav={[{ href: '/cuenta', label: 'Mi cuenta' }]}
      split={SPLIT_SEGURIDAD}
    >
      {general ? <StatusMessage kind="error">{general}</StatusMessage> : null}
      {copied ? <StatusMessage kind="ok">{copied}</StatusMessage> : null}

      <section aria-labelledby="paso-qr-titulo">
        <h2 id="paso-qr-titulo">1. Escanea el código QR o copia la clave</h2>
        <div className="mfa-grid">
          {qr ? (
            <div className="qr-marco">
              <svg
                role="img"
                aria-label="Código QR para añadir la cuenta a tu aplicación de autenticación"
                viewBox={`0 0 ${viewSize} ${viewSize}`}
                width="200"
                height="200"
                shapeRendering="crispEdges"
              >
                <rect width={viewSize} height={viewSize} fill="#ffffff" />
                {qr.cells.map((cell) => (
                  <rect
                    key={`${cell.x}-${cell.y}`}
                    x={cell.x + margin}
                    y={cell.y + margin}
                    width="1"
                    height="1"
                    fill="#1f120b"
                  />
                ))}
              </svg>
            </div>
          ) : null}

          <div>
            <p style={{ marginTop: 0 }}>
              Si no puedes escanear el código QR, escribe o copia esta clave secreta en tu
              aplicación:
            </p>
            <p className="codigo-secreto" data-testid="mfa-secreto">
              {formatSecret(stage.secreto)}
            </p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => void copyText(stage.secreto, 'Copiamos la clave secreta.')}
            >
              Copiar clave
            </Button>
          </div>
        </div>
      </section>

      <section aria-labelledby="paso-confirmar-titulo">
        <h2 id="paso-confirmar-titulo">2. Confirma el código de la aplicación</h2>
        <form onSubmit={(event) => void submit(event)} noValidate>
          <ErrorSummary
            attempt={attempt}
            errors={error ? [{ fieldId: 'codigo', message: error }] : []}
          />
          <Field
            id="codigo"
            name="codigo"
            label="Código de 6 dígitos"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            mono
            maxLength={6}
            hint="Escribe los 6 números que muestra tu aplicación ahora."
            required
            value={codigo}
            onChange={(event) => setCodigo(event.target.value)}
            error={error}
          />
          <Button type="submit" busy={busy} busyLabel="Activando…" block>
            Activar segundo factor
          </Button>
        </form>
      </section>
    </AccountShell>
  );
}
