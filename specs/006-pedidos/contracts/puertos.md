# Puertos que Pedidos necesita (`pedidos/aplicacion/puertos.ts`)

Pedidos define estos puertos y los adaptadores llaman a la interfaz pública del otro módulo. Las
pruebas unitarias usan dobles en memoria.

```ts
interface CarritoParaPedidos {          // Spec 4: CarritoApi (T017 de ese spec)
  paraConfirmar(cuentaId: string): Promise<{
    revision: number; cupon: string | null;
    lineas: { productoId: string; cantidad: number }[];
  }>;
  vaciarTrasPedido(cuentaId: string, pedidoId: string): Promise<void>; // idempotente
}

interface CotizadorParaPedidos {        // Spec 5: crearPromociones().cotizador.cotizar
  cotizar(s: { lineas: { productoId; cantidad; precioUnitarioCentavos; categoriaIds; menuIds }[];
               cupon: string | null; sujeto: string }): Promise<Cotizacion>;
}

interface UsosCuponParaPedidos {        // Spec 5: crearPromociones().usos
  registrar(pedidoId: string, sujeto: string, promocionIds: string[]): Promise<'ok' | 'agotado'>;
  liberar(pedidoId: string): Promise<void>;
}

interface CatalogoParaPedidos {         // Spec 3: ConsultaCatalogo + DescuentoExistencias
  productosVigentes(ids: string[]): Promise<Map<string, {
    nombre: string; precioCentavos: number; disponible: boolean;
    categoriaIds: string[]; menuIds: string[]; menuVersion: number;
  }>>;
  descontar(items: { productoId: string; cantidad: number }[], pedidoId: string):
    Promise<{ ok: true } | { ok: false; faltantes: { productoId: string; disponibles: number }[] }>;
}
```

Faltante en Catálogo (**COORD**): `devolverPorCancelacion(pedidoId)` idempotente, o consumir
`pedido.cancelado`.
