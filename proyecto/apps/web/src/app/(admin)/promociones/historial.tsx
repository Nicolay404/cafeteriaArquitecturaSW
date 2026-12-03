import type { CambioPromocionHttp } from '../../../../../../packages/contracts/src/promociones.ts';

// Historial de cambios de una promoción (FR-014): quién, cuándo y qué hizo. Es de solo lectura.

const TEXTO: Record<CambioPromocionHttp['accion'], string> = {
  crear: 'Creada',
  editar: 'Editada',
  pausar: 'Pausada',
  reanudar: 'Reanudada',
  archivar: 'Archivada',
};

const FORMATO = new Intl.DateTimeFormat('es-EC', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Guayaquil',
});

export function Historial({ cambios }: Readonly<{ cambios: readonly CambioPromocionHttp[] }>) {
  if (cambios.length === 0) return <p>Todavía no hay cambios registrados.</p>;
  return (
    <ol className="promo-historial">
      {[...cambios].reverse().map((c) => (
        <li key={c.id}>
          <strong>{TEXTO[c.accion]}</strong>{' '}
          <time dateTime={c.creadoEn}>{FORMATO.format(new Date(c.creadoEn))}</time>
          <span className="promo-historial-autor">
            por la cuenta <span className="promo-id">{c.actorId.slice(0, 8)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
