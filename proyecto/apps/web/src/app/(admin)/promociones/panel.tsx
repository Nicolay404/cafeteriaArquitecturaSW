'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Cargando,
  ConfirmDialog,
  ErrorSummary,
  SiteFooter,
  StatusMessage,
} from '@cafeteria/ui';
import type { FormError } from '@cafeteria/ui';
import type {
  AccionPromocion,
  DetallePromocionHttp,
  PromocionHttp,
} from '../../../../../../packages/contracts/src/promociones.ts';
import { CabeceraPrincipal, normalizarRol } from '../../../components/navegacion.tsx';
import * as api from './api-promociones.ts';
import { EditorPromocion } from './editor.tsx';
import {
  CAMPO,
  FORMULARIO_VACIO,
  aEntrada,
  claveDeCampoApi,
  desdePromocion,
  type ErrorDeCampo,
  type FormularioPromocion,
} from './formulario.ts';
import { Historial } from './historial.tsx';
import { FiltroEstado, ListaPromociones, type Filtro } from './lista.tsx';
import { Simulador } from './simulador.tsx';
import './promociones.css';

// Administración de promociones (Spec #5, T023; US1–US4, FR-001 a FR-014). Solo para cuentas
// `admin` con segundo factor verificado: la API lo exige y la pantalla lo explica.
// AAA: errores en un resumen con enlaces a cada campo, estado en texto, anuncios en una región
// polite, confirmación antes de archivar (no se puede deshacer) y ningún límite de tiempo.

type Fase =
  | { tipo: 'cargando' }
  | { tipo: 'sin-acceso'; rol: string | undefined }
  | { tipo: 'error'; mensaje: string }
  | { tipo: 'listo'; csrf: string };

type Vista =
  | { tipo: 'ninguna' }
  | { tipo: 'crear' }
  | { tipo: 'editar'; promocion: PromocionHttp }
  | { tipo: 'detalle'; detalle: DetallePromocionHttp };

type Aviso = { tono: 'ok' | 'error' | 'warning'; texto: string } | null;

const TEXTO_HECHO: Record<AccionPromocion, string> = {
  pausar: 'pausada',
  reanudar: 'reanudada',
  archivar: 'archivada',
};

function Marco({ rol, children }: Readonly<{ rol?: string; children: React.ReactNode }>) {
  return (
    <div className="tienda-shell">
      <CabeceraPrincipal rutaActual="/promociones" rol={normalizarRol(rol)} />
      <div className="tienda-main promo-pagina">{children}</div>
      <SiteFooter />
    </div>
  );
}

function aResumen(errores: readonly ErrorDeCampo[]): FormError[] {
  const vistos = new Set<string>();
  return errores.flatMap((e) => {
    if (vistos.has(e.clave)) return [];
    vistos.add(e.clave);
    return [{ fieldId: CAMPO[e.clave] ?? CAMPO['nombre'] ?? 'promo-nombre', message: e.mensaje }];
  });
}

function tituloDe(vista: Vista): string {
  if (vista.tipo === 'crear') return 'Nueva promoción';
  if (vista.tipo === 'editar') return `Editar «${vista.promocion.nombre}»`;
  if (vista.tipo === 'detalle') return `Historial de «${vista.detalle.promocion.nombre}»`;
  return '';
}

function porClave(errores: readonly ErrorDeCampo[]): Record<string, string> {
  return Object.fromEntries(errores.map((e) => [e.clave, e.mensaje]));
}

export function PromocionesAdminPanel() {
  const [fase, setFase] = useState<Fase>({ tipo: 'cargando' });
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [promociones, setPromociones] = useState<PromocionHttp[]>([]);
  const [menus, setMenus] = useState<api.MenuParaElegir[]>([]);
  const [vista, setVista] = useState<Vista>({ tipo: 'ninguna' });
  const [formulario, setFormulario] = useState<FormularioPromocion>(FORMULARIO_VACIO);
  const [errores, setErrores] = useState<ErrorDeCampo[]>([]);
  const [intento, setIntento] = useState(0);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [enviando, setEnviando] = useState(false);
  const [porArchivar, setPorArchivar] = useState<PromocionHttp | null>(null);
  const tituloPanel = useRef<HTMLHeadingElement>(null);
  const nombres = useMemo(() => api.nombresDe(menus), [menus]);

  const cargarLista = useCallback(async (f: Filtro) => {
    const r = await api.listar(f === 'todas' ? undefined : f);
    if (r.ok) setPromociones(r.data);
    else setAviso({ tono: 'error', texto: r.error.mensaje });
  }, []);

  useEffect(() => {
    void (async () => {
      const sesion = await api.leerSesion();
      if (!sesion.ok || sesion.data.rol !== 'admin' || !sesion.data.mfaVerificado) {
        setFase({ tipo: 'sin-acceso', rol: sesion.ok ? sesion.data.rol : undefined });
        return;
      }
      const [lista, catalogo] = await Promise.all([api.listar(), api.catalogo()]);
      if (!lista.ok) {
        const mensaje =
          lista.status === 404
            ? 'La administración de promociones no está habilitada todavía en este entorno.'
            : lista.error.mensaje;
        setFase({ tipo: 'error', mensaje });
        return;
      }
      setPromociones(lista.data);
      if (catalogo.ok) setMenus(catalogo.data);
      else
        setAviso({ tono: 'warning', texto: `No se cargó el catálogo: ${catalogo.error.mensaje}` });
      setFase({ tipo: 'listo', csrf: sesion.data.csrf });
    })();
  }, []);

  // Al abrir un formulario o un historial, el foco va a su título.
  useEffect(() => {
    if (vista.tipo !== 'ninguna') tituloPanel.current?.focus();
  }, [vista]);

  if (fase.tipo === 'cargando')
    return (
      <Marco>
        <h1>Promociones</h1>
        <Cargando>Cargando promociones…</Cargando>
      </Marco>
    );

  if (fase.tipo === 'sin-acceso')
    return (
      <Marco {...(fase.rol ? { rol: fase.rol } : {})}>
        <h1>Promociones</h1>
        <StatusMessage kind="error">
          Para gestionar promociones inicia sesión como administrador con el segundo factor
          verificado.
        </StatusMessage>
        <p>
          <a href="/acceso?volver=/promociones">Ir a iniciar sesión</a>
        </p>
      </Marco>
    );

  if (fase.tipo === 'error')
    return (
      <Marco rol="admin">
        <h1>Promociones</h1>
        <StatusMessage kind="error">{fase.mensaje}</StatusMessage>
      </Marco>
    );

  const { csrf } = fase;

  const cambiar = <K extends keyof FormularioPromocion>(clave: K, valor: FormularioPromocion[K]) =>
    setFormulario((f) => ({ ...f, [clave]: valor }));

  const abrir = (nueva: Vista, datos: FormularioPromocion) => {
    setFormulario(datos);
    setErrores([]);
    setAviso(null);
    setVista(nueva);
  };

  const cerrar = () => {
    setVista({ tipo: 'ninguna' });
    setErrores([]);
  };

  const mostrarErrores = (lista: ErrorDeCampo[]) => {
    setErrores(lista);
    setIntento((n) => n + 1);
  };

  const guardar = async () => {
    const r = aEntrada(formulario);
    if (!r.ok) {
      mostrarErrores(r.errores);
      return;
    }
    setEnviando(true);
    const res =
      vista.tipo === 'editar'
        ? await api.actualizar(csrf, vista.promocion.id, r.entrada, vista.promocion.version)
        : await api.crear(csrf, r.entrada);
    setEnviando(false);
    if (res.ok) {
      setAviso({
        tono: 'ok',
        texto: `Promoción «${res.data.nombre}» ${vista.tipo === 'editar' ? 'guardada' : 'creada'}.`,
      });
      cerrar();
      await cargarLista(filtro);
      return;
    }
    if (res.error.campos?.length) {
      mostrarErrores(
        res.error.campos.map((c) => ({
          clave: claveDeCampoApi(c.campo, formulario.tipo),
          mensaje: c.mensaje,
        })),
      );
      return;
    }
    const conflicto = res.error.codigo === 'conflicto_version';
    setAviso({
      tono: 'error',
      texto: conflicto
        ? 'Otra persona cambió esta promoción mientras la editabas. Cierra el formulario y vuelve a abrirla para ver la versión actual.'
        : res.error.mensaje,
    });
  };

  const ejecutarAccion = async (p: PromocionHttp, accion: AccionPromocion) => {
    setEnviando(true);
    const r = await api.cambiarEstado(csrf, p.id, accion, p.version);
    setEnviando(false);
    setPorArchivar(null);
    setAviso(
      r.ok
        ? { tono: 'ok', texto: `Promoción «${p.nombre}» ${TEXTO_HECHO[accion]}.` }
        : { tono: 'error', texto: r.error.mensaje },
    );
    await cargarLista(filtro);
  };

  const verDetalle = async (p: PromocionHttp) => {
    const r = await api.detalle(p.id);
    if (r.ok) {
      setAviso(null);
      setVista({ tipo: 'detalle', detalle: r.data });
    } else setAviso({ tono: 'error', texto: r.error.mensaje });
  };

  const tituloVista = tituloDe(vista);

  return (
    <Marco rol="admin">
      <header className="tienda-encabezado tienda-encabezado-editorial">
        <div className="tienda-encabezado-texto">
          <h1>Promociones</h1>
          <p className="cuenta-intro">
            Programa descuentos para festividades, cupones y combos. Los precios con descuento se
            calculan solos dentro de la fecha y hora que elijas.
          </p>
          {promociones.length > 0 && (
            <div className="tienda-encabezado-meta">
              <span className="tienda-meta-pildora">
                {promociones.filter((p) => p.estado === 'activa').length} activas
              </span>
            </div>
          )}
        </div>
        <div className="tienda-encabezado-foto" aria-hidden="true">
          <img src="/images/barra-cafe.jpg" alt="" />
        </div>
      </header>

      <div aria-live="polite">
        {aviso && <StatusMessage kind={aviso.tono}>{aviso.texto}</StatusMessage>}
      </div>

      <div
        className={
          vista.tipo === 'ninguna' ? 'promo-rejilla' : 'promo-rejilla promo-rejilla-dividida'
        }
      >
        <section className="catalogo-tarjeta-panel" aria-labelledby="promo-lista-titulo">
          <div className="promo-lista-cabecera">
            <h2 id="promo-lista-titulo">Programadas</h2>
            <Button onClick={() => abrir({ tipo: 'crear' }, FORMULARIO_VACIO)}>
              Nueva promoción
            </Button>
          </div>
          <FiltroEstado
            valor={filtro}
            onCambio={(f) => {
              setFiltro(f);
              void cargarLista(f);
            }}
          />
          <ListaPromociones
            promociones={promociones}
            nombres={nombres}
            ocupado={enviando}
            onEditar={(p) => abrir({ tipo: 'editar', promocion: p }, desdePromocion(p))}
            onDetalle={(p) => void verDetalle(p)}
            onAccion={(p, accion) =>
              accion === 'archivar' ? setPorArchivar(p) : void ejecutarAccion(p, accion)
            }
          />
        </section>

        {vista.tipo !== 'ninguna' && (
          <section className="catalogo-tarjeta-panel" aria-labelledby="promo-vista-titulo">
            <h2 id="promo-vista-titulo" ref={tituloPanel} tabIndex={-1}>
              {tituloVista}
            </h2>
            {vista.tipo === 'detalle' ? (
              <>
                <Historial cambios={vista.detalle.historial} />
                <Button variant="secondary" onClick={cerrar}>
                  Cerrar historial
                </Button>
              </>
            ) : (
              <EditorPromocion
                modo={vista.tipo}
                formulario={formulario}
                errores={porClave(errores)}
                menus={menus}
                enviando={enviando}
                cabecera={<ErrorSummary errors={aResumen(errores)} attempt={intento} />}
                cambiar={cambiar}
                onGuardar={() => void guardar()}
                onCancelar={cerrar}
              />
            )}
          </section>
        )}
      </div>

      <Simulador csrf={csrf} menus={menus} nombres={nombres} />

      <ConfirmDialog
        open={porArchivar !== null}
        title={`Archivar «${porArchivar?.nombre ?? ''}»`}
        titleId="promo-archivar-titulo"
        intro="Una promoción archivada deja de aplicarse y ya no se puede reanudar ni editar. Su historial se conserva."
        onClose={() => setPorArchivar(null)}
      >
        <p className="acciones">
          <Button
            variant="danger"
            busy={enviando}
            onClick={() => porArchivar && void ejecutarAccion(porArchivar, 'archivar')}
          >
            Archivar promoción
          </Button>
          <Button variant="secondary" onClick={() => setPorArchivar(null)}>
            Cancelar
          </Button>
        </p>
      </ConfirmDialog>
    </Marco>
  );
}
