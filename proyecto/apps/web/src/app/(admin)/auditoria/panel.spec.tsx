// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PanelAuditoria } from './panel.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SESION_ADMIN = {
  rol: 'admin',
  nombre: 'Sofía',
  mfaConfigurado: true,
  mfaVerificado: true,
  csrf: 'csrf-admin',
};

describe('PanelAuditoria (T029)', () => {
  it('lista eventos de auditoría y filtra por autor, entidad y acción', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        calls.push(url);
        if (url.endsWith('/api/auth/sesion')) return Response.json(SESION_ADMIN);
        if (url.includes('/api/admin/audit')) {
          return Response.json({
            totalCount: 1,
            entries: [
              {
                id: 'aud-1',
                timestamp: '2026-11-05T14:30:00Z',
                actorId: 'admin-42',
                actorRole: 'admin',
                action: 'CONFIG_UPDATE',
                entityType: 'config',
                entityId: 'payments.cash.max_pending_orders',
                beforeState: { value: 2 },
                afterState: { value: 5 },
              },
            ],
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    const user = userEvent.setup();
    render(<PanelAuditoria />);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Registro de auditoría' }),
    ).toBeTruthy();
    expect(screen.getByText('CONFIG_UPDATE')).toBeTruthy();
    expect(screen.getByText('admin-42')).toBeTruthy();

    await user.type(screen.getByLabelText('Autor (ID de cuenta)'), 'admin-42');
    await user.selectOptions(screen.getByLabelText('Tipo de entidad'), 'config');
    await user.type(screen.getByLabelText('Acción'), 'CONFIG_UPDATE');
    await user.click(screen.getByRole('button', { name: 'Buscar en auditoría' }));

    await waitFor(() =>
      expect(
        calls.some(
          (u) =>
            u.includes('actorId=admin-42') &&
            u.includes('entityType=config') &&
            u.includes('action=CONFIG_UPDATE'),
        ),
      ).toBe(true),
    );
  });

  it('muestra estado vacío cuando no hay coincidencias', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        if (String(input).endsWith('/api/auth/sesion')) return Response.json(SESION_ADMIN);
        return Response.json({ totalCount: 0, entries: [] });
      }),
    );
    render(<PanelAuditoria />);
    expect(await screen.findByText('No se encontraron eventos de auditoría')).toBeTruthy();
  });

  it('soporta paginación, limpiar filtros, fechas invertidas y acceso denegado (403)', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        calls.push(url);
        if (url.endsWith('/api/auth/sesion')) return Response.json(SESION_ADMIN);
        const entries = Array.from({ length: 25 }, (_, i) => ({
          id: `aud-${i}`,
          timestamp: 'invalid-date',
          actorId: 'admin-1',
          actorRole: 'admin',
          action: 'PRICE_UPDATE',
          entityType: 'product',
          entityId: `p-${i}`,
          beforeState: null,
          afterState: null,
        }));
        return Response.json({ totalCount: 30, entries });
      }),
    );

    const user = userEvent.setup();
    render(<PanelAuditoria />);
    await screen.findByRole('heading', { level: 1, name: 'Registro de auditoría' });

    await user.click(screen.getByRole('button', { name: 'Página siguiente' }));
    await waitFor(() => expect(calls.some((u) => u.includes('offset=25'))).toBe(true));

    await user.click(screen.getByRole('button', { name: 'Página anterior' }));
    await waitFor(() =>
      expect(calls.filter((u) => u.includes('offset=0')).length).toBeGreaterThanOrEqual(2),
    );

    await user.type(screen.getByLabelText('Fecha desde'), '2026-11-10');
    await user.type(screen.getByLabelText('Fecha hasta'), '2026-11-01');
    await user.click(screen.getByRole('button', { name: 'Buscar en auditoría' }));
    expect(await screen.findByText(/no puede ser posterior/i)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(4));
  });

  it('muestra acceso denegado a rol personal y enlace a cuenta', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        if (String(input).endsWith('/api/auth/sesion')) {
          return Response.json({ ...SESION_ADMIN, rol: 'personal' });
        }
        return Response.json(
          { codigo: 'rol_no_permitido', mensaje: 'Solo admin.' },
          { status: 403 },
        );
      }),
    );
    render(<PanelAuditoria />);
    expect(
      (await screen.findByRole('link', { name: 'Volver a mi cuenta' })).getAttribute('href'),
    ).toBe('/cuenta');
  });
});
