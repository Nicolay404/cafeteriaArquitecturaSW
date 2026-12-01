import type { Metadata } from 'next';
import { FormularioRecuperar } from './formulario.tsx';

export const metadata: Metadata = { title: 'Recuperar contraseña · Café de tus ojos' };

export default function Recuperar() {
  return <FormularioRecuperar />;
}
