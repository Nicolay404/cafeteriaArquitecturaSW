CREATE SCHEMA IF NOT EXISTS customers;

-- Spec #2, US3 — el correo nuevo se guarda cifrado hasta que su dueño lo confirme; mientras tanto
-- sigue vigente el anterior. Expansiva: columna opcional que la versión anterior ignora.
ALTER TABLE customers.persona ADD COLUMN correo_pendiente_cifrado text;
