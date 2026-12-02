# Contrato: `CarritoApi` (interfaz pública del módulo Carrito)

Consumidor: Pedidos (spec 006). Se importa solo desde `apps/api/src/modules/carrito/index.ts`.
Estado: **implementado** en `feature/spec-4` (T017); se puede usar cuando el PR del spec 4 se
integre en `main`.

```ts
export interface LineaPedida {
  productoId: string;
  cantidad: number;
}

export interface CarritoParaConfirmar {
  clienteId: string;
  version: number;
  lineas: readonly LineaPedida[];
  codigoCupon?: string;
  confirmable: boolean;
  avisos: readonly AvisoCarrito[]; // los que bloquean explican por qué no se puede confirmar
}

export interface CarritoApi {
  /** Estado actual para confirmar. Pedidos recalcula precios y disponibilidad por su cuenta. */
  paraConfirmar(clienteId: string): Promise<CarritoParaConfirmar>;
  /**
   * Vacía el carrito tras crear el pedido y quita el cupón; lo vaciado no se puede deshacer.
   * Con `pedidas` solo descuenta esas cantidades y conserva lo que el cliente añadió mientras
   * tanto; sin ellas quita todo. Idempotente por `pedidoId` (recuerda los 10 últimos).
   */
  vaciarTrasPedido(
    clienteId: string,
    pedidoId: string,
    pedidas?: readonly LineaPedida[],
  ): Promise<void>;
}
```

`CarritoService` implementa `CarritoApi`.

## Garantías

- `clienteId` es el `cuentaId` de la sesión de Identidad.
- `paraConfirmar` no modifica el carrito.
- `vaciarTrasPedido` repetido con el mismo `pedidoId` no tiene efecto adicional. Si otro
  dispositivo cambió el carrito a la vez, relee y reintenta (hasta 3 veces).
- El carrito no reserva existencias: las reserva Pedidos al confirmar (supuesto del spec).

## Uso desde Pedidos

El puerto `CarritoParaPedidos` de Pedidos (`feature/spec-6`) se cubre con un adaptador fino:
`revision` = `version`, `cupon` = `codigoCupon ?? null`, `lineas` igual, y
`vaciarTrasPedido(cuentaId, pedidoId)` se delega tal cual. Si se pasan también las líneas del
pedido, no se borra lo que el cliente añadió mientras confirmaba.
