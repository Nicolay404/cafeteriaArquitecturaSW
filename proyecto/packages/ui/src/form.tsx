'use client';

import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ChangeEventHandler, ComponentType, ReactNode } from 'react';
import { Icono, Isotipo } from './iconos.tsx';
import type { NombreIcono } from './iconos.tsx';

// Componentes base de formulario y marcos (Spec #2). Accesibilidad AAA por construcción: etiqueta
// visible siempre, ayuda y error ligados con aria-describedby, resumen de errores que recibe el
// foco, objetivos >= 48 px y estados que no dependen solo del color.

export interface FieldProps {
  id: string;
  name: string;
  label: string;
  type?: 'text' | 'email' | 'password' | 'tel' | 'search';
  autoComplete?: string;
  inputMode?: 'text' | 'email' | 'numeric' | 'tel';
  autoCorrect?: 'on' | 'off';
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  spellCheck?: boolean;
  mono?: boolean;
  hint?: string;
  error?: string | undefined;
  required?: boolean;
  value?: string;
  onChange?: ChangeEventHandler<HTMLInputElement>;
  maxLength?: number;
}

export function Field({
  id,
  name,
  label,
  type = 'text',
  autoComplete,
  inputMode,
  autoCorrect,
  autoCapitalize,
  spellCheck,
  mono = false,
  hint,
  error,
  required,
  value,
  onChange,
  maxLength,
  action,
}: Readonly<FieldProps & { action?: ReactNode }>) {
  const hintId = hint ? `${id}-ayuda` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={mono ? 'campo campo-codigo' : 'campo'}>
      <label htmlFor={id}>
        {label}
        {required ? <span className="campo-obligatorio"> (obligatorio)</span> : null}
      </label>
      <div className={action ? 'campo-con-boton' : undefined}>
        <input
          id={id}
          name={name}
          type={type}
          autoComplete={autoComplete}
          inputMode={inputMode}
          autoCorrect={autoCorrect}
          autoCapitalize={autoCapitalize}
          spellCheck={spellCheck}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          maxLength={maxLength}
          {...(value !== undefined ? { value } : {})}
          {...(onChange ? { onChange } : {})}
        />
        {action}
      </div>
      {hint ? (
        <p id={hintId} className="campo-ayuda">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="campo-error">
          <span aria-hidden="true">⚠ </span>
          <span className="solo-lectores">Error: </span>
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Casilla con etiqueta visible; el texto puede llevar un enlace (p. ej. a la política de privacidad). */
export function Checkbox({
  id,
  name,
  label,
  error,
  checked,
  onChange,
}: Readonly<{
  id: string;
  name: string;
  label: ReactNode;
  error?: string | undefined;
  checked?: boolean;
  onChange?: ChangeEventHandler<HTMLInputElement>;
}>) {
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="campo">
      <div className="campo-casilla">
        <input
          id={id}
          name={name}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={errorId}
          {...(checked !== undefined ? { checked } : {})}
          {...(onChange ? { onChange } : {})}
        />
        <label htmlFor={id}>{label}</label>
      </div>
      {error ? (
        <p id={errorId} className="campo-error">
          <span aria-hidden="true">⚠ </span>
          <span className="solo-lectores">Error: </span>
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Contraseña con botón para mostrarla u ocultarla: se puede revisar lo escrito antes de enviarlo. */
export function PasswordField(props: Readonly<Omit<FieldProps, 'type'>>) {
  const [visible, setVisible] = useState(false);
  return (
    <Field
      {...props}
      type={visible ? 'text' : 'password'}
      action={
        <button
          type="button"
          className="boton boton-secundario"
          aria-pressed={visible}
          aria-controls={props.id}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? 'Ocultar' : 'Mostrar'}
          <span className="solo-lectores"> contraseña</span>
        </button>
      }
    />
  );
}

export interface FormError {
  /** Id del campo con el problema, para enlazar el mensaje. */
  fieldId: string;
  message: string;
}

/**
 * Resumen al inicio del formulario. Toma el foco cuando APARECE o cuando se vuelve a intentar enviar
 * (cambia `attempt`), nunca en cada render: si lo hiciera, cada tecla escrita para corregir un
 * error devolvería el foco al resumen.
 */
export function ErrorSummary({
  errors,
  attempt = 0,
}: Readonly<{
  errors: readonly FormError[];
  attempt?: number;
}>) {
  const ref = useRef<HTMLDivElement>(null);
  const hasErrors = errors.length > 0;
  useEffect(() => {
    if (hasErrors) ref.current?.focus();
  }, [attempt, hasErrors]);
  if (errors.length === 0) return null;
  return (
    <div
      ref={ref}
      className="resumen-errores"
      tabIndex={-1}
      aria-labelledby="resumen-errores-titulo"
    >
      <h2 id="resumen-errores-titulo">
        {errors.length === 1
          ? 'Hay 1 error que corregir'
          : `Hay ${errors.length} errores que corregir`}
      </h2>
      <ul>
        {errors.map((error) => (
          <li key={error.fieldId}>
            <a href={`#${error.fieldId}`}>{error.message}</a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Button({
  children,
  variant = 'primary',
  type = 'button',
  busy = false,
  busyLabel = 'Enviando…',
  block = false,
  onClick,
}: Readonly<{
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'danger';
  type?: 'button' | 'submit';
  /** Enviando: se anuncia y no admite un segundo envío. */
  busy?: boolean;
  busyLabel?: string;
  block?: boolean;
  onClick?: () => void;
}>) {
  const variantClass =
    variant === 'secondary' ? 'boton-secundario' : variant === 'danger' ? 'boton-peligro' : '';
  const className = ['boton', variantClass, block ? 'boton-bloque' : ''].filter(Boolean).join(' ');
  return (
    <button
      type={type}
      className={className}
      aria-disabled={busy || undefined}
      disabled={busy}
      {...(onClick ? { onClick } : {})}
    >
      {busy ? busyLabel : children}
    </button>
  );
}

/** Confirmación, aviso o fallo general. Nunca desaparece sola: sin límites de tiempo (WCAG 2.2.3). */
export function StatusMessage({
  kind,
  children,
}: Readonly<{ kind: 'ok' | 'error' | 'warning'; children: ReactNode }>) {
  if (kind === 'error')
    return (
      <div className="estado estado-error" role="alert">
        <span aria-hidden="true">⚠ </span>
        {children}
      </div>
    );
  if (kind === 'warning')
    return (
      <div className="estado estado-aviso" role="note">
        <span aria-hidden="true">⚠ </span>
        {children}
      </div>
    );
  // <output> tiene el rol «status» de forma nativa (anuncia el cambio sin interrumpir).
  return (
    <output className="estado">
      <span aria-hidden="true">✓ </span>
      {children}
    </output>
  );
}

/** Insignia de estado con texto claro (nunca depende solo del color). */
export function Badge({
  tone = 'neutral',
  children,
}: Readonly<{
  tone?: 'ok' | 'warning' | 'error' | 'neutral';
  children: ReactNode;
}>) {
  const toneClass =
    tone === 'ok'
      ? 'insignia-exito'
      : tone === 'warning'
        ? 'insignia-aviso'
        : tone === 'error'
          ? 'insignia-error'
          : '';
  return <span className={['insignia', toneClass].filter(Boolean).join(' ')}>{children}</span>;
}

export interface NavItem {
  href: string;
  label: string;
  current?: boolean;
  cta?: boolean;
  /** Icono decorativo delante del texto (el texto sigue siendo el nombre visible). */
  icono?: NombreIcono;
  /** Nombre accesible más completo que el texto visible, que debe contenerlo (WCAG 2.5.3). */
  ariaLabel?: string;
}

export interface SplitVisual {
  imageSrc: string;
  imageAlt: string;
  heading: string;
  body: string;
}

export function BrandMark() {
  return (
    <span className="cuenta-marca-icono" aria-hidden="true">
      <Isotipo tamano={40} variante="oscuro" />
    </span>
  );
}

export interface NavLinkProps {
  href: string;
  className?: string | undefined;
  'aria-current'?: 'page' | undefined;
  'aria-label'?: string | undefined;
  children?: ReactNode;
}

export type NavLinkComponent = ComponentType<NavLinkProps>;

const NavLinkContext = createContext<NavLinkComponent | undefined>(undefined);

/** Permite inyectar enlaces de enrutador cliente (p. ej. next/link) sin acoplar @cafeteria/ui. */
export function NavLinkProvider({
  LinkComponent,
  children,
}: Readonly<{ LinkComponent: NavLinkComponent; children: ReactNode }>) {
  return <NavLinkContext.Provider value={LinkComponent}>{children}</NavLinkContext.Provider>;
}

const RUTAS_NAV_SUPERIOR = new Set(['/', '/menu', '/carrito', '/cuenta', '/acceso', '/registro']);

export function SiteHeader({ nav }: Readonly<{ nav?: readonly NavItem[] }>) {
  const [abierto, setAbierto] = useState(false);
  const [gestionAbierta, setGestionAbierta] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);
  const botonGestion = useRef<HTMLButtonElement>(null);
  const Enlace = useContext(NavLinkContext) ?? 'a';

  const navSuperior = nav?.filter((item) => RUTAS_NAV_SUPERIOR.has(item.href)) ?? [];
  const navGestion = nav?.filter((item) => !RUTAS_NAV_SUPERIOR.has(item.href)) ?? [];

  const cerrarGestion = () => {
    setGestionAbierta(false);
    botonGestion.current?.focus();
  };

  return (
    <>
      <header
        className="cuenta-cabecera"
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !abierto) return;
          setAbierto(false);
          boton.current?.focus();
        }}
      >
        <div className="cuenta-cabecera-interior">
          <Enlace className="cuenta-marca" href="/">
            <BrandMark />
            <span>Café de tus ojos</span>
          </Enlace>
          {navSuperior.length > 0 ? (
            <>
              <button
                ref={boton}
                type="button"
                className="menu-boton"
                aria-expanded={abierto}
                aria-controls="navegacion-principal"
                onClick={() => setAbierto((previo) => !previo)}
              >
                <span className="menu-boton-rayas" aria-hidden="true" />
                {abierto ? 'Cerrar' : 'Secciones'}
              </button>
              <nav
                id="navegacion-principal"
                className={abierto ? 'cuenta-nav cuenta-nav-abierta' : 'cuenta-nav'}
                aria-label="Navegación principal"
              >
                {navSuperior.map((item) => (
                  <Enlace
                    key={item.href}
                    href={item.href}
                    className={item.cta ? 'nav-cta' : undefined}
                    aria-current={item.current ? 'page' : undefined}
                    aria-label={item.ariaLabel}
                  >
                    {item.icono ? <Icono nombre={item.icono} tamano={20} /> : null}
                    {item.label}
                  </Enlace>
                ))}
              </nav>
            </>
          ) : null}
        </div>
      </header>

      {navGestion.length > 0 ? (
        <>
          <button
            ref={botonGestion}
            type="button"
            className={
              gestionAbierta ? 'admin-dock-toggle admin-dock-toggle-oculto' : 'admin-dock-toggle'
            }
            aria-expanded={gestionAbierta}
            aria-controls="panel-gestion-flotante"
            onClick={() => setGestionAbierta(true)}
          >
            <span className="menu-boton-rayas" aria-hidden="true" />
            <span>Gestión</span>
          </button>

          {gestionAbierta ? (
            <div
              className="admin-sidebar-velo"
              aria-hidden="true"
              onClick={() => setGestionAbierta(false)}
            />
          ) : null}

          <aside
            id="panel-gestion-flotante"
            className={gestionAbierta ? 'admin-sidebar admin-sidebar-abierto' : 'admin-sidebar'}
            aria-label="Panel de gestión"
            onKeyDown={(event) => {
              if (event.key === 'Escape' && gestionAbierta) cerrarGestion();
            }}
          >
            <div className="admin-sidebar-cabecera">
              <p className="admin-sidebar-titulo">Gestión</p>
              <button
                type="button"
                className="admin-sidebar-cerrar"
                tabIndex={gestionAbierta ? undefined : -1}
                aria-label="Cerrar panel de gestión"
                onClick={cerrarGestion}
              >
                ✕
              </button>
            </div>
            <nav className="admin-sidebar-nav" aria-label="Navegación de administración">
              {navGestion.map((item) => (
                <Enlace
                  key={item.href}
                  href={item.href}
                  aria-current={item.current ? 'page' : undefined}
                  aria-label={item.ariaLabel}
                >
                  {item.icono ? <Icono nombre={item.icono} tamano={18} /> : null}
                  <span>{item.label}</span>
                </Enlace>
              ))}
            </nav>
          </aside>
        </>
      ) : null}
    </>
  );
}

export function SiteFooter() {
  const Enlace = useContext(NavLinkContext) ?? 'a';
  return (
    <footer className="cuenta-pie">
      <div className="cuenta-pie-interior">
        <div className="pie-marca">
          <p className="pie-nombre">
            <Isotipo tamano={44} variante="oscuro" />
            <span>Café de tus ojos</span>
          </p>
          <p>Carta digital y servicios en línea.</p>
        </div>
        <nav className="pie-enlaces" aria-label="Enlaces del pie">
          <Enlace href="/menu">Ver la carta</Enlace>
          <Enlace href="/registro">Crear una cuenta</Enlace>
          <Enlace href="/acceso">Entrar a mi cuenta</Enlace>
        </nav>
        <p className="cuenta-pie-credito">
          Fotografías de muestra (CC0) de Unsplash, vía Wikimedia Commons.
        </p>
      </div>
    </footer>
  );
}

/** Aviso de carga: el texto se anuncia; las barras son decorativas. */
export function Cargando({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className="carga-estado">
      <output>{children}</output>
      <div className="carga-barra" aria-hidden="true" />
      <div className="carga-barra carga-barra-corta" aria-hidden="true" />
    </div>
  );
}

/**
 * Marco común de las pantallas de cuenta, acceso, MFA y administración.
 * Con `split` muestra composición dividida (formulario + panel fotográfico) en escritorio y
 * formulario primero en móvil.
 */
export function AccountShell({
  title,
  intro,
  size = 'narrow',
  nav,
  headerAction,
  split,
  children,
}: Readonly<{
  title: string;
  intro?: string;
  size?: 'narrow' | 'medium' | 'wide';
  nav?: readonly NavItem[];
  headerAction?: ReactNode;
  split?: SplitVisual;
  children: ReactNode;
}>) {
  const frameClass =
    size === 'wide'
      ? 'cuenta-marco cuenta-marco-ancho'
      : size === 'medium'
        ? 'cuenta-marco cuenta-marco-medio'
        : 'cuenta-marco';

  const heading = headerAction ? (
    <div className="cuenta-encabezado">
      <div className="cuenta-encabezado-texto">
        <h1>{title}</h1>
        {intro ? <p className="cuenta-intro">{intro}</p> : null}
      </div>
      <div>{headerAction}</div>
    </div>
  ) : (
    <>
      <h1>{title}</h1>
      {intro ? <p className="cuenta-intro">{intro}</p> : null}
    </>
  );

  return (
    <div className="cuenta">
      <SiteHeader {...(nav ? { nav } : {})} />
      <div className="cuenta-cuerpo">
        {split ? (
          <div className="cuenta-split">
            <div className="cuenta-split-formulario">
              {heading}
              {children}
            </div>
            <aside className="cuenta-split-visual" aria-label="Ambiente de cafetería">
              <img src={split.imageSrc} alt={split.imageAlt} />
              <div className="cuenta-split-velo">
                <strong>{split.heading}</strong>
                <p>{split.body}</p>
              </div>
            </aside>
          </div>
        ) : (
          <div className={frameClass}>
            {heading}
            {children}
          </div>
        )}
      </div>
      <SiteFooter />
    </div>
  );
}

/**
 * Diálogo modal nativo (<dialog>). Usa showModal() para gestión nativa de foco, Esc y capa
 * superior; sin role="dialog" ni aria-modal redundantes.
 */
export function ConfirmDialog({
  open,
  title,
  titleId,
  intro,
  onClose,
  children,
}: Readonly<{
  open: boolean;
  title: string;
  titleId: string;
  intro?: string | undefined;
  onClose: () => void;
  children: ReactNode;
}>) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
      }
    } else if (dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="dialogo"
      aria-labelledby={titleId}
      onClose={() => {
        if (ref.current) ref.current.returnValue = '';
        onClose();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      {intro ? <p className="dialogo-intro">{intro}</p> : null}
      {children}
    </dialog>
  );
}
