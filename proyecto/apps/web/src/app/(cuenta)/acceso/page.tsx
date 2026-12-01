import type { Metadata } from 'next';
import { FormularioAcceso } from './formulario.tsx';

export const metadata: Metadata = { title: 'Iniciar sesión · Café de tus ojos' };

export default function Acceso() {
  return <FormularioAcceso />;
}
