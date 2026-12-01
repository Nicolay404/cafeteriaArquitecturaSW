import type { Metadata } from 'next';
import { FormularioRegistro } from './formulario.tsx';

export const metadata: Metadata = { title: 'Crear cuenta · Café de tus ojos' };

export default function Registro() {
  return <FormularioRegistro />;
}
