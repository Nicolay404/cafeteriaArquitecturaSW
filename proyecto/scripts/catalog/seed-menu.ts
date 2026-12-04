import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Pool } from 'pg';
import { loadEnvironment, required } from '../../packages/config/src/env.js';
import type { Environment } from '../../packages/config/src/env.js';
import {
  categoriaCreateRequest,
  menuCreateRequest,
  productoCreateRequest,
} from '../../packages/contracts/src/catalogo.js';
import { PgDatabase } from '../../apps/api/src/composition/pg-database.js';
// Rutas directas y no el índice del módulo: este exporta también los controladores, y tsx no
// compila sus decoradores al ejecutar un script.
import { CatalogoAdminService } from '../../apps/api/src/modules/catalogo/catalogo-admin.service.js';
import { CatalogoCache } from '../../apps/api/src/modules/catalogo/catalogo.cache.js';
import {
  ImagenesService,
  PgAlmacenImagenes,
} from '../../apps/api/src/modules/catalogo/imagenes.service.js';
import { setFlag } from '../flags-set.js';
import { isMain, requireLocal, safeError } from '../local-environment.js';
import { CATEGORIAS_EJEMPLO, MENU_EJEMPLO } from './menu-ejemplo.js';

// Carga el menú de EJEMPLO en un entorno LOCAL usando los mismos casos de uso que el panel de
// administración (validación, versión publicada, auditoría y caché). Se puede repetir: si el menú
// ya está publicado no cambia nada.

/** Autor técnico que figura en la auditoría de lo cargado por este script. */
const ACTOR = '00000000-0000-4000-8000-00000000da7a';

export async function runSeedMenu(
  args: string[],
  log: (line: string) => void,
  load: (envFile: string) => Environment = (envFile) => loadEnvironment({ envFile }),
  // Por defecto solo en local. El arranque de la demo en la nube pasa su propia comprobación.
  authorize: (environment: Environment) => void = requireLocal,
): Promise<number> {
  let pool: Pool | undefined;
  let cache: CatalogoCache | undefined;
  try {
    const { values } = parseArgs({
      args: args.filter((argument) => argument !== '--'),
      options: { 'env-file': { type: 'string', default: '.env' } },
    });
    const environment = load(values['env-file']!);
    authorize(environment);
    const redisUrl = required(environment, 'REDIS_URL');
    const prefix = environment['FEATURE_FLAGS_PREFIX'] ?? 'cafeteria:local:flags';

    pool = new Pool({ connectionString: required(environment, 'DATABASE_URL'), max: 2 });
    const db = new PgDatabase(pool);
    cache = new CatalogoCache({
      redisUrl,
      prefix: `${prefix.replace(/:flags$/, '')}:catalogo`,
    });
    const admin = new CatalogoAdminService({
      db,
      cache,
      zonaHoraria: environment['CAFE_TIMEZONE'] ?? 'America/Guayaquil',
    });
    const imagenes = new ImagenesService(new PgAlmacenImagenes(db));

    for (const key of ['catalogo-habilitado', 'identidad-habilitada'])
      await setFlag({ redisUrl, prefix, key, enabled: true });

    const previo = (await admin.listarMenus()).find((m) => m.nombre === MENU_EJEMPLO.nombre);
    if (previo?.estado === 'publicado') {
      log('El menú de ejemplo ya está publicado: no se cambió nada.');
      return 0;
    }
    if (previo) {
      log(
        `Existe «${MENU_EJEMPLO.nombre}» sin publicar (carga incompleta o retirado). ` +
          'Publícalo o cámbiale el nombre desde /catalogo antes de repetir la carga.',
      );
      return 1;
    }

    const creado = await admin.crearMenu(menuCreateRequest.parse(MENU_EJEMPLO), ACTOR);
    const menuId = creado.menu.id;
    let revision = creado.menu.revision;
    let total = 0;

    for (const [orden, categoria] of CATEGORIAS_EJEMPLO.entries()) {
      const alta = await admin.crearCategoria(
        menuId,
        categoriaCreateRequest.parse({
          nombre: categoria.nombre,
          orden,
          revisionEsperada: revision,
        }),
        ACTOR,
      );
      revision = alta.menuRevision;
      for (const [posicion, { foto, ...datos }] of categoria.productos.entries()) {
        const archivo = fileURLToPath(new URL(`./fotos/${foto}.jpg`, import.meta.url));
        const imagen = await imagenes.subir(readFileSync(archivo), 'image/jpeg', ACTOR);
        const nuevo = await admin.crearProducto(
          menuId,
          productoCreateRequest.parse({
            ...datos,
            categoriaId: alta.categoria.id,
            imagenId: imagen.id,
            orden: posicion,
          }),
          ACTOR,
        );
        revision = nuevo.menuRevision;
        total += 1;
      }
    }

    await admin.publicarMenu(menuId, revision, ACTOR);
    log(`Menú de ejemplo publicado: ${CATEGORIAS_EJEMPLO.length} categorías y ${total} productos.`);
    return 0;
  } catch (error) {
    log(safeError(error));
    return 1;
  } finally {
    await cache?.close();
    await pool?.end();
  }
}

if (isMain(import.meta.url)) {
  void runSeedMenu(process.argv.slice(2), (line) => console.log(line)).then((code) => {
    process.exitCode = code;
  });
}
