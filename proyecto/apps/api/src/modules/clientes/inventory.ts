import type { DatoPersonal } from '../../../../../packages/contracts/src/clientes.js';

// FR-012 (constitución III): qué se guarda de cada persona, para qué y hasta cuándo. Es el mismo
// inventario de specs/002-identidad-clientes/data-model.md; los plazos marcados «por confirmar»
// siguen pendientes de decisión del equipo.

export const INVENTARIO: readonly DatoPersonal[] = [
  {
    dato: 'Nombre',
    finalidad: 'Identificarte y personalizar el servicio',
    base: 'Ejecución del contrato',
    retencion: 'Hasta que elimines tu cuenta',
  },
  {
    dato: 'Correo',
    finalidad: 'Acceso, confirmación y avisos de seguridad y de tus pedidos',
    base: 'Ejecución del contrato',
    retencion: 'Hasta que elimines tu cuenta',
  },
  {
    dato: 'Teléfono (opcional)',
    finalidad: 'Contactarte por un pedido',
    base: 'Tu consentimiento',
    retencion: 'Hasta que lo borres o elimines tu cuenta',
  },
  {
    dato: 'Preferencias (opcional)',
    finalidad: 'Personalizar tu experiencia',
    base: 'Tu consentimiento',
    retencion: 'Hasta que las borres o elimines tu cuenta',
  },
  {
    dato: 'Consentimientos',
    finalidad: 'Probar qué aceptaste y cuándo',
    base: 'Obligación legal',
    retencion: 'Hasta que elimines tu cuenta',
  },
  {
    dato: 'Contraseña (solo su huella) y segundo factor',
    finalidad: 'Comprobar que eres tú',
    base: 'Ejecución del contrato',
    retencion: 'Hasta que elimines tu cuenta',
  },
  {
    dato: 'Eventos de seguridad (dirección de red recortada y navegador)',
    finalidad: 'Detectar abusos y auditar',
    base: 'Interés legítimo',
    retencion: '12 meses (por confirmar)',
  },
  {
    dato: 'Solicitudes sobre tus datos',
    finalidad: 'Probar que se cumplieron los plazos',
    base: 'Obligación legal',
    retencion: 'El plazo que exija la ley (por confirmar)',
  },
];
