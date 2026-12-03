'use client';

import type { FormEvent, ReactNode } from 'react';
import { Button, Checkbox, Field } from '@cafeteria/ui';
import type { TipoPromocion } from '../../../../../../packages/contracts/src/promociones.ts';
import type { MenuParaElegir } from './api-promociones.ts';
import { CAMPO, ETIQUETA_TIPO, type FormularioPromocion, type LineaCombo } from './formulario.ts';

// Formulario para crear o editar una promoción (Spec #5, T023; FR-001 a FR-007).
// AAA: cada control con etiqueta visible, ayudas y errores ligados con aria-describedby, grupos
// con <fieldset>/<legend>, objetivos ≥ 44 px y sin límite de tiempo.

type Errores = Readonly<Record<string, string>>;
type Cambiar = <K extends keyof FormularioPromocion>(
  clave: K,
  valor: FormularioPromocion[K],
) => void;

const TIPOS: readonly TipoPromocion[] = ['porcentaje', 'monto_fijo', 'nxm', 'combo'];

function MensajeError({ id, texto }: Readonly<{ id: string; texto: string | undefined }>) {
  if (!texto) return null;
  return (
    <p id={id} className="campo-error">
      <span aria-hidden="true">⚠ </span>
      <span className="solo-lectores">Error: </span>
      {texto}
    </p>
  );
}

/** Campo de fecha y hora local: el navegador ofrece su selector accesible nativo. */
function CampoFecha({
  clave,
  etiqueta,
  ayuda,
  valor,
  error,
  onCambio,
}: Readonly<{
  clave: 'inicio' | 'fin';
  etiqueta: string;
  ayuda: string;
  valor: string;
  error: string | undefined;
  onCambio: (valor: string) => void;
}>) {
  const id = CAMPO[clave] ?? clave;
  return (
    <div className="campo">
      <label htmlFor={id}>
        {etiqueta}
        <span className="campo-obligatorio"> (obligatorio)</span>
      </label>
      <p id={`${id}-ayuda`} className="campo-ayuda">
        {ayuda}
      </p>
      <MensajeError id={`${id}-error`} texto={error} />
      <input
        id={id}
        name={clave}
        type="datetime-local"
        required
        value={valor}
        aria-invalid={error ? true : undefined}
        aria-describedby={[`${id}-ayuda`, error ? `${id}-error` : ''].filter(Boolean).join(' ')}
        onChange={(e) => onCambio(e.target.value)}
      />
    </div>
  );
}

function campoTexto(
  f: FormularioPromocion,
  errores: Errores,
  cambiar: Cambiar,
  clave: 'nombre' | 'porcentaje' | 'monto' | 'lleva' | 'paga' | 'precioCombo' | 'etiqueta',
  props: { label: string; hint?: string; required?: boolean; maxLength?: number },
) {
  return (
    <Field
      id={CAMPO[clave] ?? clave}
      name={clave}
      label={props.label}
      {...(props.hint ? { hint: props.hint } : {})}
      {...(props.required ? { required: true } : {})}
      {...(props.maxLength ? { maxLength: props.maxLength } : {})}
      error={errores[clave]}
      value={f[clave]}
      onChange={(e) => cambiar(clave, e.target.value)}
    />
  );
}

function ValorPorTipo({
  f,
  errores,
  cambiar,
  menus,
}: Readonly<{
  f: FormularioPromocion;
  errores: Errores;
  cambiar: Cambiar;
  menus: readonly MenuParaElegir[];
}>) {
  if (f.tipo === 'porcentaje')
    return campoTexto(f, errores, cambiar, 'porcentaje', {
      label: 'Porcentaje de descuento',
      hint: 'Entre 1 y 100. Por ejemplo, 20 para un 20 %.',
      required: true,
    });
  if (f.tipo === 'monto_fijo')
    return campoTexto(f, errores, cambiar, 'monto', {
      label: 'Descuento por unidad en dólares',
      hint: 'Por ejemplo, 0,50. El precio nunca baja de cero.',
      required: true,
    });
  if (f.tipo === 'nxm')
    return (
      <div className="promo-fila-campos">
        {campoTexto(f, errores, cambiar, 'lleva', { label: 'Unidades que lleva', required: true })}
        {campoTexto(f, errores, cambiar, 'paga', { label: 'Unidades que paga', required: true })}
      </div>
    );
  return <EditorCombo f={f} errores={errores} cambiar={cambiar} menus={menus} />;
}

function EditorCombo({
  f,
  errores,
  cambiar,
  menus,
}: Readonly<{
  f: FormularioPromocion;
  errores: Errores;
  cambiar: Cambiar;
  menus: readonly MenuParaElegir[];
}>) {
  const productos = menus.flatMap((m) =>
    m.categorias.flatMap((c) => c.productos.map((p) => ({ ...p, menu: m.nombre }))),
  );
  const fijarLinea = (i: number, cambio: Partial<LineaCombo>) =>
    cambiar(
      'combo',
      f.combo.map((l, j) => (j === i ? { ...l, ...cambio } : l)),
    );
  return (
    <fieldset className="promo-grupo">
      <legend>Productos del combo</legend>
      <MensajeError id="promo-combo-error" texto={errores['combo']} />
      <ul className="promo-combo-lista">
        {f.combo.map((linea, i) => {
          const idProducto = `promo-combo-${String(i)}-producto`;
          const idCantidad = `promo-combo-${String(i)}-cantidad`;
          return (
            // El orden de las líneas lo decide quien edita; la posición es su identidad.
            <li key={`combo-${String(i)}`} className="promo-combo-linea">
              <div className="campo">
                <label htmlFor={idProducto}>Producto {i + 1}</label>
                <select
                  id={idProducto}
                  value={linea.productoId}
                  aria-describedby={errores['combo'] ? 'promo-combo-error' : undefined}
                  onChange={(e) => fijarLinea(i, { productoId: e.target.value })}
                >
                  <option value="">Elige un producto</option>
                  {productos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre} ({p.menu})
                    </option>
                  ))}
                </select>
              </div>
              <div className="campo promo-campo-corto">
                <label htmlFor={idCantidad}>Cantidad</label>
                <input
                  id={idCantidad}
                  inputMode="numeric"
                  value={linea.cantidad}
                  onChange={(e) => fijarLinea(i, { cantidad: e.target.value })}
                />
              </div>
              {f.combo.length > 1 && (
                <button
                  type="button"
                  className="boton boton-secundario"
                  aria-label={`Quitar el producto ${String(i + 1)} del combo`}
                  onClick={() =>
                    cambiar(
                      'combo',
                      f.combo.filter((_, j) => j !== i),
                    )
                  }
                >
                  Quitar
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="acciones">
        <button
          type="button"
          className="boton boton-secundario"
          onClick={() => cambiar('combo', [...f.combo, { productoId: '', cantidad: '1' }])}
        >
          Añadir otro producto
        </button>
      </p>
      {campoTexto(f, errores, cambiar, 'precioCombo', {
        label: 'Precio del combo en dólares',
        hint: 'Lo que paga el cliente por el combo completo, por ejemplo 4,50.',
        required: true,
      })}
    </fieldset>
  );
}

function alternar(lista: readonly string[], id: string, marcado: boolean): string[] {
  return marcado ? [...new Set([...lista, id])] : lista.filter((x) => x !== id);
}

function SelectorAlcance({
  f,
  errores,
  cambiar,
  menus,
}: Readonly<{
  f: FormularioPromocion;
  errores: Errores;
  cambiar: Cambiar;
  menus: readonly MenuParaElegir[];
}>) {
  const total = f.menuIds.length + f.categoriaIds.length + f.productoIds.length;
  return (
    <fieldset className="promo-grupo" id={CAMPO['alcance']} tabIndex={-1}>
      <legend>A qué se aplica</legend>
      <p id="promo-alcance-ayuda" className="campo-ayuda">
        Marca un menú entero, categorías o productos sueltos. Elegidos: {total}.
      </p>
      <MensajeError id="promo-alcance-error" texto={errores['alcance']} />
      {menus.length === 0 && (
        <p className="cuenta-intro">No hay menús en el catálogo. Crea uno en Catálogo primero.</p>
      )}
      {menus.map((menu) => (
        <details key={menu.id} className="promo-menu" open={menus.length === 1}>
          <summary>{menu.nombre}</summary>
          <Checkbox
            id={`promo-menu-${menu.id}`}
            name="menuIds"
            label={`Todo el menú ${menu.nombre}`}
            checked={f.menuIds.includes(menu.id)}
            onChange={(e) => cambiar('menuIds', alternar(f.menuIds, menu.id, e.target.checked))}
          />
          {menu.categorias.map((cat) => (
            <fieldset key={cat.id} className="promo-categoria">
              <legend className="solo-lectores">Categoría {cat.nombre}</legend>
              <Checkbox
                id={`promo-cat-${cat.id}`}
                name="categoriaIds"
                label={<strong>Toda la categoría {cat.nombre}</strong>}
                checked={f.categoriaIds.includes(cat.id)}
                onChange={(e) =>
                  cambiar('categoriaIds', alternar(f.categoriaIds, cat.id, e.target.checked))
                }
              />
              <div className="promo-productos">
                {cat.productos.map((p) => (
                  <Checkbox
                    key={p.id}
                    id={`promo-prod-${p.id}`}
                    name="productoIds"
                    label={p.nombre}
                    checked={f.productoIds.includes(p.id)}
                    onChange={(e) =>
                      cambiar('productoIds', alternar(f.productoIds, p.id, e.target.checked))
                    }
                  />
                ))}
              </div>
            </fieldset>
          ))}
        </details>
      ))}
    </fieldset>
  );
}

function Opcionales({
  f,
  errores,
  cambiar,
}: Readonly<{ f: FormularioPromocion; errores: Errores; cambiar: Cambiar }>) {
  const numero = (
    clave: 'prioridad' | 'montoMinimo' | 'cupon' | 'limiteUsos',
    label: string,
    hint: string,
  ) => (
    <Field
      id={CAMPO[clave] ?? clave}
      name={clave}
      label={label}
      hint={hint}
      error={errores[clave]}
      value={f[clave]}
      {...(clave === 'cupon' ? { autoCapitalize: 'characters' as const, maxLength: 32 } : {})}
      onChange={(e) => cambiar(clave, e.target.value)}
    />
  );
  return (
    <fieldset className="promo-grupo">
      <legend>Condiciones opcionales</legend>
      {campoTexto(f, errores, cambiar, 'etiqueta', {
        label: 'Festividad',
        hint: 'Se muestra al cliente, por ejemplo Navidad. Hasta 40 caracteres.',
        maxLength: 40,
      })}
      {numero(
        'prioridad',
        'Prioridad',
        'Si dos promociones compiten por el mismo producto, gana la de número más alto.',
      )}
      <Checkbox
        id="promo-acumulable"
        name="acumulable"
        label="Se puede acumular con otras promociones"
        checked={f.acumulable}
        onChange={(e) => cambiar('acumulable', e.target.checked)}
      />
      {numero('montoMinimo', 'Compra mínima en dólares', 'Déjalo vacío si no hay mínimo.')}
      {numero(
        'cupon',
        'Código de cupón',
        'Si lo escribes, la promoción solo se aplica con este código. De 4 a 32 letras o números.',
      )}
      {numero('limiteUsos', 'Usos máximos del cupón', 'Déjalo vacío para usos ilimitados.')}
    </fieldset>
  );
}

export function EditorPromocion({
  modo,
  formulario: f,
  errores,
  menus,
  enviando,
  cabecera,
  cambiar,
  onGuardar,
  onCancelar,
}: Readonly<{
  modo: 'crear' | 'editar';
  formulario: FormularioPromocion;
  errores: Errores;
  menus: readonly MenuParaElegir[];
  enviando: boolean;
  cabecera?: ReactNode;
  cambiar: Cambiar;
  onGuardar: () => void;
  onCancelar: () => void;
}>) {
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    onGuardar();
  };
  return (
    <form className="promo-editor" noValidate onSubmit={enviar}>
      {cabecera}
      {campoTexto(f, errores, cambiar, 'nombre', {
        label: 'Nombre',
        hint: 'Lo ve el cliente junto al descuento. Hasta 80 caracteres.',
        required: true,
        maxLength: 80,
      })}

      <fieldset className="promo-grupo">
        <legend>Tipo de descuento</legend>
        <div className="promo-tipos">
          {TIPOS.map((tipo) => (
            <div key={tipo} className="campo-casilla">
              <input
                id={`promo-tipo-${tipo}`}
                type="radio"
                name="tipo"
                value={tipo}
                checked={f.tipo === tipo}
                onChange={() => cambiar('tipo', tipo)}
              />
              <label htmlFor={`promo-tipo-${tipo}`}>{ETIQUETA_TIPO[tipo]}</label>
            </div>
          ))}
        </div>
      </fieldset>
      <ValorPorTipo f={f} errores={errores} cambiar={cambiar} menus={menus} />

      <fieldset className="promo-grupo">
        <legend>Cuándo está vigente</legend>
        <div className="promo-fila-campos">
          <CampoFecha
            clave="inicio"
            etiqueta="Empieza"
            ayuda="Hora de la cafetería."
            valor={f.inicio}
            error={errores['inicio']}
            onCambio={(v) => cambiar('inicio', v)}
          />
          <CampoFecha
            clave="fin"
            etiqueta="Termina"
            ayuda="Deja de aplicarse en este minuto exacto."
            valor={f.fin}
            error={errores['fin']}
            onCambio={(v) => cambiar('fin', v)}
          />
        </div>
      </fieldset>

      <SelectorAlcance f={f} errores={errores} cambiar={cambiar} menus={menus} />
      <Opcionales f={f} errores={errores} cambiar={cambiar} />

      <p className="acciones">
        <Button type="submit" busy={enviando} busyLabel="Guardando…">
          {modo === 'crear' ? 'Crear promoción' : 'Guardar cambios'}
        </Button>
        <Button variant="secondary" onClick={onCancelar}>
          Cancelar
        </Button>
      </p>
    </form>
  );
}
