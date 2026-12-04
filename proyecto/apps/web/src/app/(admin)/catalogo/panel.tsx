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
  CategoriaAdmin,
  HorarioFranja,
  MenuDetalleAdmin,
  MenuPublicoResponse,
  MenuResumenAdmin,
  ProductoAdmin,
  VersionResumenAdmin,
} from '../../../../../../packages/contracts/src/catalogo.ts';
import { TarjetaProducto, idCategoriaSeguro } from '../../(tienda)/menu/tarjeta-producto.tsx';
import { HorariosEditor } from './horarios-editor.tsx';
import { CabeceraPrincipal, normalizarRol } from '../../../components/navegacion.tsx';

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

interface ProductoEditDraft {
  id: string;
  revision: number;
  categoriaId: string;
  nombre: string;
  descripcion: string;
  precio: string;
  imagenId: string | null;
  textoAlternativo: string;
  alergenosInformados: boolean;
  alergenos: Alergeno[];
  orden: string;
}

type ConfirmacionPendiente =
  | { tipo: 'restaurar'; version: number }
  | { tipo: 'eliminar_categoria'; categoria: CategoriaAdmin }
  | { tipo: 'eliminar_producto'; producto: ProductoAdmin }
  | null;

const ETIQUETA_ESTADO: Record<string, { texto: string; tono: 'ok' | 'warning' | 'neutral' }> = {
  publicado: { texto: 'Publicado', tono: 'ok' },
  borrador: { texto: 'Borrador', tono: 'warning' },
  retirado: { texto: 'Retirado', tono: 'neutral' },
};

export function CatalogoAdminPanel() {
  const [sesion, setSesion] = useState<SesionInfo | null>(null);
  const [cargando, setCargando] = useState(true);
  const [enviando, setEnviando] = useState(false);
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
  const [confirmacion, setConfirmacion] = useState<ConfirmacionPendiente>(null);

  // Crear menú nuevo
  const [nuevoMenuNombre, setNuevoMenuNombre] = useState('');
  const [nuevoMenuDesc, setNuevoMenuDesc] = useState('');
  const [nuevoMenuHorarios, setNuevoMenuHorarios] = useState<HorarioFranja[]>([]);

  // Editar menú abierto
  const [editMenuNombre, setEditMenuNombre] = useState('');
  const [editMenuDesc, setEditMenuDesc] = useState('');
  const [editMenuHorarios, setEditMenuHorarios] = useState<HorarioFranja[]>([]);

  // Categorías
  const [nuevaCatNombre, setNuevaCatNombre] = useState('');
  const [nuevaCatOrden, setNuevaCatOrden] = useState('0');
  const [editCatId, setEditCatId] = useState<string | null>(null);
  const [editCatNombre, setEditCatNombre] = useState('');
  const [editCatOrden, setEditCatOrden] = useState('0');

  // Crear producto (#3: alérgenos declarados empieza SIN marcar)
  const [prodCatId, setProdCatId] = useState('');
  const [prodNombre, setProdNombre] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodPrecio, setProdPrecio] = useState('2.50');
  const [prodAlt, setProdAlt] = useState('');
  const [prodImagenId, setProdImagenId] = useState<string | null>(null);
  const [prodAlergenosInformados, setProdAlergenosInformados] = useState(false);
  const [prodAlergenos, setProdAlergenos] = useState<Alergeno[]>([]);

  // Editar producto completo (#2)
  const [editProd, setEditProd] = useState<ProductoEditDraft | null>(null);

  const cargarMenus = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/catalogo/menus', { cache: 'no-store' });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as ApiErr;
        setEstadoMsg({
          kind: 'error',
          text: err.mensaje ?? 'No pudimos cargar la lista de menús.',
        });
        return;
      }
      const json = (await res.json()) as { menus: MenuResumenAdmin[] };
      setMenus(json.menus);
    } catch {
      setEstadoMsg({ kind: 'error', text: 'No pudimos conectar para cargar los menús.' });
    }
  }, []);

  const cargarDetalle = useCallback(async (menuId: string) => {
    setConflicto(false);
    setPreview(null);
    setEditCatId(null);
    setEditProd(null);
    try {
      const [detRes, verRes, audRes] = await Promise.all([
        fetch(`/api/admin/catalogo/menus/${menuId}`, { cache: 'no-store' }),
        fetch(`/api/admin/catalogo/menus/${menuId}/versiones`, { cache: 'no-store' }),
        fetch('/api/admin/catalogo/auditoria?limite=20', { cache: 'no-store' }),
      ]);
      if (!detRes.ok) {
        const err = (await detRes.json().catch(() => ({}))) as ApiErr;
        setEstadoMsg({
          kind: 'error',
          text: err.mensaje ?? 'No pudimos cargar el detalle del menú.',
        });
        return;
      }
      const det = (await detRes.json()) as MenuDetalleAdmin;
      setDetalle(det);
      setEditMenuNombre(det.menu.nombre);
      setEditMenuDesc(det.menu.descripcion);
      setEditMenuHorarios(det.horarios);
      setNuevaCatOrden(String(det.categorias.length));
      if (det.categorias[0]) setProdCatId(det.categorias[0].id);

      if (verRes.ok) {
        const v = (await verRes.json()) as { versiones: VersionResumenAdmin[] };
        setVersiones(v.versiones);
      }
      if (audRes.ok) {
        const a = (await audRes.json()) as { registros: AuditoriaRegistroAdmin[] };
        setAuditoria(a.registros);
      }
    } catch {
      setEstadoMsg({ kind: 'error', text: 'No pudimos conectar para cargar el menú.' });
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
      } catch {
        setEstadoMsg({ kind: 'error', text: 'No pudimos comprobar tu sesión.' });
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
    if (!sesion || enviando) return null;
    setEnviando(true);
    setErrores([]);
    setEstadoMsg(null);
    setConflicto(false);
    try {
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
        setEstadoMsg({ kind: 'error', text: err.mensaje ?? 'No se pudo completar la operación.' });
        if (err.campos && err.campos.length > 0) {
          setErrores(err.campos.map((c) => ({ fieldId: c.campo, message: c.mensaje })));
          setIntento((n) => n + 1);
        }
        return null;
      }
      return res;
    } catch {
      setEstadoMsg({ kind: 'error', text: 'Error de red al guardar los cambios.' });
      return null;
    } finally {
      setEnviando(false);
    }
  }

  async function subirImagenArchivo(file: File | null, destino: 'crear' | 'editar') {
    if (!file || !sesion || enviando) return;
    setEnviando(true);
    setEstadoMsg(null);
    try {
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
        // #11: si falla la subida, no conservar la imagen anterior del formulario.
        if (destino === 'crear') setProdImagenId(null);
        else setEditProd((prev) => (prev ? { ...prev, imagenId: null } : null));
        setEstadoMsg({ kind: 'error', text: err.mensaje ?? 'No se pudo subir la imagen.' });
        return;
      }
      const img = (await res.json()) as { id: string; nombreArchivo: string };
      if (destino === 'crear') setProdImagenId(img.id);
      else setEditProd((prev) => (prev ? { ...prev, imagenId: img.id } : null));
      setEstadoMsg({ kind: 'ok', text: `Imagen subida correctamente (${img.nombreArchivo}).` });
    } catch {
      if (destino === 'crear') setProdImagenId(null);
      else setEditProd((prev) => (prev ? { ...prev, imagenId: null } : null));
      setEstadoMsg({ kind: 'error', text: 'Error de red al subir la imagen.' });
    } finally {
      setEnviando(false);
    }
  }

  async function crearMenu(e: React.FormEvent) {
    e.preventDefault();
    const res = await llamar('menus', 'POST', {
      nombre: nuevoMenuNombre,
      descripcion: nuevoMenuDesc,
      horarios: nuevoMenuHorarios,
    });
    if (!res) return;
    const creado = (await res.json()) as MenuDetalleAdmin;
    setNuevoMenuNombre('');
    setNuevoMenuDesc('');
    setNuevoMenuHorarios([]);
    setDetalle(creado);
    setEditMenuNombre(creado.menu.nombre);
    setEditMenuDesc(creado.menu.descripcion);
    setEditMenuHorarios(creado.horarios);
    await cargarMenus();
    setEstadoMsg({ kind: 'ok', text: `Menú «${creado.menu.nombre}» creado en borrador.` });
  }

  async function guardarMenu(e: React.FormEvent) {
    e.preventDefault();
    if (!detalle) return;
    const res = await llamar(`menus/${detalle.menu.id}`, 'PATCH', {
      revisionEsperada: detalle.menu.revision,
      nombre: editMenuNombre,
      descripcion: editMenuDesc,
      horarios: editMenuHorarios,
    });
    if (!res) return;
    await Promise.all([cargarMenus(), cargarDetalle(detalle.menu.id)]);
    setEstadoMsg({ kind: 'ok', text: 'Datos y horarios del menú guardados.' });
  }

  async function crearCategoria(e: React.FormEvent) {
    e.preventDefault();
    if (!detalle) return;
    const orden = Number(nuevaCatOrden);
    const res = await llamar(`menus/${detalle.menu.id}/categorias`, 'POST', {
      nombre: nuevaCatNombre,
      orden: Number.isInteger(orden) && orden >= 0 ? orden : 0,
      revisionEsperada: detalle.menu.revision,
    });
    if (!res) return;
    setNuevaCatNombre('');
    await cargarDetalle(detalle.menu.id);
    setEstadoMsg({ kind: 'ok', text: 'Categoría agregada al menú.' });
  }

  async function guardarCategoria(categoriaId: string) {
    if (!detalle) return;
    const orden = Number(editCatOrden);
    const res = await llamar(`categorias/${categoriaId}`, 'PATCH', {
      nombre: editCatNombre,
      orden: Number.isInteger(orden) && orden >= 0 ? orden : 0,
      revisionEsperada: detalle.menu.revision,
    });
    if (!res) return;
    setEditCatId(null);
    await cargarDetalle(detalle.menu.id);
    setEstadoMsg({ kind: 'ok', text: 'Categoría actualizada.' });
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
    setProdAlergenosInformados(false);
    setProdAlergenos([]);
    await cargarDetalle(detalle.menu.id);
    setEstadoMsg({ kind: 'ok', text: 'Producto guardado en el borrador.' });
  }

  function iniciarEdicionProducto(p: ProductoAdmin) {
    setEditProd({
      id: p.id,
      revision: p.revision,
      categoriaId: p.categoriaId,
      nombre: p.nombre,
      descripcion: p.descripcion,
      precio: (p.precioCentavos / 100).toFixed(2),
      imagenId: p.imagenId,
      textoAlternativo: p.textoAlternativo ?? '',
      alergenosInformados: p.alergenos !== null,
      alergenos: p.alergenos ?? [],
      orden: String(p.orden),
    });
  }

  async function guardarProductoEditado(e: React.FormEvent) {
    e.preventDefault();
    if (!detalle || !editProd) return;
    const centavos = Math.round(Number(editProd.precio.replace(',', '.')) * 100);
    if (!Number.isFinite(centavos) || centavos < 0) {
      setEstadoMsg({ kind: 'error', text: 'Escribe un precio válido en dólares.' });
      return;
    }
    const orden = Number(editProd.orden);
    const res = await llamar(`productos/${editProd.id}`, 'PATCH', {
      revisionEsperada: editProd.revision,
      categoriaId: editProd.categoriaId,
      nombre: editProd.nombre,
      descripcion: editProd.descripcion,
      precioCentavos: centavos,
      imagenId: editProd.imagenId,
      textoAlternativo: editProd.textoAlternativo.trim() ? editProd.textoAlternativo.trim() : null,
      alergenos: editProd.alergenosInformados ? editProd.alergenos : null,
      orden: Number.isInteger(orden) && orden >= 0 ? orden : 0,
    });
    if (!res) return;
    setEditProd(null);
    await cargarDetalle(detalle.menu.id);
    setEstadoMsg({
      kind: 'ok',
      text: 'Producto actualizado en el borrador. Publica el menú para reflejar los cambios.',
    });
  }

  async function previsualizar() {
    if (!detalle || enviando) return;
    setEstadoMsg(null);
    try {
      const res = await fetch(`/api/admin/catalogo/menus/${detalle.menu.id}/previsualizacion`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as ApiErr;
        setEstadoMsg({ kind: 'error', text: err.mensaje ?? 'No pudimos generar la vista previa.' });
        return;
      }
      setPreview(
        (await res.json()) as {
          vistaCliente: MenuPublicoResponse;
          erroresPublicacion: Array<{ campo: string; mensaje: string }>;
        },
      );
    } catch {
      setEstadoMsg({ kind: 'error', text: 'Error de red al previsualizar el borrador.' });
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

  async function ejecutarConfirmacion() {
    if (!detalle || !confirmacion) return;
    const accion = confirmacion;
    setConfirmacion(null);

    if (accion.tipo === 'restaurar') {
      const res = await llamar(
        `menus/${detalle.menu.id}/versiones/${accion.version}/restaurar`,
        'POST',
        { revisionEsperada: detalle.menu.revision },
      );
      if (!res) return;
      const json = (await res.json()) as { version: VersionResumenAdmin };
      await Promise.all([cargarMenus(), cargarDetalle(detalle.menu.id)]);
      setEstadoMsg({
        kind: 'ok',
        text: `Versión ${accion.version} restaurada y publicada como versión ${json.version.numero}.`,
      });
      return;
    }

    if (accion.tipo === 'eliminar_categoria') {
      const res = await llamar(`categorias/${accion.categoria.id}`, 'DELETE', {
        revisionEsperada: detalle.menu.revision,
      });
      if (!res) return;
      await cargarDetalle(detalle.menu.id);
      setEstadoMsg({ kind: 'ok', text: `Categoría «${accion.categoria.nombre}» eliminada.` });
      return;
    }

    const res = await llamar(`productos/${accion.producto.id}`, 'DELETE', {
      revisionEsperada: accion.producto.revision,
    });
    if (!res) return;
    await cargarDetalle(detalle.menu.id);
    setEstadoMsg({
      kind: 'ok',
      text: `Producto «${accion.producto.nombre}» eliminado del borrador.`,
    });
  }

  if (cargando) {
    return (
      <div className="tienda-shell">
        <CabeceraPrincipal rutaActual="/catalogo" rol={normalizarRol(sesion?.rol)} />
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
        <CabeceraPrincipal rutaActual="/catalogo" rol={normalizarRol(sesion?.rol)} />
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

  const tituloDialogo =
    confirmacion?.tipo === 'restaurar'
      ? `Restaurar versión ${confirmacion.version}`
      : confirmacion?.tipo === 'eliminar_categoria'
        ? `Eliminar categoría «${confirmacion.categoria.nombre}»`
        : confirmacion?.tipo === 'eliminar_producto'
          ? `Eliminar producto «${confirmacion.producto.nombre}»`
          : '';

  const introDialogo =
    confirmacion?.tipo === 'restaurar'
      ? 'Se creará una nueva versión publicada con el contenido y los precios de esa versión. Cualquier cambio sin publicar en el borrador actual será reemplazado; la disponibilidad agotada vigente se conserva.'
      : confirmacion?.tipo === 'eliminar_categoria'
        ? 'Solo se pueden eliminar categorías sin productos asignados.'
        : 'El producto desaparecerá del borrador editable. Si ya estaba publicado, las versiones pasadas permanecen intactas.';

  return (
    <div className="tienda-shell">
      <CabeceraPrincipal rutaActual="/catalogo" rol={normalizarRol(sesion?.rol)} />
      <div className="tienda-main">
        <header className="tienda-encabezado tienda-encabezado-editorial">
          <div className="tienda-encabezado-texto">
            <h1>Administración del catálogo</h1>
            <p className="cuenta-intro">
              Crea borradores, define horarios, sube imágenes con texto alternativo, previsualiza
              antes de publicar y controla las versiones del menú.
            </p>
            {menus.length > 0 && (
              <div className="tienda-encabezado-meta">
                <span className="tienda-meta-pildora">
                  {menus.length} {menus.length === 1 ? 'menú registrado' : 'menús registrados'}
                </span>
              </div>
            )}
          </div>
          <div className="tienda-encabezado-foto" aria-hidden="true">
            <img src="/images/hero-cafe.jpg" alt="" />
          </div>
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
          <div className="catalogo-resumen-grid">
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
                <HorariosEditor
                  idPrefix="nuevo-horario"
                  horarios={nuevoMenuHorarios}
                  disabled={enviando}
                  onChange={setNuevoMenuHorarios}
                />
                <Button type="submit" busy={enviando}>
                  {enviando ? 'Guardando…' : 'Crear borrador'}
                </Button>
              </form>
            </section>

            <section className="catalogo-tarjeta-panel" aria-labelledby="lista-menus-h2">
              <h2 id="lista-menus-h2">Menús registrados</h2>
              {menus.length === 0 ? (
                <p className="cuenta-intro">Todavía no hay menús creados.</p>
              ) : (
                <ul className="catalogo-lista-menus">
                  {menus.map((m) => {
                    const est = ETIQUETA_ESTADO[m.estado] ?? { texto: m.estado, tono: 'neutral' };
                    return (
                      <li key={m.id} className="catalogo-lista-fila">
                        <div className="catalogo-lista-info">
                          <strong>{m.nombre}</strong>
                          {m.versionActualNumero !== null && (
                            <span className="catalogo-lista-meta">v{m.versionActualNumero}</span>
                          )}
                        </div>
                        <div className="catalogo-lista-acciones">
                          <Badge tone={est.tono}>{est.texto}</Badge>
                          <Button
                            variant="secondary"
                            busy={enviando}
                            onClick={() => void cargarDetalle(m.id)}
                          >
                            Abrir menú
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          {detalle && (
            <>
              <section className="catalogo-tarjeta-panel" aria-labelledby="editor-menu-h2">
                <h2 id="editor-menu-h2">
                  Editando: {detalle.menu.nombre} (revisión {detalle.menu.revision})
                </h2>
                <div className="catalogo-acciones-fila">
                  <Button variant="secondary" busy={enviando} onClick={() => void previsualizar()}>
                    Previsualizar borrador
                  </Button>
                  <Button busy={enviando} onClick={() => void publicar()}>
                    Publicar menú
                  </Button>
                  {detalle.menu.estado === 'publicado' && (
                    <Button variant="danger" busy={enviando} onClick={() => void retirar()}>
                      Retirar menú
                    </Button>
                  )}
                </div>

                <h3>Datos y horarios del menú</h3>
                <form onSubmit={guardarMenu}>
                  <Field
                    id="edit-menu-nombre"
                    name="editMenuNombre"
                    label="Nombre del menú (editar)"
                    required
                    value={editMenuNombre}
                    onChange={(e) => setEditMenuNombre(e.target.value)}
                  />
                  <Field
                    id="edit-menu-desc"
                    name="editMenuDesc"
                    label="Descripción del menú (editar)"
                    value={editMenuDesc}
                    onChange={(e) => setEditMenuDesc(e.target.value)}
                  />
                  <HorariosEditor
                    idPrefix="edit-horario"
                    horarios={editMenuHorarios}
                    disabled={enviando}
                    onChange={setEditMenuHorarios}
                  />
                  <Button type="submit" variant="secondary" busy={enviando}>
                    Guardar datos del menú
                  </Button>
                </form>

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
                  <Field
                    id="nueva-categoria-orden"
                    name="nuevaCategoriaOrden"
                    label="Orden"
                    value={nuevaCatOrden}
                    onChange={(e) => setNuevaCatOrden(e.target.value)}
                  />
                  <Button type="submit" variant="secondary" busy={enviando}>
                    Añadir categoría
                  </Button>
                </form>

                {detalle.categorias.length > 0 && (
                  <ul>
                    {detalle.categorias.map((c) => (
                      <li key={c.id} className="catalogo-acciones-fila">
                        {editCatId === c.id ? (
                          <>
                            <Field
                              id={`edit-cat-nombre-${c.id}`}
                              name={`editCatNombre-${c.id}`}
                              label="Nombre de categoría"
                              value={editCatNombre}
                              onChange={(e) => setEditCatNombre(e.target.value)}
                            />
                            <Field
                              id={`edit-cat-orden-${c.id}`}
                              name={`editCatOrden-${c.id}`}
                              label="Orden de categoría"
                              value={editCatOrden}
                              onChange={(e) => setEditCatOrden(e.target.value)}
                            />
                            <Button
                              variant="secondary"
                              busy={enviando}
                              onClick={() => void guardarCategoria(c.id)}
                            >
                              Guardar categoría
                            </Button>
                            <Button
                              variant="secondary"
                              busy={enviando}
                              onClick={() => setEditCatId(null)}
                            >
                              Cancelar
                            </Button>
                          </>
                        ) : (
                          <>
                            <strong>{c.nombre}</strong>
                            <span>Orden: {c.orden}</span>
                            <Button
                              variant="secondary"
                              busy={enviando}
                              onClick={() => {
                                setEditCatId(c.id);
                                setEditCatNombre(c.nombre);
                                setEditCatOrden(String(c.orden));
                              }}
                            >
                              Editar categoría
                            </Button>
                            <Button
                              variant="danger"
                              busy={enviando}
                              onClick={() =>
                                setConfirmacion({ tipo: 'eliminar_categoria', categoria: c })
                              }
                            >
                              Eliminar categoría
                            </Button>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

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
                          disabled={enviando}
                          onChange={(e) =>
                            void subirImagenArchivo(e.target.files?.[0] ?? null, 'crear')
                          }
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
                      <Button type="submit" busy={enviando}>
                        Guardar producto
                      </Button>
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
                        <Button
                          variant="secondary"
                          busy={enviando}
                          onClick={() => iniciarEdicionProducto(p)}
                        >
                          Editar producto
                        </Button>
                        <Button
                          variant="danger"
                          busy={enviando}
                          onClick={() =>
                            setConfirmacion({ tipo: 'eliminar_producto', producto: p })
                          }
                        >
                          Eliminar producto
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}

                {editProd && (
                  <form onSubmit={guardarProductoEditado} aria-label="Editar producto">
                    <h3>Editando producto: {editProd.nombre}</h3>
                    <div className="campo">
                      <label htmlFor="edit-prod-categoria">Categoría del producto</label>
                      <select
                        id="edit-prod-categoria"
                        value={editProd.categoriaId}
                        onChange={(e) => setEditProd({ ...editProd, categoriaId: e.target.value })}
                      >
                        {detalle.categorias.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nombre}
                          </option>
                        ))}
                      </select>
                    </div>
                    <Field
                      id="edit-prod-nombre"
                      name="editProdNombre"
                      label="Nombre (editar)"
                      required
                      value={editProd.nombre}
                      onChange={(e) => setEditProd({ ...editProd, nombre: e.target.value })}
                    />
                    <Field
                      id="edit-prod-desc"
                      name="editProdDesc"
                      label="Descripción (editar)"
                      value={editProd.descripcion}
                      onChange={(e) => setEditProd({ ...editProd, descripcion: e.target.value })}
                    />
                    <Field
                      id="edit-prod-precio"
                      name="editProdPrecio"
                      label="Nuevo precio en USD"
                      required
                      value={editProd.precio}
                      onChange={(e) => setEditProd({ ...editProd, precio: e.target.value })}
                    />
                    <Field
                      id="edit-prod-orden"
                      name="editProdOrden"
                      label="Orden del producto"
                      value={editProd.orden}
                      onChange={(e) => setEditProd({ ...editProd, orden: e.target.value })}
                    />
                    <div className="campo">
                      <label htmlFor="edit-prod-imagen">Reemplazar imagen (JPEG, PNG o WebP)</label>
                      <input
                        id="edit-prod-imagen"
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={enviando}
                        onChange={(e) =>
                          void subirImagenArchivo(e.target.files?.[0] ?? null, 'editar')
                        }
                      />
                    </div>
                    <Field
                      id="edit-prod-alt"
                      name="editProdAlt"
                      label="Texto alternativo (editar)"
                      value={editProd.textoAlternativo}
                      onChange={(e) =>
                        setEditProd({ ...editProd, textoAlternativo: e.target.value })
                      }
                    />
                    <fieldset>
                      <legend>Alérgenos (editar)</legend>
                      <label className="alergeno-opcion">
                        <input
                          type="checkbox"
                          checked={editProd.alergenosInformados}
                          onChange={(e) =>
                            setEditProd({ ...editProd, alergenosInformados: e.target.checked })
                          }
                        />
                        <span>Información de alérgenos declarada (editar)</span>
                      </label>
                      {editProd.alergenosInformados && (
                        <div className="alergenos-lista">
                          {ALERGENOS.map((codigo) => (
                            <label key={codigo} className="alergeno-opcion">
                              <input
                                type="checkbox"
                                checked={editProd.alergenos.includes(codigo)}
                                onChange={() =>
                                  setEditProd({
                                    ...editProd,
                                    alergenos: editProd.alergenos.includes(codigo)
                                      ? editProd.alergenos.filter((a) => a !== codigo)
                                      : [...editProd.alergenos, codigo],
                                  })
                                }
                              />
                              <span>{ETIQUETAS_ALERGENOS[codigo]}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </fieldset>
                    <div className="catalogo-acciones-fila">
                      <Button type="submit" busy={enviando}>
                        Guardar cambios del producto
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        busy={enviando}
                        onClick={() => setEditProd(null)}
                      >
                        Cancelar edición
                      </Button>
                    </div>
                  </form>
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
                  {preview.vistaCliente.categorias.map((categoria, idx) => {
                    const headingId = idCategoriaSeguro(`preview-${categoria.nombre}`, idx);
                    return (
                      <section
                        key={categoria.nombre}
                        className="catalogo-categoria"
                        aria-labelledby={headingId}
                      >
                        <h3 id={headingId}>{categoria.nombre}</h3>
                        <div className="catalogo-cuadricula">
                          {categoria.productos.map((producto) => (
                            <TarjetaProducto key={producto.id} producto={producto} />
                          ))}
                        </div>
                      </section>
                    );
                  })}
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
                            busy={enviando}
                            onClick={() =>
                              setConfirmacion({ tipo: 'restaurar', version: v.numero })
                            }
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
                        {new Date(reg.creadoEn).toLocaleString('es-EC')} - {reg.entidad} (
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
          open={confirmacion !== null}
          titleId="confirmacion-catalogo-titulo"
          title={tituloDialogo}
          intro={introDialogo}
          onClose={() => setConfirmacion(null)}
        >
          <div className="dialogo-acciones">
            <Button variant="secondary" onClick={() => setConfirmacion(null)}>
              Cancelar
            </Button>
            <Button
              variant={confirmacion?.tipo === 'restaurar' ? 'primary' : 'danger'}
              busy={enviando}
              onClick={() => void ejecutarConfirmacion()}
            >
              Confirmar
            </Button>
          </div>
        </ConfirmDialog>
      </div>
      <SiteFooter />
    </div>
  );
}
