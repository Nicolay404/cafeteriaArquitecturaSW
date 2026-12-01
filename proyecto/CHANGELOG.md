# Changelog

## [0.7.1](https://github.com/Nicolay404/cafeteriaArquitecturaSW/compare/v0.7.0...v0.7.1) (2026-12-01)


### Bug Fixes

* **pagos:** proteger rutas con sesion real y registrar modulo en app ([9b8be41](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/9b8be41882312683d9128cce770e6be18f82c88d))

## [0.7.0](https://github.com/Nicolay404/cafeteriaArquitecturaSW/compare/v0.6.0...v0.7.0) (2026-12-01)


### Features

* **clientes:** ordenar mi cuenta en tarjetas según el rol ([b51011e](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/b51011e22f6c2343e3b4b77da0012fc4cb06ab15))
* **identidad:** usar el nombre Café de tus ojos en cuentas y correos ([2803d77](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/2803d77794f64256aa246ec9fa83bdc0e3e09ce3))
* **reportes:** implementar administracion, reportes analiticos, auditoria inmutable y pruebas ([23fc592](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/23fc592af57f1d90d0579a8896746f2174b870a9))
* **web:** crear la página no encontrada en español ([0922e57](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/0922e57eeba3bea4e9b78f9f384a7604e92d48ec))
* **web:** rediseñar el sitio como Café de tus ojos ([2a744b5](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/2a744b5c499338a5f9b0a51a288c066886574923))


### Bug Fixes

* **clientes:** volver a los pedidos tras iniciar sesión ([555de68](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/555de6863a699b9c17038671fb8cc6cdd9fe8f5a))

## [0.6.0](https://github.com/Nicolay404/cafeteriaArquitecturaSW/compare/v0.5.0...v0.6.0) (2026-11-30)


### Features

* **pagos:** implementar metodos de pago, contratos, migraciones y pruebas ([d63ac45](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/d63ac4597cc2a1b2f344a9c53cde737f778ffea8))

## [0.5.0](https://github.com/Nicolay404/cafeteriaArquitecturaSW/compare/v0.4.0...v0.5.0) (2026-11-30)


### Features

* **promociones:** aritmética exacta de centavos y regla única de redondeo ([d4ae709](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/d4ae709e4f9062ffaa1199c5673d527247422343))
* **promociones:** caché Redis de promociones vigentes con invalidación ([911ed3e](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/911ed3ee01df700f42bb5143b0c002a0ef36edff))
* **promociones:** calcular descuentos de monto fijo, NxM y combo ([5692fca](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/5692fcaccef1d9bcc9e4c7a226763d848115e1a7))
* **promociones:** crear el esquema promotions en la migración 040 ([574feb1](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/574feb10094def0e08fd99e94a11906fc46e0f4e))
* **promociones:** exponer el caso de uso cotizar en la API pública del módulo ([7978c18](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/7978c181d5fc84dbba19efd9adbfd7375d84ee65))
* **promociones:** informar el estado del cupón en la cotización ([bb68a10](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/bb68a10f80b1ac64d16e9517c95867bc14a652df))
* **promociones:** limitar los intentos fallidos de cupón por sujeto ([2af4bd7](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/2af4bd7924cc890933668d2239659c2dede792ae))
* **promociones:** motor de precios determinista con descuentos porcentuales ([07deabb](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/07deabb7b8cdf5b653385d012273d73f5e64ebab))
* **promociones:** repositorio de promociones sobre Postgres ([eb0a0c2](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/eb0a0c2b5ac008982298a21a2c7d76a34336c4f7))
* **promociones:** tipos del dominio y del contrato PromocionesApi ([d8dccc0](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/d8dccc00259353f5dc03b239865024a1e1977771))
* **promociones:** validar promociones y sus transiciones de estado ([6d30f54](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/6d30f54f8d1ebc26c0835566519cff3f41b9bb54))
* **promociones:** ventana de vigencia [inicio, fin) y hora local de la cafetería ([903858c](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/903858c96cc4eb39073cf9b59bb53e3ec356c834))


### Bug Fixes

* **promociones:** NxM y combo consumen todas las unidades de su grupo ([6bb7ace](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/6bb7aceb7c661fcec9532dd4f4478eb8d785f946))

## [0.4.0](https://github.com/Nicolay404/cafeteriaArquitecturaSW/compare/v0.3.0...v0.4.0) (2026-11-30)


### Features

* **catalogo:** administrar borradores, imagenes, previsualizacion y publicacion ([4901474](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/4901474c51507298f5b99e2c814c5ce301f8c2af))
* **catalogo:** crear migracion expansiva 020_catalog del esquema catalog ([9f502bf](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/9f502bfdc424f138bf20b09d97d565b6534dd537))
* **catalogo:** exponer consulta publica del menu e imagenes seguras ([1d38c8e](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/1d38c8ed9fe9e3c0cbf227509ab46c0c7d198ef8))
* **catalogo:** gestionar disponibilidad del dia, existencias y puerto DescuentoExistencias ([6c4f2d0](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/6c4f2d0a0b08b5cb5283e6ed85bb67ccdcfacbe5))
* **catalogo:** implementar cache Redis versionada con degradacion segura ([0a4e1c5](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/0a4e1c5424aebd2e9e9437185d1004e375858f11))
* **catalogo:** implementar logica pura de horarios, imagenes y versiones ([d2f2053](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/d2f2053d9527d69a07dd7a57eb22f76999b72eaf))
* **catalogo:** registrar flag catalogo-habilitado y zona horaria CAFE_TIMEZONE ([2e45c94](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/2e45c948a9d935a7719e39db31c598e9960878d1))
* **contratos:** definir esquemas y tipos del catalogo ([bd8a86b](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/bd8a86b2c82a1af38668826ffef36f6ef23a15ad))
* **web:** agregar navegacion completa de specs 1, 2 y 3 en portada y barras ([ff3df23](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/ff3df23c5c207042256599f4c7c11158896797da))
* **web:** construir panel de administracion del catalogo y pruebas US2 ([4fa6545](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/4fa65454f2bfb767e80492249bd3fb410b9b9fd2))
* **web:** construir pantalla de disponibilidad del personal y pruebas US4 ([1b2a908](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/1b2a9080aee2c82acf88b3ea1894dd5a275376f4))
* **web:** construir puente publico y vista accesible del menu ([67e9cf9](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/67e9cf9fa265f64ef52b62b96643ed8b98f50c54))
* **web:** disenar carta editorial en dos columnas con busqueda y tarjetas ([4bb3eb6](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/4bb3eb610a19686a80c05303c7236124c4dab8c5))


### Bug Fixes

* **catalogo:** conservar estado agotado al restaurar versiones previas ([77bf720](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/77bf7207d72d655b68fe6aeacff21c8dfd82a47e))
* **catalogo:** ordenar alergenos con un comparador explicito ([85426be](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/85426be61b2a27c79a5d4f44c798f02eb217b023))
* **catalogo:** separar estado operativo, concurrencia e idempotencia ([f856057](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/f85605773a386508454939059635d769e25a218c))
* **ui:** restaurar estilos de portada en ui.css y agregar prueba de regresion ([8642f57](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/8642f57121e8ee6247a2b69b099a58c57b3299e9))
* **web:** completar edicion de catalogo, horarios, vista previa y errores ([b68773a](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/b68773ae6999ce7dd18b51d9d67a749e6aedea96))
* **web:** corregir ids de categorias, filtros y tarjeta compartida ([cc1c0f1](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/cc1c0f19a457fef225f22890525deae3d05254a4))
* **web:** simplificar la expresion que recorta guiones del id de categoria ([1250b5e](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/1250b5ea6811f8c0038febd8bc6d4fa30452f536))
* **web:** unificar navegacion por rol, portada, menu vacio y enlaces 44px ([d365ae9](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/d365ae91b765d1d101d0fad22d0fe41e97004b91))

## [0.3.0](https://github.com/Nicolay404/cafeteriaArquitecturaSW/compare/v0.2.0...v0.3.0) (2026-11-29)


### Features

* **clientes:** consultar, descargar y eliminar los datos personales (US4) ([7def694](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/7def694384bcd0fff83c75de3c939bf3f4ac14dc))
* **clientes:** preparar el correo pendiente y los eventos de cambio de credenciales ([773e661](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/773e661d02df83b597a2e4accf7d520144405acd))
* **clientes:** ver y editar el perfil, cambiar correo y contraseña y ver el historial ([c13ff1f](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/c13ff1f396737a3bc5c404832bebbc997fd89446))
* **contratos:** describir el inventario, los consentimientos, la copia y la eliminación ([833862f](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/833862f9da9344b46bf0daed851e19815521a480))
* **contratos:** describir el perfil y el historial del cliente ([6d0e36a](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/6d0e36ab44a1e53a5255a2ad7ce3d2a7992769d4))
* **contratos:** describir las respuestas del segundo factor y del personal ([1d15be2](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/1d15be207f9ecff4504376b677ad6c33bd2db407))
* **identidad:** añadir TOTP, códigos de recuperación y sus contratos ([bf9a38c](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/bf9a38c98b68c5c966a2dbe5977751834a78624c))
* **identidad:** configurar y verificar el segundo factor y administrar el personal ([4d361fc](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/4d361fcc73ab4f45c524adda56bc40224e34ff60))
* **identidad:** crear el primer administrador local desde variables de entorno ([b1eb3a4](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/b1eb3a46a9c649a83f2e23cf672e172f35adf14d))
* **ui:** aplicar la dirección visual aprobada con fuente autoalojada y nuevos componentes ([38c56a8](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/38c56a802d1bbdb48e934474a18d627da37cf75f))
* **ui:** sistema visual con cabecera, pie, panel fotográfico e iconos compartidos ([5a7f79f](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/5a7f79fa1d9b996ee042954410561c5b4332b53a))
* **web:** conectar el perfil, el historial y la privacidad por el puente ([a1e9e50](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/a1e9e506b8e98e0b72062fede5a3e1abd87bfd4a))
* **web:** conectar el segundo factor, la invitación y el personal por el puente ([8746aa5](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/8746aa58eb2f165659407badb033839ae6d90f63))
* **web:** configurar y verificar el segundo factor, aceptar invitaciones y administrar el personal ([adb4dac](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/adb4dac05c9358ce04f07a6daf0f300a3e1c9a85))
* **web:** enlazar las pantallas de cuenta y evitar la autocorrección en correos ([da51ce5](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/da51ce5e896ce089dea225c2ad9c7cbc0a8f1a81))
* **web:** pantallas de perfil, pedidos y privacidad del cliente ([8e98e98](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/8e98e987a72f1fa742043120750be1c3ccefa028))
* **web:** portada con fotografías, accesos a la cuenta y hero animado ([49c5b35](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/49c5b35832128ab1d8d5aea83331552d024c0bad))
* **web:** rediseñar las pantallas de cuenta, segundo factor y personal ([c2a9a31](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/c2a9a31564be4035f265c1d56d79e9f36348e9eb))


### Bug Fixes

* **config:** tratar fotografías y fuentes como binarios y restaurar sus bytes ([22277b1](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/22277b1bbc80b4beb3ce6a3ad739e1a6e190896e))
* **identidad:** que el comando del primer administrador arranque como proceso ([37c0a30](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/37c0a3000bf8aa2c56c957846037eee8576ed5b7))
* **ui:** que los títulos ocultos de las tablas no desborden la pantalla pequeña ([b832f04](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/b832f04dd0c5cefa4bb4981c6b9c7b516658652a))
* **web:** dar un nombre propio a cada tabla de la pantalla de privacidad ([7935464](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/793546438a92858a694281fd9323663e76dfc9c0))
* **web:** que una carga repetida del perfil no borre lo escrito ([b881a94](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/b881a94444938e6535c357fe616ec7cd4667e13b))

## [0.2.0](https://github.com/Nicolay404/cafeteriaArquitecturaSW/compare/v0.1.0...v0.2.0) (2026-11-28)


### Features

* **contratos:** definir los contratos de telemetría de la entrega sin datos personales de más ([b67e71b](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/b67e71b8cdd10f826ac7daba29bc957819d9b088))
* **metricas:** calcular las métricas del equipo sin ceros inventados ni ranking ([af27385](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/af273859956b43c644fa001cd589e3bc80808692))
* **metricas:** ejecutar una pasada de telemetría local con datos de despliegue o sintéticos ([a6eb407](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/a6eb40737ec39568af10cbc587644bcd534a6660))
* **metricas:** eliminar el identificador de una persona conservando los hechos ([d8315de](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/d8315de323f35c0da939117c7516925ee2fd3286))
* **metricas:** exportar por OTLP con reintentos y el detalle individual separado ([bd5a1fe](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/bd5a1fe88e1ecd9f6edda4293f184de01563df1f))
* **metricas:** guardar eventos y cursores de entrega de forma durable y sin duplicados ([ddf4b25](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/ddf4b258e2474194b64944ae925f05271b60f71b))
* **metricas:** medir la primera revisión y publicar el número de muestras de cada medidor ([e15d3e5](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/e15d3e5cd9f4220f84353ef2943c6386be1bdc35))
* **metricas:** recoger GitHub, Actions, Sonar y despliegues sin datos personales por defecto ([7c37372](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/7c373727cfa5a7e6a0e6da97b8b0fa31eb6fc8a9))
* **observabilidad:** montar Grafana local con colector, Loki, Prometheus, paneles y alertas ([dcdfde9](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/dcdfde9b9c5a56f3f26b6672e1b8d90bf6d325ff))
* **observabilidad:** restringir el aporte individual a su organización y verificar el acceso ([d91f413](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/d91f4132f7ac730cb0aa4eb4da6f8893e9627986))
* **release:** automatizar el staging local con smoke por versión ([338c424](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/338c424a57184e350f3b92010ebfe8f89aad065d))


### Bug Fixes

* **calidad:** probar el verificador de Grafana y ordenar las reglas con comparador ([598d21f](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/598d21fb78d1b079d49d8cda189c86574e4efdce))
* **ci:** validar los mensajes con la versión de pnpm del proyecto ([935fa22](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/935fa2236659e155d10b19aba86c814fe6e9b918))
* **infra:** permitir mover el puerto de la consola de RabbitMQ ([17fd7ee](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/17fd7ee0df4aa68801087c8c022869c6bcc40f63))
* **metricas:** que los datos de ensayo no muevan el cursor de las fuentes reales ([f83e0de](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/f83e0de7810ddb2669dd684e552ac69dd5529dba))
* **release:** usar un alcance permitido en el commit de versión ([e51376f](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/e51376ffc23d5d6de878f51165f232f56447a149))
* **seguridad:** fijar la dirección del Grafana local al enviar la contraseña de administrador ([c4d9aa2](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/c4d9aa2c3986fbfb04069025a2fb821d20b4146b))

## 0.1.0 (2026-11-18)


### Features

* **calidad:** agregar la puerta de calidad con los umbrales de la constitución ([a2fe51a](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/a2fe51a18a89aa24dbc270b0ce6f3c104f6835ae))
* **ci:** armar el candidato desde un checkout limpio del commit ([1ce2320](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/1ce232036819cb48d0d608244791f03b97ecd6ae))
* **ci:** detectar los fallos intermitentes comparando los intentos de un run ([7ba3151](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/7ba31517b1247abb94289644d8e0423e7fcd6874))
* **ci:** validar commits con commitlint y hooks de Husky ([71d8266](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/71d8266f50bd79ba991178424833c59067922f32))
* **ci:** verificar cada commit del PR por separado ([fe6ebcf](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/fe6ebcf0c08b17fd4dbb00e3c83ffad57f23c15a))
* **ci:** verificar que el revert de un commit deja un estado desplegable ([81d9a13](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/81d9a134cd477b178f98c28540e86890603b48a5))
* **clientes:** cifrar la PII por columna con AES-256-GCM e índice ciego del correo ([0fdccc2](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/0fdccc2f4c7daa48624e38ef1b480b949b8364cd))
* **clientes:** exponer los puertos ContactoDeCuenta y PedidosPorCliente con su doble de pruebas ([9d44b15](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/9d44b15f443abca533e52cf0b7cacf9ffe257e2c))
* **clientes:** guardar la persona con PII cifrada y compartir el contrato de base de datos ([e146d1f](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/e146d1f95470cdba9e3a7695a429498a61aa3da5))
* **contratos:** agregar el candidato y el entorno con identidad por contenido ([7df1abb](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/7df1abb7281a261cae0ee51cb02e7af47c54b64a))
* **identidad:** crear los esquemas identity y customers con PII cifrada y eventos inmutables ([d51f074](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/d51f0748b2633ee5ce685f19471bb807b3f34edc))
* **identidad:** decidir el acceso por rol, MFA y reautenticación y registrar eventos ([ddaa16c](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/ddaa16ccf5126469fee9d54f44dddec032d19d6c))
* **identidad:** definir los esquemas compartidos del contrato de identidad y clientes ([0d25204](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/0d25204b417a0da9627093d55c5ba076b5cae67d))
* **identidad:** emitir y canjear enlaces de un solo uso con hash y canje atómico ([543abe7](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/543abe790e43661f62dc49fae84c53885707f866))
* **identidad:** exigir las claves de PII y de sesión en la configuración de la API ([7701ee3](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/7701ee3971c37e5504cf53db913c19084b0d020a))
* **identidad:** guardar sesiones opacas en Redis con caducidad y corte por cuenta ([0cef417](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/0cef417910eeca3fb6153f35533408e0b5034f02))
* **identidad:** leer la IP del visitante de X-Forwarded-For solo desde la red privada ([362f517](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/362f51794936ba6bc023b839c65a3db79a475b54))
* **identidad:** limitar intentos con ventana deslizante atómica en Redis ([c4983cc](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/c4983cc8945b7b4a3b1fcc78c01b78ef4d74686c))
* **identidad:** negar toda función a una sesión con el segundo factor pendiente ([fdfb64a](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/fdfb64a1c3113e2cab0534ad66de3b0a10465887))
* **identidad:** registrar el flag identidad-habilitada apagado por defecto ([7714f28](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/7714f280b1f1bc029d8cb1fed2bc86eed3e1a412))
* **identidad:** registrar, confirmar, iniciar sesión y recuperar la contraseña por HTTP ([ca5f428](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/ca5f42867dcacef0c2cf3e7f8c439d75f2f45466))
* **identidad:** validar contraseñas por longitud, patrones comunes, datos propios y brechas ([fbe06f6](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/fbe06f659ccb9d436d71c5ac3d8cd7958166d76f))
* **notificaciones:** enviar correos por un puerto con adaptador SMTP y plantillas sin secretos ([c2d5663](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/c2d56638d9884984704d64daceb90e21e397bc06))
* **plataforma:** agregar el runner de migraciones expandir y contraer ([eb2e35f](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/eb2e35f415eef9c5e3167de196ac403eb68e22d4))
* **plataforma:** agregar flags técnicos en Redis con escritura solo local ([8926d63](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/8926d63a2aee3d5b55e1452392a8d1e311f3ed57))
* **plataforma:** agregar inicio básico y proxy de salud runtime ([168a6d0](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/168a6d0b7b4ddc354c64f54bbd8e5d22258c289a))
* **plataforma:** coordinar arranque local y verificar infraestructura ([73d8b69](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/73d8b69b191d077a1475ecedc9202c7d41da88f5))
* **plataforma:** unificar scripts de calidad, cobertura y Playwright ([4fdabb4](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/4fdabb46b461f9a5a7a0cfe0c6c12212063e504d))
* **plataforma:** verificar salud de API con dependencias reales ([2f915f9](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/2f915f91f3cfdef98ae25a15d259ae66666bff1c))
* **plataforma:** verificar worker técnico y cierre limpio ([10a27fc](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/10a27fcadfeaf56a240aaf90c181903d36db5157))
* **release:** agregar el contrato del despliegue y el orquestador de liberación ([ee053c0](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/ee053c0fe53ec073ab8a5364bc5f68cefc6318ae))
* **release:** configurar los puertos de los entornos locales con RELEASE_PORT_BASE ([0d2654f](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/0d2654fcd7664e5e375271a09a235bd4a332aa33))
* **release:** configurar release-please con SemVer y changelog (T059) ([4796434](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/4796434df6c261efa7a9226bb65dec7bd95726e9))
* **release:** dar al staging local las claves de ensayo de identidad y su propio Mailpit ([c3ee23c](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/c3ee23cd9fdc4ac6dea6ad12afa6a957e58104b0))
* **release:** liberar candidatos en entornos locales con Docker Compose ([1e06103](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/1e06103eaefd40bacd4d4a529de6bd7a2591c530))
* **release:** permitir flags en el staging local y publicar su Redis ([7ccedb6](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/7ccedb61cc2c8fa4062565619dd62f68c2db6d87))
* **ui:** añadir la casilla accesible y exponer los estilos del paquete ([4e7e6b1](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/4e7e6b1fde9e8bacfe7b44e1fdb027b79d9834ba))
* **web:** añadir los componentes de formulario accesibles y los tokens de color con contraste AAA ([c0d5996](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/c0d5996f51b6f1132ed334f3256229375d2a161a))
* **web:** pantallas de registro, confirmación, acceso, recuperación y cuenta ([d5f552e](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/d5f552e350e1278644f6a0931d26699091cacbff))
* **web:** puente same-origin hacia la API de identidad con lista cerrada de rutas ([30e8b9d](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/30e8b9d80531859fe9aa4c734e3bfd79352a4bb8))


### Bug Fixes

* **api:** compilar los contratos con importaciones .ts y declararlos como dependencia ([bf14365](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/bf143655db26cf82a6a088c5979bebc9de95b15a))
* **calidad:** ordenar con comparador y documentar las credenciales de pruebas locales ([d11af3f](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/d11af3f1a8e7dfc9eb3fa053c6015bdb3533990b))
* **calidad:** ordenar con una función de comparación explícita ([540924d](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/540924d179fa27c7d1dcdd3761480e653cb12ca7))
* **calidad:** restaurar los acentos corrompidos en la puerta de calidad y las migraciones ([3b36c9e](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/3b36c9e05294015912a537e982f557db152bc81a))
* **ci:** silenciar el progreso de Docker al armar el candidato ([2030190](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/2030190afd5883f2ca4ff24a3e9746d87edcaee9))
* **config:** corregir la codificación del mensaje de configuración inválida ([404d727](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/404d72710645b6abcf3e3e3e9a37ead05376ebc5))
* **identidad:** justificar el SHA-1 que exige el protocolo de HIBP ([397a4cc](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/397a4cc37a42d343903de122f168e7653ca3e35f))
* **infra:** desactivar DNS inverso de Mailpit en local ([e4bffd3](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/e4bffd3dec9be54790f5541174c04cbb4fdb5094))
* **seguridad:** leer los informes de calidad solo por nombre dentro de una carpeta fija ([c0d2199](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/c0d21991b658fcf54833c15ba3496510d1574382))
* **seguridad:** que ningún argumento del CLI de calidad contenga un nombre de archivo ([6609377](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/6609377af8df453b05f0bb3974c0f95c4572b4ba))
* **ui:** evitar que la casilla ocupe todo el ancho y aplaste su etiqueta ([195251c](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/195251caeb450fa303870259e7e2c7337879cb2f))
* **ui:** que el resumen de errores no robe el foco en cada tecla escrita ([cd59c7a](https://github.com/Nicolay404/cafeteriaArquitecturaSW/commit/cd59c7a6ebd6f348a21af30db4d710aa99975d40))
