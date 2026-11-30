'use client';

import { Button } from '@cafeteria/ui';
import type { HorarioFranja } from '../../../../../../packages/contracts/src/catalogo.ts';

const DIAS_SEMANA = [
  { valor: 1, etiqueta: 'Lunes' },
  { valor: 2, etiqueta: 'Martes' },
  { valor: 3, etiqueta: 'Miércoles' },
  { valor: 4, etiqueta: 'Jueves' },
  { valor: 5, etiqueta: 'Viernes' },
  { valor: 6, etiqueta: 'Sábado' },
  { valor: 7, etiqueta: 'Domingo' },
] as const;

export function HorariosEditor({
  idPrefix,
  horarios,
  disabled = false,
  onChange,
}: Readonly<{
  idPrefix: string;
  horarios: readonly HorarioFranja[];
  disabled?: boolean;
  onChange: (next: HorarioFranja[]) => void;
}>) {
  function agregar() {
    onChange([...horarios, { diaSemana: 1, horaInicio: '07:00', horaFin: '11:00' }]);
  }

  function actualizar(indice: number, patch: Partial<HorarioFranja>) {
    onChange(horarios.map((h, i) => (i === indice ? { ...h, ...patch } : h)));
  }

  function quitar(indice: number) {
    onChange(horarios.filter((_, i) => i !== indice));
  }

  return (
    <fieldset>
      <legend>Horarios de disponibilidad (hora local)</legend>
      <p className="cuenta-intro">
        Si no agregas franjas, el menú estará disponible todo el día mientras esté publicado.
      </p>
      {horarios.map((franja, indice) => (
        <div key={`${idPrefix}-${indice}`} className="catalogo-fila-horario">
          <div className="campo">
            <label htmlFor={`${idPrefix}-dia-${indice}`}>Día</label>
            <select
              id={`${idPrefix}-dia-${indice}`}
              value={franja.diaSemana}
              disabled={disabled}
              onChange={(e) => actualizar(indice, { diaSemana: Number(e.target.value) })}
            >
              {DIAS_SEMANA.map((d) => (
                <option key={d.valor} value={d.valor}>
                  {d.etiqueta}
                </option>
              ))}
            </select>
          </div>
          <div className="campo">
            <label htmlFor={`${idPrefix}-inicio-${indice}`}>Desde</label>
            <input
              id={`${idPrefix}-inicio-${indice}`}
              type="time"
              value={franja.horaInicio}
              disabled={disabled}
              onChange={(e) => actualizar(indice, { horaInicio: e.target.value })}
            />
          </div>
          <div className="campo">
            <label htmlFor={`${idPrefix}-fin-${indice}`}>Hasta</label>
            <input
              id={`${idPrefix}-fin-${indice}`}
              type="time"
              value={franja.horaFin}
              disabled={disabled}
              onChange={(e) => actualizar(indice, { horaFin: e.target.value })}
            />
          </div>
          <Button type="button" variant="secondary" busy={disabled} onClick={() => quitar(indice)}>
            Quitar horario
          </Button>
        </div>
      ))}
      <Button type="button" variant="secondary" busy={disabled} onClick={agregar}>
        Añadir horario
      </Button>
    </fieldset>
  );
}
