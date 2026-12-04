import { expect, test } from '@playwright/test';
import { generateSync } from 'otplib';
import { Pool } from 'pg';
import { PgDatabase } from '../../apps/api/src/composition/pg-database.ts';
import { PersonasRepository } from '../../apps/api/src/modules/clientes/personas.repository.ts';
import { PiiCipher } from '../../apps/api/src/modules/clientes/pii-cipher.ts';
import { PasswordPolicy } from '../../apps/api/src/modules/identidad/password-policy.ts';
import { setFlag } from '../../scripts/flags-set.ts';
import { seedAdmin } from '../../scripts/identity/seed-admin.ts';
import { accessible, clearLimits } from './cliente.ts';
import {
  dbUrl,
  env,
  flagsPrefix,
  focoVisible,
  objetivosEn320,
  redisUrl,
  retirarMenu,
  sembrarMenu,
  tabularHasta,
} from './menu-ensayo.ts';
import type { MenuEnsayo } from './menu-ensayo.ts';

// T023 (Spec #5, SC-003): administración de promociones con el teclado y axe. Crear (con
// errores por campo), pausar y reanudar, ver el historial, cancelar el archivado con Escape y
// simular un carrito. Axe sin violaciones no demuestra AAA: falta la revisión manual.

const ADMIN_PASS = 'cafe filtrado con canela de la sierra';
const CAFE = 'Café de olla [Ensayo promociones]';

/** Fecha y hora de la cafetería (UTC−5) en el formato de los campos, desplazada en días. */
function fechaLocal(dias: number, hora = 8): string {
  const d = new Date(Date.now() + dias * 86_400_000 - 5 * 3_600_000);
  return `${d.toISOString().slice(0, 10)}T${String(hora).padStart(2, '0')}:00`;
}

test.describe('T023 — Administración de promociones con teclado (E2E + axe)', () => {
  const correo = `admin-promos-${String(Date.now())}@ejemplo.com`;
  const nombre = `Semana del café ${String(Date.now()).slice(-5)} [Ensayo]`;
  let menu: MenuEnsayo;

  test.beforeAll(async () => {
    for (const key of [
      'identidad-habilitada',
      'catalogo-habilitado',
      'promociones-habilitado',
    ] as const) {
      await setFlag({ redisUrl, prefix: flagsPrefix, key, enabled: true });
    }
    await clearLimits();
    menu = await sembrarMenu('Carta [Ensayo promociones]', 'Bebidas [Ensayo promociones]', [
      { nombre: CAFE, precioCentavos: 300, textoAlternativo: 'Taza de café de ensayo' },
    ]);
    const pool = new Pool({ connectionString: dbUrl });
    try {
      const db = new PgDatabase(pool);
      const cipher = new PiiCipher({
        keys: { 1: env['PII_KEY_1']! },
        indexKey: env['PII_INDEX_KEY']!,
      });
      await seedAdmin(
        { db, personas: new PersonasRepository(db, cipher), cipher, policy: new PasswordPolicy() },
        { nombre: 'Admin Promociones', correo, contrasena: ADMIN_PASS },
      );
    } finally {
      await pool.end();
    }
  });

  test.afterAll(async () => {
    await retirarMenu(menu);
  });

  test('crea, pausa, reanuda, revisa el historial y simula, solo con teclado', async ({ page }) => {
    // Recorrido largo (MFA, varios axe y la vista a 320 px): más margen que los 30 s por defecto.
    test.setTimeout(120_000);
    // Acceso del administrador con segundo factor.
    await page.goto('/acceso');
    await page.getByLabel('Correo electrónico').fill(correo);
    await page.locator('#contrasena').fill(ADMIN_PASS);
    await page.getByRole('button', { name: 'Iniciar sesión' }).click();
    await expect(page).toHaveURL(/\/mfa\/configurar$/);
    const secreto = (await page.getByTestId('mfa-secreto').innerText()).replaceAll(/\s+/g, '');
    await page.locator('#codigo').fill(generateSync({ secret: secreto }));
    await page.getByRole('button', { name: 'Activar segundo factor' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Segundo factor activado');

    // Lista y enlace de la navegación marcado como página actual.
    await page.goto('/promociones');
    await expect(page.getByRole('heading', { level: 1, name: 'Promociones' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Promociones' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await accessible(page, 'lista de promociones');

    // Nueva promoción: el foco pasa al título del formulario.
    const nueva = page.getByRole('button', { name: 'Nueva promoción' });
    await tabularHasta(page, nueva);
    await focoVisible(nueva);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 2, name: 'Nueva promoción' })).toBeFocused();

    // Enviar vacío marca los campos con error, sin llamar a la API.
    const crear = page.getByRole('button', { name: 'Crear promoción' });
    await tabularHasta(page, crear);
    await page.keyboard.press('Enter');
    await expect(page.locator('#promo-porcentaje')).toHaveAttribute('aria-invalid', 'true');
    await accessible(page, 'formulario con errores');

    // Rellenar con el teclado y crear.
    for (const [id, valor] of [
      ['#promo-nombre', nombre],
      ['#promo-porcentaje', '15'],
    ] as const) {
      await tabularHasta(page, page.locator(id));
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.type(valor);
    }
    await page.locator('#promo-inicio').fill(fechaLocal(1));
    await page.locator('#promo-fin').fill(fechaLocal(10));
    const producto = page.getByRole('checkbox', { name: CAFE });
    await tabularHasta(page, producto);
    await page.keyboard.press('Space');
    await expect(producto).toBeChecked();
    await tabularHasta(page, crear);
    await page.keyboard.press('Enter');
    await expect(page.getByText(`Promoción «${nombre}» creada.`)).toBeVisible();

    const item = page.getByRole('listitem').filter({
      has: page.getByRole('heading', { level: 3, name: nombre }),
    });
    await expect(item).toBeVisible();

    // Pausar y reanudar.
    const pausar = item.getByRole('button', { name: 'Pausar' });
    await tabularHasta(page, pausar);
    await page.keyboard.press('Enter');
    await expect(page.getByText(`Promoción «${nombre}» pausada.`)).toBeVisible();
    const reanudar = item.getByRole('button', { name: 'Reanudar' });
    await tabularHasta(page, reanudar);
    await page.keyboard.press('Enter');
    await expect(page.getByText(`Promoción «${nombre}» reanudada.`)).toBeVisible();

    // Historial de cambios.
    const historial = item.getByRole('button', { name: 'Ver historial' });
    await tabularHasta(page, historial);
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('heading', { level: 2, name: `Historial de «${nombre}»` }),
    ).toBeFocused();
    await accessible(page, 'historial');

    // Archivar pide confirmación; Escape la cancela y la promoción sigue activa.
    const archivar = item.getByRole('button', { name: 'Archivar' });
    await tabularHasta(page, archivar);
    await page.keyboard.press('Enter');
    const dialogo = page.getByRole('dialog');
    await expect(dialogo).toBeVisible();
    await accessible(page, 'confirmar archivado');
    await page.keyboard.press('Escape');
    await expect(dialogo).toBeHidden();
    await expect(item.getByText('Activa')).toBeVisible();

    // Simular un carrito dentro de la vigencia.
    await page.locator('#sim-instante').fill(fechaLocal(2, 10));
    const productoSim = page.locator('#sim-linea-0-producto');
    await tabularHasta(page, productoSim);
    // La opción muestra también el precio («Café … — $3,00»): se elige por su id.
    await productoSim.selectOption(menu.productos[0]!.id);
    const cantidad = page.locator('#sim-linea-0-cantidad');
    await tabularHasta(page, cantidad);
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('2');
    const calcular = page.getByRole('button', { name: 'Calcular precio' });
    await tabularHasta(page, calcular);
    await page.keyboard.press('Enter');
    const resultado = page.getByRole('table');
    await expect(resultado).toBeVisible();
    await expect(page.getByText(nombre).last()).toBeVisible();

    await accessible(page, 'simulación');
    await objetivosEn320(page, 'promociones');
  });
});
