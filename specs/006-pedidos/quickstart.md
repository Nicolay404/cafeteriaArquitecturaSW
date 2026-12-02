# Quickstart: Pedidos

Todo local con Docker (`alcance-local.md`). Comandos desde `proyecto/`.

## Pruebas

```bash
node --experimental-vm-modules node_modules/jest/bin/jest.js --config tests/unit/jest.config.ts pedidos   # dominio y servicios
pnpm test:integration -- pedidos                      # Postgres, Redis y RabbitMQ reales
pnpm exec vitest run apps/web/src/app/(tienda)/pedido   # pantallas
pnpm test:e2e -- compra                               # menú → carrito → pago → pedido
```

## Validación manual

1. `pnpm db:migrate` aplica `050_orders.sql`.
2. Con el flag `pedidos-habilitado` encendido, inicia sesión como cliente, agrega productos y pulsa
   **Confirmar pedido**: aparece el número y el código de retiro; el carrito queda vacío.
3. Pulsa confirmar dos veces seguidas o recarga a mitad: sigue habiendo un solo pedido
   (`SELECT count(*) FROM orders.orders`).
4. Agota un producto en Catálogo y confirma: el pedido no se crea, se indica el producto y el
   carrito se conserva.
5. Paga (Spec 7). En otra ventana, como personal, el pedido aparece en la cola en < 5 s; avánzalo a
   *en preparación* y *listo*: el cliente lo ve sin recargar y el lector de pantalla lo anuncia.
6. Marca *entregado* con el código de retiro; con un código erróneo se indica cuántos intentos
   quedan.
7. Cambia el mismo pedido desde dos ventanas: la segunda recibe el estado actual.
8. Deja un pedido sin pagar con `PEDIDOS_PLAZO_PAGO_MIN=1`: se cancela solo.

## Carga

Escenario k6 de Spec 1 con 1 000 confirmaciones/min y claves repetidas: 0 perdidos, 0 duplicados,
p95 < 1 s.
