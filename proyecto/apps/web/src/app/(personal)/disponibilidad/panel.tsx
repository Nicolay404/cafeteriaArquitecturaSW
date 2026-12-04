'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Cargando, Field, SiteFooter, StatusMessage } from '@cafeteria/ui';
import type {
  Disponibilidad,
  ProductoDisponibilidadPersonal,
} from '../../../../../../packages/contracts/src/catalogo.ts';

import { CabeceraPrincipal, normalizarRol } from '../../../components/navegacion.tsx';

interface SesionInfo {
  rol: string;
  csrf: string;
  mfaVerificado: boolean;
}

export function DisponibilidadPanel() {
  const [sesion, setSesion] = useState<SesionInfo | null>(null);
  const [cargando, setCargando] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [productos, setProductos] = useState<ProductoDisponibilidadPersonal[]>([]);
  const [stockDraft, setStockDraft] = useState<Record<string, string>>({});
  const [mensaje, setMensaje] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const cargar = useCallback(async () => {
    try {
      const res = await fetch('/api/personal/catalogo/disponibilidad', { cache: 'no-store' });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { mensaje?: string };
        setMensaje({
          kind: 'error',
          text: err.mensaje ?? 'No pudimos cargar los productos publicados.',
        });
        return;
      }
      const json = (await res.json()) as { productos: ProductoDisponibilidadPersonal[] };
      setProductos(json.productos);
      const map: Record<string, string> = {};
      for (const p of json.productos) {
        map[p.id] = p.existencias === null ? '' : String(p.existencias);
      }
      setStockDraft(map);
    } catch {
      setMensaje({ kind: 'error', text: 'No pudimos conectar con el servicio.' });
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/auth/sesion', { cache: 'no-store' });
        if (res.ok) {
          const s = (await res.json()) as SesionInfo;
          setSesion(s);
          if ((s.rol === 'personal' || s.rol === 'admin') && s.mfaVerificado) await cargar();
        }
      } catch {
        setMensaje({ kind: 'error', text: 'No pudimos comprobar tu sesión.' });
      } finally {
        setCargando(false);
      }
    })();
  }, [cargar]);

  async function cambiar(
    prod: ProductoDisponibilidadPersonal,
    disponibilidad: Disponibilidad,
    existencias?: number | null,
  ) {
    if (!sesion || enviando) return;
    setEnviando(true);
    setMensaje(null);
    try {
      const res = await fetch(`/api/personal/catalogo/productos/${prod.id}/disponibilidad`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': sesion.csrf,
        },
        body: JSON.stringify({
          disponibilidad,
          ...(existencias !== undefined ? { existencias } : {}),
          revisionEsperada: prod.revision,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { mensaje?: string };
        setMensaje({
          kind: 'error',
          text: err.mensaje ?? 'No pudimos actualizar la disponibilidad.',
        });
        return;
      }
      await cargar();
      setMensaje({
        kind: 'ok',
        text: `«${prod.nombre}» actualizado a ${disponibilidad === 'disponible' ? 'disponible' : 'agotado'}.`,
      });
    } catch {
      setMensaje({ kind: 'error', text: 'Error de red al actualizar la disponibilidad.' });
    } finally {
      setEnviando(false);
    }
  }

  async function guardarExistencias(prod: ProductoDisponibilidadPersonal) {
    const raw = (stockDraft[prod.id] ?? '').trim();
    const valor = raw === '' ? null : Number(raw);
    if (valor !== null && (!Number.isInteger(valor) || valor < 0)) {
      setMensaje({
        kind: 'error',
        text: 'Escribe un número entero igual o mayor a 0, o deja vacío para sin límite.',
      });
      return;
    }
    const disp: Disponibilidad = valor === 0 ? 'agotado' : 'disponible';
    await cambiar(prod, disp, valor);
  }

  if (cargando) {
    return (
      <div className="tienda-shell">
        <CabeceraPrincipal rutaActual="/disponibilidad" rol={normalizarRol(sesion?.rol)} />
        <div className="tienda-main">
          <Cargando>Cargando disponibilidad del día…</Cargando>
        </div>
        <SiteFooter />
      </div>
    );
  }

  if (!sesion || (sesion.rol !== 'personal' && sesion.rol !== 'admin') || !sesion.mfaVerificado) {
    return (
      <div className="tienda-shell">
        <CabeceraPrincipal rutaActual="/disponibilidad" rol={normalizarRol(sesion?.rol)} />
        <div className="tienda-main">
          <h1>Disponibilidad del día</h1>
          <StatusMessage kind="error">
            Necesitas iniciar sesión como personal o administrador con segundo factor verificado.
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
      <CabeceraPrincipal rutaActual="/disponibilidad" rol={normalizarRol(sesion?.rol)} />
      <div className="tienda-main">
        <header className="tienda-encabezado tienda-encabezado-editorial">
          <div className="tienda-encabezado-texto">
            <h1>Disponibilidad del día</h1>
            <p className="cuenta-intro">
              Marca productos como agotados o disponibles y ajusta sus existencias. Los precios y
              descripciones solo los cambia un administrador.
            </p>
            {productos.length > 0 && (
              <div className="tienda-encabezado-meta">
                <span className="tienda-meta-pildora">
                  {productos.filter((p) => p.disponibilidad === 'disponible').length} de{' '}
                  {productos.length} disponibles
                </span>
              </div>
            )}
          </div>
          <div className="tienda-encabezado-foto" aria-hidden="true">
            <img src="/images/latte-arte.jpg" alt="" />
          </div>
        </header>

        {mensaje && <StatusMessage kind={mensaje.kind}>{mensaje.text}</StatusMessage>}

        {productos.length === 0 ? (
          <section className="catalogo-vacio">
            <h2>No hay productos publicados</h2>
            <p>Cuando un administrador publique un menú, sus productos aparecerán aquí.</p>
          </section>
        ) : (
          <div className="disponibilidad-grid">
            {productos.map((prod) => (
              <article key={prod.id} className="catalogo-tarjeta-panel disponibilidad-tarjeta">
                <div className="disponibilidad-cabecera">
                  <div className="disponibilidad-titulo">
                    <strong>{prod.nombre}</strong>
                    <span className="disponibilidad-meta">
                      {prod.menuNombre} - {prod.categoriaNombre}
                    </span>
                  </div>
                  <Badge tone={prod.disponibilidad === 'disponible' ? 'ok' : 'error'}>
                    {prod.disponibilidad === 'disponible' ? 'Disponible' : 'Agotado'}
                  </Badge>
                </div>

                <div className="disponibilidad-controles">
                  <div className="disponibilidad-stock">
                    <Field
                      id={`stock-${prod.id}`}
                      name={`stock-${prod.id}`}
                      label={`Existencias de ${prod.nombre}`}
                      hint="Vacío = sin control numérico."
                      value={stockDraft[prod.id] ?? ''}
                      onChange={(e) =>
                        setStockDraft((prev) => ({ ...prev, [prod.id]: e.target.value }))
                      }
                    />
                    <Button
                      variant="secondary"
                      busy={enviando}
                      onClick={() => void guardarExistencias(prod)}
                    >
                      Guardar existencias
                    </Button>
                  </div>

                  <div className="disponibilidad-estado-accion">
                    {prod.disponibilidad === 'disponible' ? (
                      <Button
                        variant="danger"
                        busy={enviando}
                        onClick={() => void cambiar(prod, 'agotado')}
                      >
                        Marcar agotado
                      </Button>
                    ) : (
                      <Button
                        busy={enviando}
                        onClick={() =>
                          void cambiar(
                            prod,
                            'disponible',
                            prod.existencias === 0 ? null : prod.existencias,
                          )
                        }
                      >
                        Marcar disponible
                      </Button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
      <SiteFooter />
    </div>
  );
}
