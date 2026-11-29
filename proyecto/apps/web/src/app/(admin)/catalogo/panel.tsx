'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Cargando,
  ConfirmDialog,
  ErrorSummary,
  Field,
  SiteFooter,
  SiteHeader,
  StatusMessage,
} from '@cafeteria/ui';
import type { FormError } from '@cafeteria/ui';
import {
  ALERGENOS,
  ETIQUETAS_ALERGENOS,
  formatearPrecioUsd,
} from '../../../../../../packages/contracts/src/catalogo.ts';
import type {
  Alergeno,
  AuditoriaRegistroAdmin,
  MenuDetalleAdmin,
  MenuPublicoResponse,
  MenuResumenAdmin,
  VersionResumenAdmin,
} from '../../../../../../packages/contracts/src/catalogo.ts';

const ADMIN_NAV = [
  { href: '/cuenta', label: 'Mi cuenta' },
  { href: '/personal', label: 'Personal' },
  { href: '/catalogo', label: 'Catálogo', current: true },
  { href: '/menu', label: 'Ver tienda' },
] as const;

interface SesionInfo {
  rol: string;
  csrf: string;
  mfaVerificado: boolean;
}

interface ApiErr {
  codigo?: string;
  mensaje?: string;
  campos?: Array<{ campo: string; mensaje: string }>;
}

const ETIQUETA_ESTADO: Record<string, { texto: string; tono: 'ok' | 'warning' | 'neutral' }> = {
  publicado: { texto: 'Publicado', tono: 'ok' },
  borrador: { texto: 'Borrador', tono: 'warning' },
  retirado: { texto: 'Retirado', tono: 'neutral' },
};

export function CatalogoAdminPanel() {
  const [sesion, setSesion] = useState<SesionInfo | null>(null);
  const [cargando, setCargando] = useState(true);
  const [menus, setMenus] = useState<MenuResumenAdmin[]>([]);
  const [detalle, setDetalle] = useState<MenuDetalleAdmin | null>(null);
  const [versiones, setVersiones] = useState<VersionResumenAdmin[]>([]);
  const [auditoria, setAuditoria] = useState<AuditoriaRegistroAdmin[]>([]);
  const [preview, setPreview] = useState<{
    vistaCliente: MenuPublicoResponse;
    erroresPublicacion: Array<{ campo: string; mensaje: string }>;
  } | null>(null);

  const [estadoMsg, setEstadoMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [errores, setErrores] = useState<FormError[]>([]);
  const [intento, setIntento] = useState(0);
  const [conflicto, setConflicto] = useState(false);

  // Formularios
  const [nuevoMenuNombre, setNuevoMenuNombre] = useState('');
  const [nuevoMenuDesc, setNuevoMenuDesc] = useState('');
  const [nuevaCatNombre, setNuevaCatNombre] = useState('');

  const [prodCatId, setProdCatId] = useState('');
  const [prodNombre, setProdNombre] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodPrecio, setProdPrecio] = useState('2.50');
  const [prodAlt, setProdAlt] = useState('');
  const [prodImagenId, setProdImagenId] = useState<string | null>(null);
  const [prodAlergenosInformados, setProdAlergenosInformados] = useState(true);
  const [prodAlergenos, setProdAlergenos] = useState<Alergeno[]>([]);

  const [editPrecioId, setEditPrecioId] = useState<string | null>(null);
  const [editPrecioValor, setEditPrecioValor] = useState('');
  const [versionARestaurar, setVersionARestaurar] = useState<number | null>(null);

  const cargarMenus = useCallback(async () => {
    const res = await fetch('/api/admin/catalogo/menus', { cache: 'no-store' });
    if (res.ok) {
      const json = (await res.json()) as { menus: MenuResumenAdmin[] };
      setMenus(json.menus);
    }
  }, []);

  const cargarDetalle = useCallback(async (menuId: string) => {
    setConflicto(false);
    setPreview(null);
    const [detRes, verRes, audRes] = await Promise.all([
      fetch(`/api/admin/catalogo/menus/${menuId}`, { cache: 'no-store' }),
      fetch(`/api/admin/catalogo/menus/${menuId}/versiones`, { cache: 'no-store' }),
      fetch('/api/admin/catalogo/auditoria?limite=20', { cache: 'no-store' }),
    ]);
    if (detRes.ok) {
      const det = (await detRes.json()) as MenuDetalleAdmin;
      setDetalle(det);
      if (det.categorias[0]) setProdCatId(det.categorias[0].id);
    }
    if (verRes.ok) {
      const v = (await verRes.json()) as { versiones: VersionResumenAdmin[] };
      setVersiones(v.versiones);
    }
    if (audRes.ok) {
      const a = (await audRes.json()) as { registros: AuditoriaRegistroAdmin[] };
      setAuditoria(a.registros);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/auth/sesion', { cache: 'no-store' });
        if (res.ok) {
          const s = (await res.json()) as SesionInfo;
          setSesion(s);
          if (s.rol === 'admin' && s.mfaVerificado) await cargarMenus();
        }
      } finally {
        setCargando(false);
      }
    })();
  }, [cargarMenus]);

  async function llamar(
    path: string,
    method: 'POST' | 'PATCH' | 'DELETE',
    body?: unknown,
  ): Promise<Response | null> {
    if (!sesion) return null;
    setErrores([]);
    setEstadoMsg(null);
    setConflicto(false);
    const res = await fetch(`/api/admin/catalogo/${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': sesion.csrf,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as ApiErr;
      if (res.status === 409 && err.codigo === 'conflicto_edicion') setConflicto(true);
      setEstadoMsg({
        kind: 'error',
        text: err.mensaje ?? 'No se pudo completar la operación.',
      });
      if (err.campos && err.campos.length > 0) {
        setErrores(err.campos.map((c) => ({ fieldId: c.campo, message: c.mensaje })));
        setIntento((n) => n + 1);
      }
      return null;
    }
    return res;
  }

  async function crearMenu(e: React.FormEvent) {
    e.preventDefault();
    const res = await llamar('menus', 'POST', {
      nombre: nuevoMenuNombre,
      descripcion: nuevoMenuDesc,
      horarios: [],
    });
    if (!res) return;
    const creado = (await res.json()) as MenuDetalleAdmin;
    setNuevoMenuNombre('');
    setNuevoMenuDesc('');
    setDetalle(creado);
    await cargarMenus();
    setEstadoMsg({ kind: 'ok', text: `Menú «${creado.menu.nombre}» creado en borrador.` });
  }

  async function crearCategoria(e: React.FormEvent) {
    e.preventDefault();
    if (!detalle) return;
    const res = await llamar(`menus/${detalle.menu.id}/categorias`, 'POST', {
      nombre: nuevaCatNombre,
      orden: detalle.categorias.length,
      revisionEsperada: detalle.menu.revision,
    });
    if (!res) return;
    setNuevaCatNombre('');
    await cargarDetalle(detalle.menu.id);
    setEstadoMsg({ kind: 'ok', text: 'Categoría agregada al menú.' });
  }

  async function subirImagen(file: File | null) {
    if (!file || !sesion) return;
    setEstadoMsg(null);
    const res = await fetch('/api/admin/catalogo/imagenes', {
      method: 'POST',
      headers: {
        'content-type': file.type || 'application/octet-stream',
        'x-csrf-token': sesion.csrf,
      },
      body: file,
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as ApiErr;
      setEstadoMsg({ kind: 'error', text: err.mensaje ?? 'No se pudo subir la imagen.' });
      return;
    }
    const img = (await res.json()) as { id: string; nombreArchivo: string };
    setProdImagenId(img.id);
    setEstadoMsg({ kind: 'ok', text: `Imagen subida correctamente (${img.nombreArchivo}).` });
  }

  async function crearProducto(e: React.FormEvent) {
    e.preventDefault();
    if (!detalle) return;
    const centavos = Math.round(Number(prodPrecio.replace(',', '.')) * 100);
    if (!Number.isFinite(centavos) || centavos < 0) {
      setEstadoMsg({ kind: 'error', text: 'Escribe un precio válido en dólares (ej. 2.50).' });
      return;
    }
    const res = await llamar(`menus/${detalle.menu.id}/productos`, 'POST', {
      categoriaId: prodCatId,
      nombre: prodNombre,
      descripcion: prodDesc,
      precioCentavos: centavos,
      imagenId: prodImagenId,
      textoAlternativo: prodAlt.trim() ? prodAlt.trim() : null,
      alergenos: prodAlergenosInformados ? prodAlergenos : null,
      orden: detalle.productos.length,
    });
    if (!res) return;
    setProdNombre('');
    setProdDesc('');
    setProdAlt('');
    setProdImagenId(null);
    setProdAlergenos([]);
    await cargarDetalle(detalle.menu.id);
    setEstadoMsg({ kind: 'ok', text: 'Producto guardado en el borrador.' });
  }

  async function guardarNuevoPrecio(productoId: string, revision: number) {
    if (!detalle) return;
    const centavos = Math.round(Number(editPrecioValor.replace(',', '.')) * 100);
    if (!Number.isFinite(centavos) || centavos < 0) {
      setEstadoMsg({ kind: 'error', text: 'Escribe un precio válido en dólares.' });
      return;
    }
    const res = await llamar(`productos/${productoId}`, 'PATCH', {
      revisionEsperada: revision,
      precioCentavos: centavos,
    });
    if (!res) return;
    setEditPrecioId(null);
    setEditPrecioValor('');
    await cargarDetalle(detalle.menu.id);
    setEstadoMsg({
      kind: 'ok',
      text: 'Precio actualizado en el borrador. Publica el menú para reflejar la nueva versión.',
    });
  }

  async function previsualizar() {
    if (!detalle) return;
    setEstadoMsg(null);
    const res = await fetch(`/api/admin/catalogo/menus/${detalle.menu.id}/previsualizacion`, {
      cache: 'no-store',
    });
    if (res.ok) {
      setPreview(
        (await res.json()) as {
          vistaCliente: MenuPublicoResponse;
          erroresPublicacion: Array<{ campo: string; mensaje: string }>;
        },
      );
    }
  }

  async function publicar() {
    if (!detalle) return;
    const res = await llamar(`menus/${detalle.menu.id}/publicar`, 'POST', {
      revisionEsperada: detalle.menu.revision,
    });
    if (!res) return;
    const json = (await res.json()) as { version: VersionResumenAdmin };
    await Promise.all([cargarMenus(), cargarDetalle(detalle.menu.id)]);
    setEstadoMsg({
      kind: 'ok',
      text: `Menú publicado como versión ${json.version.numero}. Ya es visible en la tienda.`,
    });
  }

  async function retirar() {
    if (!detalle) return;
    const res = await llamar(`menus/${detalle.menu.id}/retirar`, 'POST', {
      revisionEsperada: detalle.menu.revision,
    });
    if (!res) return;
    await Promise.all([cargarMenus(), cargarDetalle(detalle.menu.id)]);
    setEstadoMsg({ kind: 'ok', text: 'Menú retirado de la tienda.' });
  }

  async function confirmarRestauracion() {
    if (!detalle || versionARestaurar === null) return;
    const objetivo = versionARestaurar;
    setVersionARestaurar(null);
    const res = await llamar(`menus/${detalle.menu.id}/versiones/${objetivo}/restaurar`, 'POST', {
      revisionEsperada: detalle.menu.revision,
    });
    if (!res) return;
    const json = (await res.json()) as { version: VersionResumenAdmin };
    await Promise.all([cargarMenus(), cargarDetalle(detalle.menu.id)]);
    setEstadoMsg({
      kind: 'ok',
      text: `Versión ${objetivo} restaurada y publicada como versión ${json.version.numero}.`,
    });
  }

  if (cargando) {
    return (
      <div className="tienda-shell">
        <SiteHeader nav={ADMIN_NAV} />
        <div className="tienda-main">
          <Cargando>Cargando administración del catálogo…</Cargando>
        </div>
        <SiteFooter />
      </div>
    );
  }

  if (!sesion || sesion.rol !== 'admin' || !sesion.mfaVerificado) {
    return (
      <div className="tienda-shell">
        <SiteHeader nav={ADMIN_NAV} />
        <div className="tienda-main">
          <h1>Administración del catálogo</h1>
          <StatusMessage kind="error">
            Necesitas iniciar sesión como administrador con segundo factor verificado para gestionar
            el catálogo.
          </StatusMessage>
          <p>
            <a href="/acceso">Ir a iniciar sesión</a>
          </p>
        </div>
        <SiteFooter />
      </div>
    );
  }

  return (
    <div className="tienda-shell">
      <SiteHeader nav={ADMIN_NAV} />
      <div className="tienda-main">
        <header className="tienda-encabezado">
          <h1>Administración del catálogo</h1>
          <p className="cuenta-intro">
            Crea borradores, sube imágenes con texto alternativo, previsualiza antes de publicar y
            controla las versiones del menú.
          </p>
        </header>

        <ErrorSummary errors={errores} attempt={intento} />
        {estadoMsg && <StatusMessage kind={estadoMsg.kind}>{estadoMsg.text}</StatusMessage>}
        {conflicto && detalle && (
          <div className="catalogo-acciones-fila">
            <Button variant="secondary" onClick={() => void cargarDetalle(detalle.menu.id)}>
              Recargar menú actualizado
            </Button>
          </div>
        )}

        <div className="catalogo-panel-grid">
          <section className="catalogo-tarjeta-panel" aria-labelledby="crear-menu-h2">
            <h2 id="crear-menu-h2">Nuevo menú en borrador</h2>
            <form onSubmit={crearMenu}>
              <Field
                id="nuevo-menu-nombre"
                name="nuevoMenuNombre"
                label="Nombre del menú"
                required
                value={nuevoMenuNombre}
                onChange={(e) => setNuevoMenuNombre(e.target.value)}
              />
              <Field
                id="nuevo-menu-desc"
                name="nuevoMenuDesc"
                label="Descripción"
                value={nuevoMenuDesc}
                onChange={(e) => setNuevoMenuDesc(e.target.value)}
              />
              <Button type="submit">Crear borrador</Button>
            </form>
          </section>

          <section className="catalogo-tarjeta-panel" aria-labelledby="lista-menus-h2">
            <h2 id="lista-menus-h2">Menús registrados</h2>
            {menus.length === 0 ? (
              <p className="cuenta-intro">Todavía no hay menús creados.</p>
            ) : (
              <ul>
                {menus.map((m) => {
                  const est = ETIQUETA_ESTADO[m.estado] ?? { texto: m.estado, tono: 'neutral' };
                  return (
                    <li key={m.id} className="catalogo-acciones-fila">
                      <strong>{m.nombre}</strong>
                      <Badge tone={est.tono}>{est.texto}</Badge>
                      {m.versionActualNumero !== null && <span>v{m.versionActualNumero}</span>}
                      <Button variant="secondary" onClick={() => void cargarDetalle(m.id)}>
                        Abrir menú
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {detalle && (
            <>
              <section className="catalogo-tarjeta-panel" aria-labelledby="editor-menu-h2">
                <h2 id="editor-menu-h2">
                  Editando: {detalle.menu.nombre} (revisión {detalle.menu.revision})
                </h2>
                <div className="catalogo-acciones-fila">
                  <Button variant="secondary" onClick={() => void previsualizar()}>
                    Previsualizar borrador
                  </Button>
                  <Button onClick={() => void publicar()}>Publicar menú</Button>
                  {detalle.menu.estado === 'publicado' && (
                    <Button variant="danger" onClick={() => void retirar()}>
                      Retirar menú
                    </Button>
                  )}
                </div>

                <h3>Categorías</h3>
                <form onSubmit={crearCategoria} className="catalogo-acciones-fila">
                  <Field
                    id="nueva-categoria"
                    name="nuevaCategoria"
                    label="Nombre de la categoría"
                    required
                    value={nuevaCatNombre}
                    onChange={(e) => setNuevaCatNombre(e.target.value)}
                  />
                  <Button type="submit" variant="secondary">
                    Añadir categoría
                  </Button>
                </form>

                {detalle.categorias.length > 0 && (
                  <>
                    <h3>Añadir producto</h3>
                    <form onSubmit={crearProducto}>
                      <div className="campo">
                        <label htmlFor="prod-categoria">Categoría (obligatorio)</label>
                        <select
                          id="prod-categoria"
                          value={prodCatId}
                          onChange={(e) => setProdCatId(e.target.value)}
                        >
                          {detalle.categorias.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nombre}
                            </option>
                          ))}
                        </select>
                      </div>
                      <Field
                        id="prod-nombre"
                        name="prodNombre"
                        label="Nombre del producto"
                        required
                        value={prodNombre}
                        onChange={(e) => setProdNombre(e.target.value)}
                      />
                      <Field
                        id="prod-desc"
                        name="prodDesc"
                        label="Descripción del producto"
                        value={prodDesc}
                        onChange={(e) => setProdDesc(e.target.value)}
                      />
                      <Field
                        id="prod-precio"
                        name="prodPrecio"
                        label="Precio en USD (IVA incluido)"
                        required
                        value={prodPrecio}
                        onChange={(e) => setProdPrecio(e.target.value)}
                      />
                      <div className="campo">
                        <label htmlFor="prod-imagen">Imagen (JPEG, PNG o WebP, máx. 2 MiB)</label>
                        <input
                          id="prod-imagen"
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => void subirImagen(e.target.files?.[0] ?? null)}
                        />
                      </div>
                      <Field
                        id="prod-alt"
                        name="prodAlt"
                        label="Texto alternativo de la imagen"
                        hint="Obligatorio antes de publicar (accesibilidad AAA)."
                        value={prodAlt}
                        onChange={(e) => setProdAlt(e.target.value)}
                      />
                      <fieldset>
                        <legend>Alérgenos del producto</legend>
                        <label className="alergeno-opcion">
                          <input
                            type="checkbox"
                            checked={prodAlergenosInformados}
                            onChange={(e) => setProdAlergenosInformados(e.target.checked)}
                          />
                          <span>Información de alérgenos declarada</span>
                        </label>
                        {prodAlergenosInformados && (
                          <div className="alergenos-lista">
                            {ALERGENOS.map((codigo) => (
                              <label key={codigo} className="alergeno-opcion">
                                <input
                                  type="checkbox"
                                  checked={prodAlergenos.includes(codigo)}
                                  onChange={() =>
                                    setProdAlergenos((prev) =>
                                      prev.includes(codigo)
                                        ? prev.filter((a) => a !== codigo)
                                        : [...prev, codigo],
                                    )
                                  }
                                />
                                <span>{ETIQUETAS_ALERGENOS[codigo]}</span>
                              </label>
                            ))}
                          </div>
                        )}
                      </fieldset>
                      <Button type="submit">Guardar producto</Button>
                    </form>
                  </>
                )}

                <h3>Productos del menú</h3>
                {detalle.productos.length === 0 ? (
                  <p className="cuenta-intro">Aún no hay productos en este menú.</p>
                ) : (
                  <ul>
                    {detalle.productos.map((p) => (
                      <li key={p.id} className="catalogo-acciones-fila">
                        <strong>{p.nombre}</strong>
                        <span>{formatearPrecioUsd(p.precioCentavos)}</span>
                        {editPrecioId === p.id ? (
                          <>
                            <Field
                              id={`precio-${p.id}`}
                              name={`precio-${p.id}`}
                              label="Nuevo precio en USD"
                              value={editPrecioValor}
                              onChange={(e) => setEditPrecioValor(e.target.value)}
                            />
                            <Button
                              onClick={() => void guardarNuevoPrecio(p.id, p.revision)}
                              variant="secondary"
                            >
                              Guardar precio
                            </Button>
                          </>
                        ) : (
                          <Button
                            variant="secondary"
                            onClick={() => {
                              setEditPrecioId(p.id);
                              setEditPrecioValor((p.precioCentavos / 100).toFixed(2));
                            }}
                          >
                            Cambiar precio
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {preview && (
                <section className="catalogo-tarjeta-panel" aria-labelledby="preview-h2">
                  <h2 id="preview-h2">Previsualización del borrador (vista cliente)</h2>
                  {preview.erroresPublicacion.length > 0 && (
                    <StatusMessage kind="error">
                      Faltan datos obligatorios antes de publicar:{' '}
                      {preview.erroresPublicacion.map((e) => e.mensaje).join(' ')}
                    </StatusMessage>
                  )}
                  {preview.vistaCliente.categorias.map((c) => (
                    <div key={c.nombre}>
                      <h3>{c.nombre}</h3>
                      <ul>
                        {c.productos.map((p) => (
                          <li key={p.id}>
                            {p.nombre} — {formatearPrecioUsd(p.precioCentavos)} ({p.estadoTexto})
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </section>
              )}

              <section className="catalogo-tarjeta-panel" aria-labelledby="versiones-h2">
                <h2 id="versiones-h2">Historial de versiones</h2>
                {versiones.length === 0 ? (
                  <p className="cuenta-intro">Este menú todavía no tiene versiones publicadas.</p>
                ) : (
                  <ul>
                    {versiones.map((v) => (
                      <li key={v.id} className="catalogo-acciones-fila">
                        <strong>Versión {v.numero}</strong>
                        <span>
                          Publicada el {new Date(v.publicadaEn).toLocaleString('es-EC')} por{' '}
                          {v.publicadaPor}
                        </span>
                        {v.restauradaDesdeVersion !== null && (
                          <Badge tone="neutral">Restaurada de v{v.restauradaDesdeVersion}</Badge>
                        )}
                        <span>Cambios: {v.resumenCambios.cambios.length}</span>
                        {v.numero !== detalle.menu.versionActualNumero && (
                          <Button
                            variant="secondary"
                            onClick={() => setVersionARestaurar(v.numero)}
                          >
                            Restaurar versión {v.numero}
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="catalogo-tarjeta-panel" aria-labelledby="auditoria-h2">
                <h2 id="auditoria-h2">Registro de auditoría reciente</h2>
                {auditoria.length === 0 ? (
                  <p className="cuenta-intro">Sin registros todavía.</p>
                ) : (
                  <ul>
                    {auditoria.slice(0, 10).map((reg) => (
                      <li key={reg.id}>
                        {new Date(reg.creadoEn).toLocaleString('es-EC')} — {reg.entidad} (
                        {reg.accion}) por {reg.actorRol}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>

        <ConfirmDialog
          open={versionARestaurar !== null}
          titleId="restaurar-version-titulo"
          title={`Restaurar versión ${versionARestaurar ?? ''}`}
          intro="Se creará una nueva versión publicada con el contenido y los precios de la versión seleccionada."
          onClose={() => setVersionARestaurar(null)}
        >
          <div className="dialogo-acciones">
            <Button variant="secondary" onClick={() => setVersionARestaurar(null)}>
              Cancelar
            </Button>
            <Button onClick={() => void confirmarRestauracion()}>Restaurar y publicar</Button>
          </div>
        </ConfirmDialog>
      </div>
      <SiteFooter />
    </div>
  );
}
