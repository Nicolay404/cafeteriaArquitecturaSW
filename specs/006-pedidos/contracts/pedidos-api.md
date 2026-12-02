# Interfaces públicas de Pedidos (`modules/pedidos/index.ts`)

## `PedidosPorCliente` (para Clientes, Spec 2)

Implementa el puerto ya definido en `modules/clientes/ports.ts`:

```ts
listar(personaId: string): Promise<PedidoResumen[]>;   // más reciente primero
hayEnCurso(personaId: string): Promise<boolean>;      // algún pedido no final
```

Se construye con `cuentaDe(personaId)` de Clientes. Estados traducidos a
`ESTADOS_PEDIDO_VISIBLES`: `pendiente_pago|pagado → pendiente`, el resto igual.

## `PedidosParaPagos` (propuesta para Spec 7, COORD)

```ts
importeAPagar(orderId: string, cuentaId: string):
  Promise<{ amountCents: number; currency: 'USD' } | null>;  // null si no existe, no es suyo o no está pendiente_pago
```

Permite a Pagos dejar de confiar en el `amountCents` que envía el navegador.

## Operaciones para el worker

```ts
registrarPago(e: { eventId; orderId; paymentId; method; amountCents; confirmedAt }): Promise<void>;
cancelarCaducados(ahora: Date, lote: number): Promise<number>;
anonimizarCliente(e: { eventId; cuentaId }): Promise<void>;
```

Todas idempotentes por `eventId` o por estado.
