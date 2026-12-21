# Home-Deko — E-commerce + Panel de administración

## Contexto del proyecto
E-commerce para "Home Deko", un negocio de bazar y artículos para el hogar con local físico.
Los dueños son 2 personas (una pareja). Ambos son administradores con todos los permisos.
El objetivo es que todo sea **profesional, intuitivo y fácil de usar** para gente no técnica,
y que funcione muy bien en celular y en PC.

- Desarrollador: Leo (trabaja con Claude Code, una función por vez). Está aprendiendo:
  explicar las decisiones en simple y comentar el código en las partes no obvias.
- Idioma de toda la interfaz: **español (Argentina)**. Moneda: **ARS** (formato `$ 12.345,67`).
- Zona horaria: **America/Argentina/Buenos_Aires**.

## Estado y fechas
| Etapa | Fecha | Estado |
|---|---|---|
| Panel de productos, códigos de barras, etiquetas y stock | 16/11/2026 | ✅ Entregado. Los dueños ya cargan productos reales |
| Muestra de la tienda funcionando con sus productos | 27/11/2026 | ⏳ Próxima (2 rondas de ajustes) |
| Entrega final: tienda publicada, lista para las fiestas | 04/12/2026 | ⏳ |
| Garantía: corrección de errores sin costo | 30 días desde la entrega | |

## Stack
- **Next.js** (App Router, TypeScript, Server Components y Server Actions). En esta versión,
  el middleware se llama `proxy.ts` y `cacheComponents` está activado (lo que lee cookies va en `<Suspense>`).
- **Tailwind CSS** + **shadcn/ui** para todos los componentes de interfaz.
- **Supabase**: Postgres, Auth, Storage (imágenes) y RLS. Proyecto en **São Paulo (sa-east-1)**.
- **Vercel**: funciones en **gru1 (São Paulo)** vía `vercel.json`. Push a `main` = producción; otras ramas = preview.
- **Pagos**: los dos activos a la vez, según la forma de pago: **1 pago → Mercado Pago** Checkout Pro (máximo 1 cuota)
  y **cuotas → Getnet Web Checkout** (o por MP con el interruptor "Cobrar las cuotas con Mercado Pago"). Ver "Pagos según el plan" más abajo.

## Estructura general
- Un solo proyecto Next.js:
  - Tienda pública en `/`
  - Panel de administración en `/admin` (protegido: solo administradores)
- La tienda y el panel leen y escriben **las mismas tablas**. Un solo stock para la web y el local.

## Variables de entorno
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY` → **solo en el servidor**. Nunca en código de cliente ni con prefijo `NEXT_PUBLIC_`.
  Se usa solo desde `src/lib/supabase/admin.ts` (`createAdminClient`).
- `NEXT_PUBLIC_SITE_URL` → URL pública (back_urls y webhook de Mercado Pago, metadata). En local: `http://localhost:3000`.
  **Producción: `https://www.homedekotrevelin.com` (con www)**: la versión sin www redirige y Mercado Pago puede no
  seguir el redirect (webhook y regreso del pago).
- `MERCADOPAGO_ACCESS_TOKEN` y `MERCADOPAGO_WEBHOOK_SECRET` → solo servidor (`src/lib/mercadopago.ts`). Hoy, de PRUEBA.
  Sin las dos, Mercado Pago cuenta como "no configurado": no se ofrece "1 pago" (ni las cuotas por MP).
- `ORDER_LINK_SECRET` → solo servidor (`src/lib/order-token.ts`). Clave para derivar el link secreto de cada pedido
  (`/pedido/{id}?t=…`). **Obligatoria para el checkout** (sin ella, "No pudimos iniciar el pago" y la consola dice cuál
  falta). Generarla una vez (`openssl rand -base64 32`) y **no cambiarla nunca**: invalidaría los links de todos los pedidos.
- `RESEND_API_KEY` y `EMAIL_FROM` (`Home Deko <pedidos@homedekotrevelin.com>`) → solo servidor (`src/lib/email/send.ts`).
  Opcionales: si faltan, la tienda funciona igual, no se manda ningún mail y la consola avisa (`[email] … sin configurar`).
- `MERCADOPAGO_NOTIFICATION_URL_BASE` → **opcional, solo para probar en local**: URL del túnel (cloudflared) para que el
  webhook llegue a la compu mientras se navega en localhost. En producción no se define (y si estuviera, se ignora:
  `notificationBaseUrl()` en `src/lib/site-url.ts`).
- `PAYMENT_PROVIDER` → **ya no se usa** (desde `pagos-y-descuento-general`): se puede borrar de Vercel.
- `GETNET_CLIENT_ID`, `GETNET_CLIENT_SECRET`, `GETNET_ENV` (`sandbox` | `production`), `GETNET_WEBHOOK_USER`,
  `GETNET_WEBHOOK_PASSWORD` → solo servidor (`src/lib/payments/`). Si falta alguna, Getnet cuenta como "no
  configurado": las cuotas no se ofrecen (salvo por MP con su interruptor). Sin ningún proveedor, el checkout muestra "Los
  pagos online no están disponibles…" con WhatsApp y no crea pedidos.
- `NAVE_ENV` (`sandbox` | `production`), `NAVE_CLIENT_ID`, `NAVE_CLIENT_SECRET`, `NAVE_POS_ID` → solo servidor
  (`src/lib/payments/`). Naranja X: si falta alguna, no se ofrece (aunque sus interruptores estén prendidos). Se piden
  por mail a integraciones@navenegocios.com. El webhook no se carga en Nave (va en cada pago, con `ORDER_LINK_SECRET`).
- `NAVE_PREVIEW` → **opcional, solo en local** (`single,installments`): pisa los interruptores de Naranja X para ver
  el checkout sin tocar `store_settings` (en producción se ignora).
- `FREE_SHIPPING_PREVIEW` → **opcional, solo en local** (`80000`): simula "Envío gratis desde $ 80.000" en lo que se
  MUESTRA (carrito, checkout, textos); en local `create_order` cobra lo de la base. En producción se ignora.
- `DISCOUNT_PREVIEW` → **opcional, solo en local** (`20,BLACK FRIDAY`): simula un descuento general en lo que se
  MUESTRA (en producción se ignora). Ver "Descuento general".
- Plantilla sin valores: `.env.example` (sí se versiona).
- Nunca leer, mostrar, copiar ni commitear el contenido de `.env.local`.

## Pagos según el plan (rama `pagos-y-descuento-general`, pedido de los dueños)
- **Regla** (`src/lib/payments/routing.ts`, funciones puras con tests):
  - **1 pago** (precio contado) → **Mercado Pago**, con `payment_methods.installments = 1` (y `default_installments`)
    en la preferencia: nadie paga en cuotas al precio de contado.
  - **Cuotas** (precio de lista) → **Getnet**, con la cantidad elegida (`installmentsForIntent()`, que todavía no
    manda nada: formato A CONFIRMAR; el monto igual es el de lista).
  - **"Cobrar las cuotas con Mercado Pago"** (`store_settings.installments_mp_fallback`; el nombre de la columna es de
    cuando era solo un respaldo; en el código `mpForInstallments`): prendido, las cuotas van SIEMPRE por **Mercado
    Pago** con `installments` = las elegidas, aunque Getnet esté configurado (rama `cuotas-por-mercadopago`: como
    respaldo no alcanzaba, porque con variables de sandbox de Getnet las cuotas terminaban en Getnet). Apagado → Getnet.
    Ya no hay "si Getnet falla, pasa a MP". Lo cambia solo el desarrollador en Configuración → Pagos con
    `set_installments_mp_fallback()` (definer con `is_developer()`, sin grant de update). Activarlo solo si la cuenta
    de MP de los dueños tiene cuotas sin interés (si no, MP le cobra intereses al cliente).
  - **Naranja X** (rama `pagos-naranja-x`): OTRA opción que elige el CLIENTE ("¿Con qué pagás?", debajo de la forma
    de pago), en 1 pago y/o en cuotas según `store_settings.nave_single_enabled` / `nave_installments_enabled`
    (apagados; solo el desarrollador, con `set_nave_enabled(p_plan, p_enabled)`). Va siempre DESPUÉS del medio
    principal (`providersFor(plan)` = [principal, nave]); si es el único de un plan, se usa directo. Sin respaldo:
    si Nave falla, el cliente elige otro medio. Ver "Naranja X (Nave)".
  - Lo que no se puede cobrar no se ofrece: un plan sin proveedores no aparece (tampoco se anuncian las cuotas en la
    tienda: `pricingFrom()` apaga `installmentsEnabled`). Sin ninguna opción: mensaje de WhatsApp.
- `orders.payment_provider` (`mercadopago | getnet | nave | transferencia`) + `payment_plan` + `installments`.
  `startCheckout` elige el proveedor ANTES de validar (plan + `paymentProvider` elegido, que solo se manda si había
  para elegir; si ya no está para ese plan → `providerChanged`, Getnet pide DNI y facturación) y lo manda a
  `create_order`. Si el proveedor falla al crear el pago, el cliente ve el error y vuelve a intentar.
- **Webhooks**: los tres activos. Cada uno pasa su `p_provider` a `apply_order_payment`: un pago aprobado para un
  pedido de otro proveedor queda "Para revisar" (sin aprobar ni descontar stock).
- **Sin depender solo del aviso** (rama `confirmar-pago-al-volver`, después de la primera venta real: el aviso de MP
  no llegó y el pedido quedó "Estamos confirmando tu pago"): mientras el pedido espera el pago (hasta 72 h), la
  página `/pedido/[id]` (`AutoRefresh`, ya en la primera vuelta y cada 5 s ~1 min) llama a `syncOrderPayment`
  (Server Action con id + token del link), que le PREGUNTA al proveedor con nuestras credenciales:
  `syncMercadoPagoPayment` (`src/lib/payments/mp-sync.ts`: el `?payment_id=` de la URL de regreso es solo una pista,
  se usa si su `external_reference` es el pedido; si no, `GET /v1/payments/search?external_reference=`, el aprobado
  o el más nuevo) y `syncNavePayment`. Getnet no tiene consulta: espera el aviso. El webhook de MP y la consulta usan
  la misma `applyMercadoPagoPayment` (idempotente en la base). Panel: "Verificar pago en Mercado Pago / Naranja X"
  en el pedido (`verifyProviderPayment`). El checkout reinicia el botón al volver con "atrás" (`pageshow`).
- Preferencia de MP armada con funciones puras (`src/lib/payments/mp-preference.ts`): ítems con lo guardado (o un solo
  ítem por `orders.total` con cupón) y `payment_methods`. Test de montos: `src/lib/payments/amounts.test.ts`.
- Panel → Configuración → **Pagos** (solo desarrollador, `payments-card.tsx`): estado de cada proveedor (configurado
  sí/no, variables que faltan, ambiente, URL del webhook), "Probar conexión" (MP: `/users/me`, dice si son de PRUEBA;
  Getnet y Naranja X: piden un token; ninguno cobra), la regla y los interruptores (cuotas por MP, Naranja X para 1
  pago, Naranja X para cuotas). Pedidos: "1 pago · Mercado Pago" / "6 cuotas · Getnet" / "1 pago · Naranja X" en la
  lista; Medio y Forma de pago en el detalle.
- Checkout: debajo de cada forma de pago, "Pagás en la página de Mercado Pago" / "…de Getnet" (con varios medios:
  "Pagás con Mercado Pago o Naranja X", `whoCharges()`); el botón y la nota de seguridad cambian según lo elegido;
  DNI y facturación solo si cobra Getnet.
- Textos legales y de ayuda (`processorNames(availability)`): nombran solo los medios que la tienda ofrece hoy.

### Checklist de credenciales (Vercel → Settings → Environment Variables)
- [ ] `MERCADOPAGO_ACCESS_TOKEN` y `MERCADOPAGO_WEBHOOK_SECRET` (Production y Preview). Hoy de PRUEBA: cambiarlas por
  las de producción antes de lanzar. Webhook en el panel de MP (solo "Webhooks"):
  `https://www.homedekotrevelin.com/api/mercadopago/webhook`.
- [ ] `GETNET_CLIENT_ID`, `GETNET_CLIENT_SECRET`, `GETNET_ENV`, `GETNET_WEBHOOK_USER`, `GETNET_WEBHOOK_PASSWORD`
  (Production y Preview). Webhook en el portal de Getnet: `https://www.homedekotrevelin.com/api/getnet/webhook` con
  ese usuario y contraseña.
- [ ] Naranja X: `NAVE_ENV`, `NAVE_CLIENT_ID`, `NAVE_CLIENT_SECRET`, `NAVE_POS_ID` (Production; en Preview, las de
  sandbox). Se piden a integraciones@navenegocios.com con la cuenta de Nave del negocio. Sin webhook que cargar.
- [ ] Borrar `PAYMENT_PROVIDER` (ya no se usa).
- [ ] Después de cargar o cambiar variables: **Redeploy**. Verificar en Configuración → Pagos ("Probar conexión").
- [ ] "Cobrar las cuotas con Mercado Pago": **activarlo solo si la cuenta de MP de los dueños tiene cuotas sin interés**.
- [ ] Cuotas en Getnet: confirmar el formato de `installmentsForIntent()` antes de prender "Cuotas sin interés".
- [ ] "Naranja X para cuotas": prenderlo solo si la cuenta de Nave tiene cuotas sin interés. "Naranja X para 1 pago":
  Nave no deja limitar las cuotas (A CONFIRMAR); si la cuenta ofrece cuotas, el cliente podría pagar en cuotas al
  precio de contado.

## Pago por transferencia (rama `pago-transferencia`, pedido de Leo del 21/12/2026)
- Opción APARTE en "Forma de pago" del checkout, con su % de descuento, para no pagar la comisión de Mercado Pago.
  Nace apagada. Se prende en Configuración → **Transferencia** (solo desarrollador, `configuracion/_components/transfer-card.tsx`,
  `save_transfer_settings()` con `is_developer()`): interruptor, % (0 a 50), tiempo de reserva (10 min a 72 h) y la cuenta.
- La cuenta vive en `transfer_account` (privada: solo desarrollador y servidor), NO en `store_settings` (que lee
  cualquiera). Cada pedido guarda su copia en `order_transfers`: si se cambia la cuenta, los pedidos hechos no cambian.
- Descuento: % de los productos ya con sus ofertas, el descuento general **y el cupón** (se suma a todo, decisión de
  Leo 21/12/2026): primero el cupón, después el % sobre lo que queda; no incluye el envío (un cupón de envío gratis no
  cambia la base). `orders.discount_total` = cupón + transferencia; la parte de la transferencia va en
  `order_transfers.discount_amount` (`discountLines()` en `src/lib/transfer.ts` los separa para mostrarlos).
  `confirm_transfer()` cuenta el uso del cupón guardando solo su parte. `transferDiscount()` (`src/lib/pricing.ts`) = `create_order`.
- `orders.payment_provider = 'transferencia'`, siempre `payment_plan = 'single'`. `providersFor()` no la lista;
  `providerFor("single", a, "transferencia")` sí. `canPay()` = hay alguna forma de pagar.
- Flujo (`order_transfers.status`): `waiting` → `receipt` → `confirmed`; `rejected` (otro comprobante, el reloj
  vuelve a empezar), `expired`, `cancelled`. `orders.provider_status`: null = sin comprobante, `pending` = para confirmar.
- **El stock se descuenta al hacer el pedido** (reserva) y vuelve solo si vence. Sin tarea programada:
  `release_expired_transfers()` corre en `create_order`, en `/api/visita` y cuando el reloj de la página llega a 0.
  Con comprobante la reserva no vence. Uno que llega tarde se acepta hasta 7 días y vuelve a reservar si alcanza; si no,
  al confirmar queda "Pagado sin stock". Máximo 3 reservas abiertas por visitante o email.
- Comprobante obligatorio (`transfer-panel.tsx` en `/pedido/[id]`): archivo + titular + fecha y hora + n.º de operación
  opcional. Bucket PRIVADO `comprobantes` (8 MB; JPG, PNG, WebP, PDF): permiso de subida de un solo uso y el servidor
  mira los bytes reales. El panel lo abre por `/admin/pedidos/[id]/comprobante` (link de 2 minutos).
- **La confirman los dueños mirando la cuenta** (`confirm_transfer`, `reject_transfer`): mail "PRIORIDAD: confirmá la
  transferencia…", aviso rojo en Inicio y Pedidos, y pestaña "Transferencias por confirmar". Se avisa si el mismo
  archivo o n.º de operación ya se usó en otro pedido. Devoluciones: a mano, con otra transferencia.
- Test de la base: `supabase/tests/pago_transferencia.sql` (con rollback, después de aplicar las migraciones).

## Getnet (implementado, falta cargar credenciales)
- Config en UN lugar: `src/lib/payments/config.ts` (hosts por ambiente, paths, textos por proveedor). Cliente:
  `src/lib/payments/getnet.ts` (token OAuth cacheado en memoria, payment intent en modo redirect, Basic auth del
  webhook en tiempo constante). Lo dudoso de la doc oficial está marcado **"A CONFIRMAR"** en el código.
- Flujo: `create_order` (con `payment_provider`, DNI y facturación) → intent (monto en centavos, `order_id` =
  `HD-<número>`, vence a las 2 h) → página segura de Getnet → vuelve a `/pedido/[id]`.
- Webhook `/api/getnet/webhook` → `apply_order_payment(..., p_provider => 'getnet', p_mismatch)`: controla
  referencia, monto y moneda; un rechazo no es final (si después llega aprobado, se aprueba); idempotente.
- Red de seguridad: "Revisar pago en Getnet" en el inicio (intent de 2 h a 72 h sin aviso), botón "Verificar pago"
  en el pedido (muestra el intent_id: la doc no publica consulta de estado) y la tarjeta "Pagos" en Configuración
  (solo desarrollador).
- DNI y `billing_*`: sin grant para `authenticated`, fuera de logs y mails; se borran al eliminar la cuenta
  (`forget_order_personal_data`).
- Tests: `npm test` (Vitest, respuestas de Getnet simuladas). En Git Bash, entrar a la carpeta como `/C/...`.

## Naranja X (Nave) (implementado, falta cargar credenciales)
- **Sin doc oficial pública**: endpoints, campos y estados salen del código del plugin oficial "Nave for WooCommerce"
  (`plugins.svn.wordpress.org/nave-for-woocommerce/trunk`, `src/Api/NaveApiClient.php` y `TokenManager.php`). Lo
  dudoso está marcado **"A CONFIRMAR"**; todo lo cambiable está en `src/lib/payments/config.ts` (hosts, audience,
  paths, duración) y el cliente en `src/lib/payments/nave.ts`.
- Token: POST JSON `{ client_id, client_secret, audience }` a `…apinaranja.com/…/m2ms(Private)`; cacheado; ante un
  401 en la API se pide otro una vez.
- Pago: `create_order` (`payment_provider = 'nave'`, sin DNI) → POST `/payment_request/ecommerce` (monto en TEXTO con
  2 decimales, `external_payment_id` = id del pedido, `seller.pos_id`, productos de `preferenceItems()` que suman
  exacto, `callback_url` = `/pedido/[id]`, `notification_url` con clave, `duration_time` 2 h) → se guarda el id en
  `payment_intent_id` y `checkout_url` en `payment_redirect_url` → el cliente paga en Nave.
- **Webhook** `/api/nave/webhook?pedido=<id>&clave=<clave>`: Nave NO firma el aviso. La clave es propia de cada
  pedido (`naveWebhookKey()`: HMAC de `nave-webhook:<id>` con `ORDER_LINK_SECRET`; no se guarda) y el webhook NUNCA
  usa el estado ni el monto del aviso: `syncNavePayment()` (`src/lib/payments/nave-sync.ts`) consulta la solicitud
  (`GET /payment_requests/{id}`) y el pago (`payments-ms/payments/{id}/internal`) con nuestras credenciales y llama
  a `apply_order_payment(..., p_provider => 'nave', p_mismatch)` (mismatch si Nave devuelve otro
  `external_payment_id`). Sin monto en la respuesta → `p_amount` null → "Para revisar". 401 clave mala · 503 sin
  credenciales · 500 error pasajero (Nave reintenta) · 200 el resto.
- Estados: pago APPROVED → approved · PENDING → pending · REJECTED / CANCELLED → rejected (no final) · REFUNDED /
  PURCHASE_REVERSED → refunded · CHARGED_BACK → charged_back · CHARGEBACK_REVIEW → in_mediation · PARTIALLY_REFUNDED
  → nada (lo resuelven los dueños). Sin pagos todavía: la solicitud (SUCCESS_PROCESSED → approved; EXPIRED /
  DISABLED / BLOCKED → nada).
- Panel: "Verificar pago en Naranja X" en el pedido (consulta de verdad: `verifyNavePayment` → `syncNavePayment`);
  "Revisar pago" del inicio y la pestaña `?estado=getnet` cuentan Getnet **y** Naranja X. Devoluciones: a mano desde
  el panel de Nave.
- A CONFIRMAR con Nave: limitar a 1 cuota (no hay campo), si el cliente elige cuotas en su página y si pueden ser sin
  interés, máximo de `duration_time`, datos obligatorios del comprador, dónde viene el monto en el detalle del pago,
  si el aviso viene firmado, si se puede reabrir el mismo link después de un rechazo.
- Tests: `nave.test.ts`, `nave-sync.test.ts`, `api/nave/webhook/route.test.ts` y `routing.test.ts` (Vitest);
  `supabase/tests/pagos_naranja_x.sql` (con rollback, después de aplicar las migraciones).

## Diseño e identidad visual
Marca: "Home Deko — Artículos del hogar". Logo en serif display de alto contraste, con un corazón rojo.
Concepto: "Tu casa, tu refugio, con diseño y calidez". Elegante pero accesible.
Versiones del logo: horizontal, apilada, negra sobre blanco y blanca sobre rojo. Archivos en `public/brand/`
(mientras no estén, el componente `logo.tsx` muestra el texto; se cambia solo ahí).
Versión `wordmark` ("Home ♥ Deko" sin la frase, `logo-horizontal-sin-frase-*.png`) para el encabezado y el pie de
la tienda: a ese tamaño "Artículos del hogar" quedaba ilegible (en el pie va como texto).

Paleta (variables CSS del tema de shadcn en `globals.css`):
- **Rojo Home Deko** `#C92728` (acento) · hover `#A81F20` · rojo suave `#FCEAEA`
- **Negro de marca** `#2B2B2B` (texto principal y botones primarios del panel)
- **Blanco** `#FFFFFF`
- Panel: fondo cálido `#EEEAE6`, bordes `#DDD6CF`, texto secundario `#6B645E`,
  tarjetas blancas con sombra suave (se eligió con este contraste para que se distinga en cualquier monitor)
- El rosa claro de la presentación de marca es solo el fondo de ese documento: no usarlo.

Tipografías:
- **Frunchy Sage** (display serif): solo títulos de la tienda y marca. Nunca en tablas ni formularios.
- **Gabriel Sans** (textos). Con `next/font/local` desde `public/fonts/` cuando estén los archivos y la licencia web.
  Mientras tanto: **Playfair Display** (display) e **Inter** (textos) con `next/font/google`.

### Panel (sobrio y profesional)
- Tarjetas con encabezado (`SectionCard`): ícono rojo en círculo rojo suave, título y frase corta.
- Etiqueta de grupo en rojo arriba del título de cada página (CATÁLOGO, INVENTARIO, VENTAS…).
- **Botones primarios en negro de marca**, nunca en rojo. El rojo es acento y "atención".
- Acciones destructivas: botón con borde + diálogo de confirmación.
- Estados: verde "Publicado" / stock OK · ámbar "Stock bajo" · gris "Borrador" / "Archivado" · rojo "Sin stock".
- Números tabulares en tablas, precios y stock.
- Desplegables dentro de tarjetas: usar portal (`FloatingPanel` o los de Base UI), porque `Card` tiene `overflow-hidden`.

### Tienda
- Más presencia del rojo: "Agregar al carrito" y "Comprar" en rojo de marca.
- Títulos en Frunchy Sage, cuerpo en Gabriel Sans. Mucho blanco y fotos grandes.
- Bloques o banners en rojo con el logo en blanco.
- **Pensada primero para celular.**

## Reglas de base de datos (obligatorias)
- Todo cambio de esquema con **migraciones de la Supabase CLI** (`supabase/migrations/`).
  Siempre **dry-run primero** (`npx supabase db push --remote --dry-run`), mostrarlo y esperar el OK
  antes del push real. Después del push, regenerar los tipos:
  `npx supabase gen types typescript --remote --schema public > src/lib/database.types.ts` (desde Git Bash).
- RLS automático activado y exposición automática de tablas desactivada. **Cada tabla nueva lleva**:
  `enable row level security`, sus `GRANT` y sus policies.
- `is_admin()` (security definer) en las policies del panel. Las funciones security definer
  validan `is_admin()` en la primera línea y usan `search_path` vacío.
  Excepción: funciones de CLIENTE (hoy solo `link_my_guest_orders()`) validan `auth.uid()` en la primera línea
  y solo tocan filas del propio usuario.
- La tienda pública solo lee productos `active` y sus datos relacionados.
- `uuid` como clave primaria, `created_at` / `updated_at` con trigger.
- **Archivar, no borrar**: productos `draft | active | archived`. Solo se eliminan productos sin
  movimientos de stock además del "inicial" (`delete_product`).

## Usuarios y roles
- **Dos puertas, un solo sistema de sesiones**: admins en `/admin/login` (**solo Google**: no hay formulario de
  contraseña ni "crear cuenta"; las Server Actions de contraseña se borraron) y clientes
  en `/mi-cuenta` (Google o código de 6 dígitos por email, sin contraseñas). La puerta no da permisos: crear una
  cuenta (por cualquiera de las dos) nace con rol `customer`; la seguridad está en el rol.
- Tabla `admin_emails`: un trigger asigna el rol `admin` en `profiles` si el email está en la lista y confirmado.
  Para sumar o sacar un admin, se edita `admin_emails` (nunca el rol a mano en `profiles`).
- El rol viaja en el token (Custom Access Token Hook) y lo lee `proxy.ts`. Cada consulta del panel pasa
  igual por `requireAdmin()`, y por debajo está el RLS.
- **Desarrollador**: `admin_emails.is_developer` marca a Leo (`troncosoleooficial@gmail.com`). Es admin con
  todo y además usa las **secciones reservadas**. Función `is_developer()` en la base.
- **Secciones reservadas** (hoy solo **Apariencia de la tienda** = barra de anuncios + Banner + Fechas especiales, solo para el
  desarrollador; los dueños le escriben a Leo para cambiarlos):
  - Quién la usa lo decide UNA función de la base: `can_manage_appearance()` (RLS de `banners` y
    `store_announcements` + la app vía `getPanelAccess()` en `src/lib/auth.ts`).
  - Servidor: páginas dentro de `AppearanceGate` / datos con `requireAppearanceAccess()` (sin permiso →
    `notFound()`); Server Actions con su propio chequeo. Menú: `feature: "appearance"` en `nav-items.ts`.
    Ayuda: `feature` en la guía.
  - **Para habilitársela a los dueños** (por ejemplo, si contratan "Fechas especiales"): una migración que
    cambie el cuerpo de `can_manage_appearance()` de `is_developer()` a `is_admin()`. No se toca la app:
    menú, páginas, acciones y ayuda aparecen solos. Actualizar también la pregunta frecuente
    "¿Cómo cambio el banner del inicio o los mensajes de la barra de arriba?" de `ayuda.ts`.
- `/admin/login` es SOLO el ingreso del panel: nunca enlazarlo desde la tienda. Vive fuera del grupo
  `src/app/admin/(panel)/` (que tiene el layout con el menú); el proxy lo deja pasar sin sesión y redirige el
  `/login` viejo hacia ahí (con `?next=`). Cliente que entra a `/admin` → `/sin-acceso`.
- "Ingresá" / "Mi cuenta" del encabezado lleva a `/mi-cuenta`. Con sesión de cliente muestra su primer nombre
  (PC) o "Mi cuenta"; con sesión de admin dice "Panel" → `/admin`.

## Productos (implementado)
- Producto: nombre, slug, descripción, categoría, precio base, estado, destacado, descuento opcional
  (porcentaje o monto fijo, con fechas opcionales).
- Opciones libres (Color, Medida u otras) con valores de texto libre; color con hex opcional.
- **Variantes**: cada combinación tiene su stock, stock mínimo, SKU, código de barras y precio opcional.
  Un producto sin variantes tiene una variante por defecto. Todo se guarda con `save_product` (todo o nada).
- Imágenes en el bucket `product-images`, comprimidas antes de subir, ordenables, con principal y color opcional.
- Precio de costo en tablas aparte, solo legibles por admins.
- Todas las variantes **controlan stock** (no hay opción para desactivarlo; se agrega solo si los dueños lo piden).

## Códigos de barras y etiquetas (implementado)
- EAN-13 con prefijo `200`, generado en la base (`barcode_seq` + `generate_ean13`). **Nunca cambia.**
- **El precio no va en la etiqueta** (decisión acordada con los dueños: así no reimprimen por aumentos).
- Cola de impresión compartida (`label_queue`), PDF A4 con `pdf-lib`, misma lógica de armado para la
  vista previa y el PDF (`src/lib/labels/`), grilla 4 × 10 por defecto, franja de título por fila,
  líneas de corte y "empezar en la posición X".

## Stock (implementado)
- El stock **nunca se edita a mano**: todo pasa por `adjust_stock` (atómica, nunca negativo, registra el movimiento).
- `stock_movements`: motivos `inicial`, `ingreso`, `venta_web`, `venta_local`, `ajuste`, `rotura`, `devolucion`,
  `cancelacion` (pedido cancelado en el panel; no se elige a mano).
- Corrección por conteo con `count_stock` (calcula la diferencia sobre el stock real del momento).
- Vistas `admin_products`, `admin_variant_stock`, `admin_stock_movements`, `admin_label_queue`.
- "Para reponer" y contador de stock bajo en el menú.

## Escaneo
- El buscador acepta texto y **lector USB** (escribe el código y Enter). Código exacto → abre el producto.
- El escáner con la cámara del celular **NO se implementa**: es parte del extra "App Home Deko".

## Ayuda dentro del panel (implementado)
- Sección "Ayuda" y botón "¿Cómo funciona?" en cada sección. Contenido en `src/content/ayuda.ts`.
- **Cuando se agregue o cambie una función del panel, actualizar también `ayuda.ts`.**

## Arquitectura del panel
Menú agrupado por tarea. Cada sección se suma al menú recién cuando está implementada.
- Inicio
- VENTAS: Pedidos (contador de los que requieren atención; gestión completa en el paso 5), Cupones (paso 7),
  Arrepentimientos (paso 9, contador de solicitudes nuevas)
- CATÁLOGO: Productos, Categorías
- INVENTARIO: Stock (contador de stock bajo), Etiquetas
- TIENDA ONLINE: Apariencia de la tienda (`/admin/apariencia`: barra de anuncios, Banner y Fechas especiales) — **solo desarrollador**
  (ver "Usuarios y roles")
- Abajo: Ayuda, Configuración y "Ver tienda"

## Inicio del panel (etapa de la tienda)
Todo sobre la TIENDA ONLINE (los ingresos del local son el futuro Módulo Local) + alertas de stock.

Período:
- Selector: Hoy, 7 días, 30 días, Este mes, Mes anterior, Este año y Personalizado (desde/hasta).
- Cada número muestra la variación vs. el período anterior ("▲ 12 % vs. mes pasado").

Esencial:
1. "Requiere atención" (arriba de todo): pedidos pagados sin preparar o sin código de seguimiento,
   productos sin stock y con stock bajo, cada uno con su botón de acción. Si no hay nada: "Todo en orden".
2. Tarjetas: ventas de la tienda ($), cantidad de pedidos y ticket promedio.
3. Gráfico de ventas: se agrupa solo según el período (día / semana / mes), con selector Día / Semana / Mes.
4. Más vendidos y últimos pedidos.

Recomendado (también para la entrega):
5. Visitas, tasa de conversión (visitas → compras) y de dónde vienen (Instagram, Google, WhatsApp, Facebook, directo).
6. Productos más vistos y "muy vistos pero poco vendidos".

Medición de visitas: contador propio y ANÓNIMO (sin datos personales), con el origen (referrer y UTM).
Tiene que medir desde el día del lanzamiento.

Estados vacíos: hasta que haya ventas o visitas, un mensaje claro
("Acá vas a ver las ventas cuando se lance la tienda"), nunca un gráfico en cero que parezca roto.

### Inicio del panel (paso 8, implementado)
- Migraciones `20261202000001_inicio_panel.sql` + `20261202000002_inicio_panel_atencion.sql` (corrige un nombre de
  columna ambiguo en plpgsql: en funciones `returns table`, calificar SIEMPRE las columnas con el alias de su tabla).
- **Venta** (en todo el Inicio): `channel = 'web'`, `payment_status = 'approved'`, no cancelada. "Pagado sin stock"
  cuenta. Día = `paid_at` en hora de Argentina. Monto = `total` (con envío; la tarjeta dice "incluye $ X de envíos").
  Índice parcial `orders_sales_paid_at_idx`.
- `admin_home_attention()` (definer, `is_admin()`): para preparar, pagados sin stock, para revisar, variantes con stock
  bajo / sin stock (misma regla que `admin_variant_stock`) y datos vacíos de Configuración (email, WhatsApp, razón
  social, CUIT). Mismos números que Pedidos y Stock. Sin nada: "Todo al día".
- `admin_dashboard(desde, hasta, desde_ant, hasta_ant, 'day'|'week'|'month')` (definer, `is_admin()`, un `jsonb`):
  tarjetas de los dos períodos, serie sin huecos (`generate_series`; la semana empieza el lunes), 5 más vendidos (un
  producto borrado se agrupa por el nombre guardado), orígenes y 5 más vistos con unidades vendidas. `HD422` si
  hasta < desde, > 2 años o > 92 días agrupado por día.
- Períodos en `src/lib/dashboard-period.ts` (puro; la URL: `?periodo=&agrupar=&desde=&hasta=`; por defecto 30 días).
  La app decide el período anterior: Hoy → ayer; 7/30 días → los anteriores; Este mes → mismos días del mes pasado;
  Mes anterior → el previo; Este año → mismo tramo del año pasado; Personalizado → mismo largo justo antes.
  Agrupación automática: día ≤ 31 días, semana ≤ 120, mes después. Un solo día: sin gráfico (mensaje).
- Pantalla (`src/app/admin/(panel)/page.tsx` + `_inicio/`): Requiere atención en su propio `<Suspense>`, selector
  (links + `next/form` para Personalizado), tarjetas, gráfico de barras **HTML/CSS armado en el servidor** (sin
  librería; tooltip con CSS, tabla `sr-only`), más vendidos, últimos 5 pedidos ("Todos") y visitas.
- **Visitas: contador propio, anónimo y SIN cookies** (se descartó Vercel Web Analytics: los datos quedan en Vercel y
  no se pueden cruzar con las ventas en el panel). Tablas `visit_daily (day, source)` y `product_view_daily (day,
  product_id)`: solo contadores por día, nada de la persona. Solo admins leen; escriben `track_visit(source)` y
  `track_product_view(product_id)` (invoker, solo `service_role`; origen desconocido o producto no `active` → nada).
  - Navegador: `VisitTracker` (layout de `(tienda)`) y `ProductViewTracker` (página de producto), en
    `src/components/store/visit-tracker.tsx`. Una visita por sesión (marca en `sessionStorage` `hd_visita`, sin
    identificador), una vista por producto y sesión. Manda solo el DOMINIO del referrer y `utm_source`, con
    `sendBeacon` cuando el navegador está libre (no afecta la carga).
  - Servidor: `POST /api/visita` (fuera del `matcher` del proxy). Descarta otro Origin / `Sec-Fetch-Site`, bots por
    user-agent y sesiones admin (`user_role` del token; solo si hay cookie `sb-`). Siempre 204; la suma va en `after()`.
  - Origen: `src/lib/visit-source.ts` (utm primero; después el dominio, también `android-app://`). WhatsApp casi
    nunca manda referrer → "Directo" salvo `?utm_source=whatsapp` (explicado en la Ayuda).
  - Los números son orientativos: alguien podría inflarlos a propósito (no hay límite por IP para no guardar IPs).
- **Velocidad: Vercel Speed Insights** (`src/components/speed-insights.tsx`, en el layout raíz). `speedInsightsUrl()`
  (`src/lib/speed-insights.ts`, con tests) limpia la dirección antes de mandarla: sin nada después de `?` (el link de un
  pedido lleva su clave en `?t=`), sin el id del pedido, y el panel (`/admin`) no se mide. No quitar ese filtro.
- Conversión = pedidos ÷ visitas. "Mucho interés, pocas ventas": ≥ 20 vistas y menos de 1 venta cada 20.
- Ayuda: guía `inicio` (id especial: su ruta es `/admin`) y 3 preguntas frecuentes. Privacidad: "sin cookies".

## Etapa actual: la tienda (prometido en la propuesta)
Se construye en pasos visibles. Cada paso: rama → probar en local → merge a `main` → los dueños lo ven.

### Configuración de la tienda (implementado)
- Tabla `store_settings` (**una sola fila**): `is_launched`, WhatsApp, Instagram, TikTok, costo de envío,
  dirección y horarios del local, plazo de cambios por gusto (`exchange_days`, 30 por defecto, 0 = no se
  aceptan), nombre o razón social, CUIT y email de contacto.
- Barra de anuncios: tabla `store_announcements` (hasta 4 mensajes de 120 caracteres, con orden), se guarda
  toda junta con `save_store_announcements()`. Se edita en "Apariencia de la tienda" (solo desarrollador).
  1 mensaje = fijo; 2 o más = cinta (marquee) que se pausa con hover/foco; con `prefers-reduced-motion`,
  rotación con fundido cada 4 s.
  Se edita en el panel: **Configuración** (`/admin/configuracion`).
- Lectura pública por columna (grant por columna + policy `using (true)`); solo admins editan; nadie
  inserta ni borra. **Nunca guardar secretos ahí** (tokens de Mercado Pago, etc.): todo es legible.
- También `dispatch_time` (plazo de despacho, paso 9).
- Las páginas públicas la leen con `getStoreSettings()` (`src/lib/store-settings.ts`, `"use cache"` +
  `cacheTag("store-settings")`); las Server Actions llaman a `updateTag` al guardar.
- Los datos del comercio ya **no** van en `legales.ts`: `datosComercio()` los arma desde la config
  (vacíos → `[COMPLETAR]`). En `legales.ts` quedan fijos el nombre y el sitio. El arrepentimiento (10 días)
  y la garantía por falla van siempre en los Términos, sin importar `exchange_days` (son ley).

### Modo construcción (paso 0, implementado)
- `src/proxy.ts`: si la tienda no está ABIERTA, los visitantes ven "Muy pronto" en **cualquier** ruta de la
  tienda (rewrite a `/muy-pronto`, la URL no cambia; `/muy-pronto` directo redirige a `/`).
- **Abierta** = `is_launched` (a mano) **o** `launch_at` ya pasó (lanzamiento programado, rama
  `lanzamiento-programado`): `isStoreOpen()` en `src/lib/launch.ts`, la usan el proxy (en cada visita, así se abre
  sola a la hora exacta, sin cron) y `mapStoreSettings` (`isLaunched` = abierta). `getStoreSettings()` vence su caché
  justo a la hora programada. "Muy pronto" muestra la **gran apertura** (`src/components/launch-hero.tsx`): bloque
  rojo con cuenta regresiva animada, título que cambia según cuánto falta (`launchPhase()`), "Agendalo en tu
  calendario" (`launchCalendarUrl()`, Google Calendar) y papelitos al llegar a cero; después recarga la página
  (`useLaunchCountdown` en `launch-countdown.tsx`). Animaciones en `globals.css` (`animate-launch-*`), apagadas con
  "reducir movimiento".
- Para verla en local sin tocar la base: `LAUNCH_PREVIEW=2026-12-06T10:00` (hora de Argentina, solo en desarrollo)
  y `STORE_PREVIEW_LOCAL=0` para que el proxy muestre "Muy pronto".
- Lanzar, programar o cerrar: **solo el desarrollador**, tarjeta "Lanzamiento" en Configuración (`launch-card.tsx`:
  programar fecha y hora de Argentina, cuenta regresiva, "Mostrar la tienda ahora" con confirmación, chequeo de datos
  obligatorios y de pagos). Base: `set_store_launch(p_launched, p_launch_at)` (definer + `is_developer()`); desde
  `20261213000001` los dueños ya no tienen update sobre `is_launched`.
- Los **admins logueados** (rol del token) ven la tienda real (grupo `src/app/(tienda)/`) con la barra
  "Vista previa: la tienda todavía no está publicada".
- Las rutas de `src/lib/public-routes.ts` (`/privacidad`, `/terminos`, login) se ven siempre.
- Indexación sin lanzar: `/`, `/privacidad` y `/terminos` indexables (Google); el resto `noindex`
  (header `X-Robots-Tag` en el rewrite y metadata del layout de `(tienda)`).
- Requisitos de Google para verificar la marca, NO quitarlos (en "Muy pronto" **y** en el inicio real
  del paso 1): pública (nunca redirigir al login), `<title>` absoluto y `<h1>` "Home Deko" (en el inicio, solo
  para lectores de pantalla), texto visible que nombre a "Home Deko" y explique qué es la tienda, cómo se compra y
  para qué sirve la cuenta con Google ("Cómo comprar" corto del inicio), y links a
  `/privacidad` y `/terminos` en el pie (`SiteFooter`).

### Páginas legales (adelantadas del paso 9)
- `/privacidad` y `/terminos` ya están hechas (grupo `src/app/(legal)/`), textos en `src/content/legales.ts`
  y datos del comercio desde Configuración. Lo que falta cargar se ve como `[COMPLETAR]` resaltado.

### Orden de los pasos
1. Inicio de la tienda: banner y productos destacados
2. Catálogo y categorías
3. Página de producto
4. Carrito y checkout (Mercado Pago en modo prueba)
5. Pedidos en el panel + emails
6. Cuenta del cliente y seguimiento
7. Cupones de descuento
8. Inicio del panel (ventas y visitas) — implementado (ver "Inicio del panel (paso 8, implementado)")
9. Páginas de información, legales y revisión final (muestra del 27/11) — páginas y Botón de arrepentimiento
   implementados (ver "Páginas de información + Botón de arrepentimiento")

### Inicio de la tienda
- **Banner principal** como plantilla de marca editable desde el panel (Apariencia de la tienda, hoy solo el desarrollador): título, texto, botón con link,
  foto de producto, fondo (rojo o blanco) y fechas de inicio y fin (se activa y se apaga solo).
  Opción de subir una imagen completa diseñada aparte (PC 1920 × 800, celular 1080 × 1350 opcional).
- **Carrusel (implementado)**: hasta **5 banners** por lista (`banners.position` 1..5, única por `theme_key` con
  `nulls not distinct`, `deferrable initially deferred`; migraciones `20261204000001_banner_carrusel.sql` y
  `20261216000001_fechas_especiales_banners_logo.sql`). La posición la pone SIEMPRE la base (trigger
  `banners_assign_position`: siguiente lugar de SU lista; con 5 → `HD409` con el texto para mostrar); al borrar, los demás se
  corren (trigger por sentencia); subir/bajar con `move_banner(id, -1|1)` (definer, `can_manage_appearance()`
  primero, solo `authenticated`). Las tres toman el mismo `pg_advisory_xact_lock`.
  - Tienda: `getActiveBanners()` (vigentes por `position`) → `HeroBanners`: 0 = el de Home Deko, 1 = fijo como
    siempre, 2–5 = `HeroCarousel` (`src/components/store/hero-carousel.tsx`, CSS scroll-snap sin librerías): pasa
    cada 6 s, swipe. Rayitas finitas pegadas al borde de abajo de la imagen (blancas con contorno oscuro sutil, para
    cualquier foto; la actual se llena en los 6 s y al terminar la animación pasa) y en PC flechas que aparecen al
    pasar el mouse. **Sin botón de pausa** (rama `banner-controles-abajo`, pedido de Leo, 12/12/2026): se pausa con
    mouse, toque y foco de teclado, y elegir un banner a mano (rayita, flecha, ← →) lo detiene del todo; con
    `prefers-reduced-motion` no pasa solo. Alto fijo por CSS (12:5 en PC; 4:5 en celular salvo que ninguna
    diapositiva tenga formato de celular). Solo la 1ª imagen con prioridad. Las que no se ven son `inert`.
  - Panel: lista en el orden del carrusel con ↑ ↓; "Nuevo banner" desaparece con 5.
- **Orden del inicio (rama `home-ventas`)**: banner → barra de beneficios → Novedades → Categorías → Ofertas → Más
  vendidos → "Estamos en Trevelin" + "Cómo comprar" corto → pie. Componentes en `src/components/store/home/`.
  - Tiras (`ProductStrip`, la misma `ProductCard` del catálogo): celular = fila que se desliza (2 y un pedacito),
    PC = 4 con flechas si hay más. Solo productos **con stock**, hasta 8; una tira vacía no se muestra. Iguales para
    todos (también admins: sin borradores), todo en caché.
  - Datos en `store-data.ts`: `getNewArrivals`, `getOnSaleProducts`, `getBestSellersStrip`. Más vendidos = unidades
    de pedidos `approved` no cancelados (lee `order_items` con `createAdminClient`; solo salen ids). **Con menos de 4
    vendidos, la tira se titula "Destacados"** y muestra los `is_featured` (`src/lib/best-sellers.ts`, con tests).
    Si leer las ventas falla (o falta `SUPABASE_SECRET_KEY`), muestra Destacados y lo avisa en el log
    (`[inicio] …`). **Un error tirado dentro de un `"use cache"` hace fallar el build aunque se atrape afuera**:
    esas piezas devuelven `null` y se cachean 1 minuto (`cacheLife("minutes")`).
  - `SUPABASE_SECRET_KEY` hace falta también en el **build** (el inicio se arma de antemano): cargarla en Vercel
    en Production **y Preview**.
  - "Ver todos": Novedades → `/productos?orden=nuevos`; Ofertas → `/productos?ofertas=1` (filtro `ofertas` de
    `catalog-params.ts`, título "Ofertas" y chip para quitarlo); Más vendidos/Destacados → `/productos`.
  - Categorías: `CategoryShowcase` con la "Foto de portada" (`categories.image_path`, se sube en el panel);
    sin foto = fondo cálido con el corazón. Celular carrusel, PC grilla de 2/3.
  - Google: `<h1>` "Home Deko – Bazar, blanquería y deco en Trevelin" solo para lectores (`sr-only`) y
    `HowToBuyCompact` (store-highlights.tsx) con "Home Deko" escrito en el texto visible. No quitarlos.
  - Barra de beneficios: con "Cuotas sin interés" prendido (Configuración → Precios) muestra "N cuotas sin
    interés" en lugar de "Pago seguro con tarjeta"; apagado, queda como siempre.
- Menú hamburguesa con categorías (acordeón con subcategorías) e información (envíos, cómo comprar, contacto…).
- **Fechas especiales** (rama `fechas-especiales`, `20261215000001_fechas_especiales.sql` +
  `20261216000001_fechas_especiales_banners_logo.sql`): temas de temporada en la tienda. Los maneja solo el
  desarrollador (tarjeta en Apariencia; `can_manage_appearance()`).
  - 14 temas DISEÑADOS en el código (`src/lib/seasonal-themes.ts`: catálogo, fechas sugeridas por año —tercer domingo,
    Pascua, CACE—, estado, tema vigente, vencimiento de la caché, cuenta regresiva de la promo; tests en
    `seasonal-themes.test.ts`). Para sumar un tema: su key en `SEASONAL_THEME_KEYS` + catálogo, estilo de la franja
    (`theme-strip.tsx`), partículas (`theme-motion.tsx`), banderines si van (`theme-hanging.tsx`), pie
    (`theme-footer.tsx`) y su calcomanía/marco en `globals.css`.
  - Base: `seasonal_themes` (una fila por key: `is_enabled`, `starts_on`/`ends_on` días de Argentina, `message` ≤ 80,
    `logo_path` en `temas/` del bucket; sin fila = apagado). Todos leen; nadie escribe directo: `save_seasonal_theme()`
    (definer, `can_manage_appearance()` primero; `HD422` sin fechas; `HD409` si se pisa con otro tema prendido, la key
    en DETAIL). `banners.theme_key`: null = de siempre; una key = banner de esa fecha (sin fechas propias, check
    `banners_theme_no_dates`; no cambia de lista: trigger `banners_keep_theme`). Orden y máximo por lista.
  - Datos: `getSeasonalThemes()` (store-data, `STORE_THEMES_TAG`: el vigente + mensaje/fin/logo de cada uno, para la
    vista previa; vence a la medianoche en que un tema empieza o termina; si la lectura falla → sin tema) y
    `getThemeBanners(key)` (`STORE_BANNERS_TAG`). El inicio usa los banners de la fecha si tiene alguno activo; si no,
    los de siempre.
  - Marco: `StoreFrame` envuelve la tienda en `SeasonalThemeFrame` (`theme-context.tsx`): `<div data-tema-frame
    data-tema data-tema-dark>` + contexto (`useSeasonalTheme()`). El contenido va en
    `[data-tema-content]`; las páginas decoradas marcan su `<main data-tema-page>`: inicio (`SeasonalTheme
    variant="home"`) y catálogo, categorías y búsqueda (`variant="catalog"`: menos partículas, sin guirnalda ni Papá
    Noel). `SeasonalTheme`: guirnalda o banderines (inicio), `<canvas>` de partículas con
    `next/dynamic` y el DESFILE de la fecha (`theme-parade.tsx`, SVG propios: Papá Noel en trineo, corazón con alas,
    conejo, globo aerostático, mariposas, avioncitos de papel o avioneta con cartel), que cruza justo debajo del
    encabezado y de la franja (posición calculada en el navegador). Inicio, catálogo y festejo de la compra.
  - **Una sola franja** debajo del menú, en toda la tienda (`StoreStrip`, desde `AnnouncementBar` en `StoreFrame`):
    sin fecha, la barra roja de anuncios; con fecha, `ThemeStrip` (cinta que corre con el estilo de la fecha y los
    anuncios intercalados: "BLACK FRIDAY ✦ ENVÍOS A TODO EL PAÍS ✦ …"; Año Nuevo: "Se acerca 2027 · faltan N días";
    Hot Sale/Cyber/Black Friday: "Termina en 1 d 04:12:33" quieto a la izquierda; con "reducir movimiento", el
    mensaje de la fecha fijo). Mismo alto en los dos casos (44–48 px).
  - En toda la tienda: logo de la fecha (`StoreLogo` en encabezado, menú y pie; fuera del marco, el de siempre),
    adorno sobre el pie (`ThemeFooter`), calcomanía en el botón de WhatsApp (`data-whatsapp-float`) y en el carrito
    (`data-cart-target`; en Navidad, gorro de Papá Noel), emoji en "Agregado al carrito 🎄" (lee `data-tema` del
    marco: el carrito está fuera del contexto) y festejo en `/pedido/[id]` al aprobarse el pago (`PurchaseCelebration`:
    pedido de < 3 h, una vez por pestaña, ~7 s).
  - CSS en `globals.css` ("FECHAS ESPECIALES"): tarjetas = `::before`/`::after` de `[data-card-image]` dentro de
    `[data-tema-page]` (los recuadros de descuento van con `z-[3]`). Temas oscuros: variables SOLO en
    `[data-tema-content]:has([data-tema-page])` (encabezado y pie quedan como siempre); el banner conserva sus colores
    (`data-tema-keep`); en las tarjetas el rojo pasa a `#ff5a5b` con texto oscuro encima (contraste AA).
  - Accesibilidad: nada se mueve con `prefers-reduced-motion`; la franja se frena con el mouse o el foco del teclado.
    **Sin botón de pausa** (decisión de Leo, 10/12/2026).
  - Panel: cada fecha ("Editar") tiene prendido/fechas/mensaje, "Logo de la fecha" (`ImageField`, `temas/<uuid>`; al
    cambiarlo se borra el viejo) y "Banners de esta fecha" (la misma `BannerList`; "Nuevo banner para esta fecha" →
    `/admin/apariencia/banner/nuevo?fecha=navidad`).
  - **Cartel de cupón** (rama `cartel-cupon-fecha`, `20261217000001_cartel_cupon_fecha.sql`): los DUEÑOS crean el cupón
    en Cupones; el DESARROLLADOR lo elige en Apariencia → la fecha → "Cupón del cartel" (`seasonal_themes.coupon_id`,
    `set_seasonal_theme_coupon(key, coupon_id)`, definer con `can_manage_appearance()`; `save_seasonal_theme` no cambió).
    Tienda: `getThemeCoupon()` (store-data, lee `admin_coupons` con la clave del servidor; null si no hay fecha, el
    cupón no está `active` o el descuento general no permite cupones; caché de 1 min + `STORE_THEMES_TAG`, que también
    renuevan las acciones de Cupones) → `ThemeCouponOffer` en `StoreFrame` (toda la tienda menos `/finalizar-compra` y `/pedido`, `themeCouponHiddenOn`; `seasonal/theme-coupon-offer.tsx`): cartel a
    los 1,5 s una vez por fecha y cupón (`hd_cartel_<fecha>_<código>`), "Activar cupón" guarda `hd_cupon`
    (`cart/coupon-store.ts`); si lo cerró, pastilla abajo a la izquierda que se sacude 4 veces (`animate-coupon-nudge`). Carrito: `quoteActiveCoupon` (misma
    `coupon_quote`; solo acepta el cupón del cartel de HOY, por eso no gasta el límite de intentos) → fila "Cupón X −$"
    y total en 1 pago (`cart/active-coupon.tsx`). Checkout: lo aplica solo al entrar; "Quitar" lo desactiva; se borra
    al aprobarse una compra. Reglas y textos: `src/lib/theme-coupon.ts` (+ tests). Cupones muestra "En el cartel de
    Navidad". En local, `THEME_COUPON_PREVIEW=CODIGO` simula el cupón del cartel (sin la base). Test SQL: `supabase/tests/cartel_cupon_fecha.sql` (rollback; no consume números ni códigos).
  - Ver un tema: `/?tema=navidad` (cualquier visitante, solo decoración en esa pestaña, con sus banners; cartel "Vista
    previa · Salir"; `?tema=no` la quita) o `THEME_PREVIEW=navidad` en `.env.local`. Textos de la tienda sin marcas
    de la CACE ("Semana Hot", "Semana Cyber").

### Catálogo y producto
- Catálogo por categorías, con buscador, filtros y orden. Cada color o medida con su propio stock.
- **Sin stock, sin venta**: una variante en 0 no se puede comprar. En los listados, los sin stock van siempre al final.
- **Categoría oculta → sus productos no se ven en la tienda** (catálogo, búsqueda, inicio y página de producto).
  Lo resuelve la vista `store_products`: toda lectura pública de productos pasa por ahí. Sin categoría = se ve.
- **Subcategorías** (rama `subcategorias`, `20261210000001_subcategorias.sql`): un solo nivel.
  - `categories.parent_id` (null = principal). Trigger `categories_check_level`: la principal tiene que ser principal
    (`subcategoria_anidada`) y una categoría con hijas no puede pasar a ser subcategoría (`categoria_con_hijas`);
    check `parent_id <> id`; `on delete restrict`. `sort_order` se ordena por grupo (principales entre sí,
    subcategorías dentro de su principal); `reorder_categories(ids)` recibe un grupo.
  - Reglas puras en `src/lib/categories.ts` (+ tests): `buildCategoryTree`, `categoryIdsFor` (la principal incluye
    sus subcategorías), `storeTree` (la tienda: subcategorías con productos publicados; principales con algún
    producto propio o de sus hijas), `parentError` (misma regla que el trigger), `categoryLabel` ("Cocina › Utensilios").
  - `store_products`: subcategoría visible con principal oculta → sus productos no se ven; `search_text` suma el
    nombre de la principal. Se recrea con `create or replace` (mantiene `security_invoker` y los permisos).
    Test SQL: `supabase/tests/subcategorias.sql` (begin…rollback; no crea pedidos).
  - Tienda: `getCategoryTree()` (store-data.ts) alimenta el mega menú de PC (`category-bar.tsx` + `mega-menu.tsx`:
    hover con 150 ms de demora o clic, Escape devuelve el foco, clic afuera, `aria-expanded`/`aria-controls`; una
    principal sin subcategorías es un link directo), el acordeón del menú ☰ (`store-menu.tsx`), los chips
    (`catalog/category-chips.tsx`) y el inicio (solo principales).
  - URLs: `/categorias/cocina` (principal + sus subcategorías) y `/categorias/cocina/utensilios` (canonical propio).
    `/categorias/utensilios` → **308** a la anidada (`permanentRedirect`; va antes de cualquier `<Suspense>` para que
    sea un 308 real). Slugs únicos en toda la tabla (si choca: `utensilios-2`). `/sitemap.xml` (src/app/sitemap.ts)
    lista principales, subcategorías anidadas, productos y páginas de ayuda.
  - Panel: árbol con arrastrar (⠿) y ↑ ↓ en el celular; "+ Subcategoría en …"; diálogo con "Pertenece a" (la foto de
    portada solo en principales); eliminar con productos/subcategorías → elegir a dónde moverlos. Productos:
    `CategoryPicker` (src/components/admin/category-picker.tsx) con buscador agrupado y "+ Crear 'X' en Cocina"
    (`createSubcategory`); filtro del listado (una principal incluye sus subcategorías) y "Mover a…".
  - Caché: toda acción de categorías llama a `updateTag(STORE_CATEGORIES_TAG)` y `updateTag(STORE_PRODUCTS_TAG)`.
- Catálogo (paso 2, implementado): `/productos`, `/categorias/[slug]`, `/categorias/[slug]/[sub]` y `/buscar?q=` comparten `CatalogView`
  (`src/components/store/catalog/`). Estado en la URL (`?orden=&min=&max=&pagina=`, + `q` y `categoria` en
  `/buscar`), parseado en `src/lib/catalog-params.ts`. 24 por tanda; "Ver más" es un link a `?pagina=N`.
  Búsqueda sobre `store_products.search_text` (nombre + categoría + principal + códigos de barras, sin tildes).
- Tarjeta de producto (`product-card.tsx`): descuento en un recuadro junto al precio (no sobre la foto) como "-10% OFF"
  ("-10%" por debajo de 640 px; redondeado) o "Hasta -20% OFF" si las variantes
  ahorran distinto (`discount_percent_max/min` de la vista); "¡Últimas unidades!" si quedan 1 o 2 en total
  (`few_left`, un sí/no: la tienda nunca muestra el número de unidades). Lo que cambie el stock (también las
  ventas web del paso 4) tiene que llamar a `updateTag(STORE_PRODUCTS_TAG)` para que la etiqueta se actualice.
- Fotos grandes; al elegir un color se muestran sus fotos.
- Página de producto (paso 3, implementado): `/productos/[slug]` (`src/components/store/product/`). Busca primero en
  `store_products` (borrador solo para admins; archivado o categoría oculta → 404). Galería (deslizar en celular,
  miniaturas + lupa en PC, pantalla completa), opciones en orden (un valor sin stock con lo ya elegido: tachado y
  deshabilitado), cantidad con tope `stock − lo que ya está en el carrito`, envío/retiro de Configuración, WhatsApp
  con el producto, "Productos relacionados" y JSON-LD `Product`. Envío y devoluciones del JSON-LD:
  `offerPolicies()` (`src/lib/product-offer-policies.ts`); si cambia `/cambios-y-devoluciones`, cambiarlo también ahí.
- **Precio por variante: vista `store_variants`** (`final_price` con el descuento vigente, misma regla que
  `store_products`). Es la única fuente de precios de la tienda: página de producto, carrito y checkout.
- **Precio en 1 pago (contado) y precio de lista (cuotas)** (ramas `precios-contado` → `precios-recargo`):
  - El precio cargado (`base_price` / `product_variants.price`) es el **precio en 1 pago (contado)**. Es el que se
    cobra hoy. Las **ofertas** se aplican sobre él como siempre (`final_price` de `store_variants`).
  - **Lista** = contado SIN oferta × (1 + recargo/100) (`store_settings.list_surcharge_percent`, "% recargo para
    precio de lista (cuotas)" en Configuración → Precios), a centavos (sin redondear a centenas). No cambia con la
    oferta. Ej.: 38.000 con 24 % → 47.120. Con 0 % → lista = contado y no se muestra "Precio de lista".
  - **Una sola regla**: `getPrices()` / `listPrice()` / `cartTotals()` en `src/lib/pricing.ts` (tienda, carrito,
    panel). La base no calcula la lista.
  - **PENDIENTE (después del merge de `precios-recargo`)**: migración que borre `store_settings.cash_discount_percent`,
    `cash_price()` y `cash_price_at()` (quedaron sin uso; no se borraron antes para no cortar la versión publicada).
  - **Cobro**: `create_order` cobra `final_price` (precio cargado con la oferta, calculado en la base; nunca lo que
    manda el navegador) y los cupones se aplican sobre ese mismo precio. `getCartLines` devuelve `unitPrice` (= contado)
    y `unitPriceBefore` (precio cargado si hay oferta) + `pricing` para los totales del carrito. Tests de monto con los
    mismos números: `src/lib/pricing.test.ts` y `supabase/tests/precio_contado.sql` (begin…rollback; consume 1 número
    de pedido y 2 códigos de barras).
  - **Forma de pago en el checkout** (rama `checkout-cuotas`, `20261209000001_checkout_cuotas.sql`): bloque "Forma de
    pago" en el resumen (`src/components/store/checkout/payment-plan.tsx`), solo con las cuotas prendidas: "1 pago"
    (contado, por defecto) o "Cuotas sin interés" (lista) con N = 3/6/9/12 hasta `installments_max`
    (`installmentChoices()`). El total dice "Total en 1 pago" o "Total en N cuotas". **Cupones solo para 1 pago**: con
    un cupón aplicado, la opción de cuotas queda deshabilitada con el aviso; aplicar un cupón vuelve a 1 pago.
  - `orders.payment_plan` ('single' | 'installments', default 'single') + `orders.installments` (null en 1 pago).
    `create_order(p jsonb)` (una sola función, misma firma) recibe `payment_plan` e `installments`, valida contra
    Configuración (`cuotas_no_disponibles`, `cuotas_invalidas`, `plan_invalido`, `cupon_solo_1_pago`) y calcula:
    1 pago = `final_price`; cuotas = `round(price × (1 + recargo/100), 2)` (= `listPrice()`; `unit_price_before` null).
    El envío se suma igual (sin recargo). Sin `payment_plan` → 1 pago. Tests: `src/lib/pricing.test.ts`,
    `src/lib/checkout-schema.test.ts` y `supabase/tests/checkout_cuotas.sql` (begin…rollback; consume 3 números de
    pedido y 2 códigos de barras).
  - Panel → Pedidos: "1 pago" / "N cuotas" en la lista (debajo del total) y en el detalle (Pago → Forma de pago y
    "Total en …"). Mails: fila "Forma de pago" ("6 cuotas sin interés de $ …") en el detalle del pedido.
  - **PENDIENTE (Getnet)**: el intent manda SOLO `orders.total` (en cuotas ya es el precio de lista). Para fijar la
    cantidad de cuotas falta confirmar el formato con Getnet: `installmentsForIntent()` en
    `src/lib/payments/getnet.ts` (TODO, hoy devuelve `{}`). **Hasta entonces, "Cuotas sin interés" APAGADO en
    Configuración.**
  - Cuotas: `installments_enabled` + `installments_max` (3/6/9/12). En productos y carrito se muestran
    ("Hasta N cuotas sin interés de $ lista/N": N es el máximo global) **solo si alguien las puede cobrar** (Getnet o
    MP con su interruptor; ver "Pagos según el plan"). En el checkout el cliente elige 1 pago o cuotas.
  - **Bloque de precio único**: `<PriceBlock variant="card" | "product" | "cart" | "total">` en
    `src/components/store/price-block.tsx` (con `getPrices()`), en tarjeta, página de producto, carrito y checkout.
    Línea 1: contado grande, SIEMPRE en el rojo de la marca (`--brand` #c92728: 5,5:1 contra el blanco, pasa AA);
    con oferta, al lado y centrado un recuadro rojo con texto blanco (esquinas de 4 px: "-10% OFF", "-20% BLACK
    FRIDAY"; en la tarjeta por debajo de 640 px "-10%"; si no entra, baja entero al renglón siguiente) y, en el
    renglón de abajo, el contado sin oferta tachado, gris y más chico (rama `precios-rojos`).
    **"Sin interés" solo con recargo 0 %** (rama `precios-cuotas-claras`, 14/12/2026: con recargo, 6 × cuota daba más
    que el precio grande y parecía interés encubierto; además, riesgo de publicidad engañosa). Una regla:
    `installmentsInterestFree()` en `pricing.ts`. Con recargo > 0: "en 1 pago" gris después del precio grande y del recuadro de la oferta (si no entra, baja él, no el recuadro) y debajo
    "o hasta {N} cuotas de $ {cuota} (precio de lista $ {lista})" (sin cuotas: solo "Precio de lista $ {lista}");
    carrito "o hasta {N} cuotas de $ {cuota} (total $ {lista})"; checkout "En cuotas (precio de lista)"; barra de
    beneficios "Hasta N cuotas con tarjeta". Con recargo 0: como antes, "Hasta {N} cuotas sin interés de $ {cuota}".
    Mails: siempre "N cuotas de $ …". Checkout: el selector "Forma de pago" (ver arriba). Tarjeta compacta (rama
    `tarjeta-compacta`): nombre de 1 o 2 renglones sin alto fijo (la fila se alinea con el botón `mt-auto`), nombre →
    precio 4 px, precio → lista 2 px, lista → botón 8–10 px. "Precio sin
    impuestos nacionales" y JSON-LD usan el contado. El filtro de precio del catálogo es en contado, sin conversión.
  - Ver la tienda con otro recargo **en local sin tocar producción**: `PRICING_PREVIEW=24,6` en `.env.local` (24 % y 6
    cuotas; `pricingFrom()` en `store-settings.ts`, se ignora en producción). Solo cambia lo que se MUESTRA.
- **Descuento general** (rama `pagos-y-descuento-general`, `20261211000001_pagos_y_descuento_general.sql`): Black
  Friday, aniversario, etc. Configuración → Precios (lo ven los dueños).
  - `store_settings`: `global_discount_enabled` (apagado), `_percent` (1 a 90, entero), `_label` (≤ 20, opcional),
    `_starts_on` / `_ends_on` (días de Argentina, opcionales: de 00:00 a 23:59; check fin ≥ inicio) y
    `coupons_during_global_discount` (apagado).
  - **Una sola regla en la base**: `global_discount_percent()` (el % vigente hoy, o 0). `store_variants` y
    `store_products` (recreadas con `create or replace`: mantienen `security_invoker` y permisos) dan
    `final_price` = el MENOR entre la oferta del producto y precio × (1 − %/100): **gana el mayor descuento, nunca
    se suman**. Columnas nuevas al final: `discount_source` (`product | global`) y `discount_label`.
    `discount_active` = oferta o general. `price` no cambia → la **lista y las cuotas no cambian**. `create_order`
    no cambió: cobra `final_price` igual que antes, así lo que se ve y lo que se cobra coincide.
  - **Cupones**: con el general vigente, `coupon_quote` devuelve `descuento_general` (aviso en el carrito y en el
    checkout en lugar del campo). Con "Permitir cupones" prendido, el cupón va sobre el precio con descuento
    (porcentaje sobre `final_price`; monto fijo sobre el subtotal), sin la regla del mejor precio.
  - App: `src/lib/global-discount.ts` repite la regla (vigencia, precio a centavos, etiqueta
    `percentOffLabel(%, label)` → "-20% OFF" o "-20% BLACK FRIDAY"; con `short`, "-20%") para la caché, los textos y los tests
    (`global-discount.test.ts`). Tarjeta y página: badge con la etiqueta; carrito y checkout: el descuento en cada
    línea (`lineDiscountTag()`).
  - **Caché**: guardar Configuración llama a `updateTag` de configuración y productos. Para el cambio por fecha, las
    funciones con precios usan `cacheLife(await priceCacheLife())`: una hora, o hasta la medianoche de Argentina en
    que el descuento empieza o termina (`secondsUntilGlobalDiscountChange()`). El cobro no depende de la caché.
  - En local: `DISCOUNT_PREVIEW=20,BLACK FRIDAY` simula el descuento (solo lo que se MUESTRA; en local
    `create_order` cobra lo de la base). Nunca tocar `store_settings` de producción para probar.
  - Verificación antes del push: huella md5 de las dos vistas antes/después de la migración, en una transacción que
    se deshace (con el descuento apagado, idénticas: 85 productos y 113 variantes el 29/11/2026).
  - Ojo: `npx supabase db query --remote --read-only` sobre `store_products` / `store_variants` falla con "permission
    denied for function global_discount_percent" (el usuario de solo lectura de la CLI no tiene `execute`). La tienda
    no se ve afectada (`anon`, `authenticated` y `service_role` sí lo tienen); para consultar a mano, leer las tablas. Test SQL: `supabase/tests/descuento_general.sql`
    (begin…rollback; consume 2 números de pedido y 2 códigos de barras).

### Carrito, checkout y envío
- **Botón rápido en la tarjeta de producto** (`ProductCard`: inicio, catálogo, categorías y búsqueda):
  - Producto con **una sola variante**: "Agregar" lo suma al carrito, con el aviso "Agregado ✓".
  - Con **varias variantes**: "Ver opciones" lleva a la página del producto.
  - **Sin stock**: sin botón.
  - Botón con texto en todos los tamaños, debajo del precio (no tapa la foto).
- **Precios para clientes sin ",00"**: `formatPrice` (tienda, carrito, checkout, pedido y mails); el panel sigue con
  `formatARS`. "Precio sin impuestos nacionales" opcional en Configuración (`store_settings.show_price_without_taxes`
  y `national_tax_percent`), en la página del producto.
- **Carrito (paso 3, implementado)** — `src/components/store/cart/`:
  - El navegador guarda SOLO `{ variantId, qty }` en localStorage (`hd_carrito`). Nombre, foto, precio y stock
    los arma siempre el servidor con `getCartLines` (`src/app/(tienda)/actions.ts`, lee `store_variants`), que
    además ajusta: sin stock / despublicado → se saca con aviso; bajó el stock → se baja la cantidad.
  - `CartProvider` (en `StoreFrame`): un solo panel y un solo aviso para toda la tienda. Al agregar: botón
    "Agregado ✓", la foto vuela al ícono (`data-cart-target`), rebote y el número sube, aviso de 3 s bajo el
    carrito (región `role="status"` para lectores de pantalla). Con `prefers-reduced-motion`: solo el aviso.
  - "Iniciar compra" lleva a `/finalizar-compra` (checkout del paso 4).
- Carrito y checkout con **Mercado Pago (Checkout Pro)**. El pedido se confirma **solo por el webhook**,
  consultando el pago a la API de Mercado Pago (nunca confiar en la redirección), y el stock se descuenta
  con `adjust_stock` (`venta_web`).

### Checkout y pedidos (paso 4, implementado)
- `/finalizar-compra` (`src/components/store/checkout/`): datos (nombre, email, teléfono), entrega (envío con
  calle y número, piso/depto opcional (`ship_apartment`, 40), ciudad/provincia/CP e indicaciones opcionales
  (`ship_notes`, 150; se ven en el rótulo, el detalle, los mails y la lista de preparación) o retiro), resumen y aceptar Términos. zod compartido en `src/lib/checkout-schema.ts`.
  Datos del cliente recordados en `localStorage` (`hd_datos_compra`).
- Server Action `startCheckout` (`finalizar-compra/actions.ts`): `create_order` → preferencia de MP con lo
  **guardado en el pedido** → `init_point`. API REST directa (sin SDK) en `src/lib/mercadopago.ts`.
- Preferencia: `external_reference` = id del pedido · `back_urls` a `/pedido/{id}?t={token}` + `auto_return` **solo con
  https**: MP rechaza `localhost`/`127.0.0.1` en `back_urls`. En local se omiten y el cliente vuelve con "Ver el estado de
  mi último pedido" en `/finalizar-compra` (link guardado antes de ir a MP) · `notification_url` = `notificationBaseUrl()`
  + `/api/mercadopago/webhook`, también solo si es https (si no, vale la URL del panel de Webhooks) · **vence a las 2 h**
  · **sin efectivo** (ticket/atm excluidos: quedan pendientes días).
  **Con credenciales de PRUEBA no se manda `payer.email`**: si el email del formulario es de una cuenta real de MP, el
  pago falla con "Una de las partes con la que intentás hacer el pago es de prueba"; sin email, el comprador de prueba
  se identifica en MP. En producción sí se manda. Lo decide `isTestCredentials()` (`src/lib/mercadopago.ts`): token
  `TEST-…`, o cuenta con la marca `test_user` según `/users/me` (las credenciales de un vendedor de prueba empiezan con
  `APP_USR-` como las reales); se averigua una vez por arranque del servidor y en desarrollo se ve en la consola
  (`[checkout] Mercado Pago en modo PRUEBA`). El email del cliente se guarda igual en el pedido.
  Si MP rechaza la preferencia, la consola del
  servidor muestra `[mercadopago] preferencia rechazada: status … — mensaje | causas` (nunca token ni headers).
- Tablas `orders` (también es la tabla de VENTAS: `channel`, `payment_method`, `created_by`) y `order_items` (foto de
  nombre, variante, imagen y precio). Estados: `payment_status` (pending/approved/rejected/cancelled) y
  `fulfillment_status` (awaiting_payment → paid → preparing → shipped/delivered o ready_for_pickup/picked_up; cancelled).
  `discount_total` + `coupon_code` (+ `coupon_id`) los llena el paso 7 (ver "Cupones"). Número amable `order_number` desde 1001.
- RLS: admins leen todo, clientes solo lo suyo (`customer_id`, paso 6). **Nadie escribe salvo el servidor** con
  service_role. `create_order(jsonb)` y `apply_order_payment(...)` son `security invoker`, solo `service_role`.
- `create_order`: precios de `store_variants` (exige producto `active`: con service_role no hay RLS), envío y datos del
  local de `store_settings`, verifica stock (errores `sin_stock` / `no_disponible`). No descuenta.
- Webhook `src/app/api/mercadopago/webhook/route.ts`: firma `x-signature` (HMAC, `timingSafeEqual`) → `getPayment` →
  `apply_order_payment` → `revalidateTag(STORE_PRODUCTS_TAG, { expire: 0 })` (en Route Handlers no hay `updateTag`).
  Formato IPN viejo (`topic`/`id`) → 200 sin procesar; en el panel de MP se activa **solo Webhooks**.
  `/api/mercadopago` está en `ALWAYS_PUBLIC_PATHS` (si no, el modo construcción lo reescribe a "Muy pronto").
- `apply_order_payment` (idempotente, `for update`): control de monto con `transaction_amount` (sin intereses de
  cuotas) y `currency_id = ARS`; si no coincide → `needs_review` + `review_reason`, sin aprobar ni descontar. Un aviso
  viejo de otro intento no baja un pedido aprobado; un reembolso del mismo pago → cancelado + `needs_review` (el stock
  no se toca solo: devolverlo es el paso 5).
- **Última unidad (decisión: opción A)**: se revisa el stock al crear el pedido y al aprobarse se descuenta todo o nada
  (variantes bloqueadas en orden de id). Si ya no alcanza → `stock_issue` = **"Pagado sin stock"** en el panel: los
  dueños devuelven el dinero desde MP u ofrecen otro producto. Sin reservas ni reembolso automático.
- `/pedido/[id]?t=token`: link secreto para invitados. Desde el paso 5 el token se **deriva** del id
  (HMAC-SHA256 con `ORDER_LINK_SECRET`, 43 caracteres): el servidor lo puede rearmar para los mails y el WhatsApp
  (`customerOrderUrl()`). El id lo genera `startCheckout` y viaja en `create_order` (`p ->> 'id'`). En la base solo el
  sha256 en `access_token_hash`, que ni los admins leen por la API. Token incorrecto → 404. Estados: aprobado (vacía el carrito una vez por pedido),
  confirmando (se actualiza cada 5 s ~1 min), en revisión, rechazado/cancelado/vencido ("Volver a intentar").
  `referrer: no-referrer`. El último link queda en `localStorage` (`hd_ultimo_pedido`).
- Panel `/admin/pedidos` (grupo VENTAS): ver "Pedidos en el panel (paso 5, implementado)". Contador del menú =
  pagados para preparar + para revisar.
- **Pruebas en local**: navegar en `localhost:3000` (sesión de admin) y solo el webhook por túnel:
  `cloudflared tunnel --url http://localhost:3000` → su URL en `MERCADOPAGO_NOTIFICATION_URL_BASE` y en el panel de
  Webhooks de MP (modo prueba). Las pruebas de SQL de pedidos consumen números de `order_number` (no vuelven atrás):
  antes del lanzamiento, si no hay pedidos reales, se puede reiniciar a 1001.
- El cliente elige la entrega:
  - **Envío a domicilio: $ 20.000** fijo, a cualquier zona del país, sin conexión con ningún transporte.
    El negocio despacha y carga el código de seguimiento. **Transporte todavía sin definir**: no nombrar
    ninguna empresa (Correo Argentino u otra) en la tienda ni en los legales hasta que los dueños lo confirmen.
  - **Retiro en el local: gratis**, mostrando dirección y horarios.
  - **Envío gratis desde un monto** (rama `envio-gratis`, `20261214000001_envio_gratis.sql`, Configuración → "Envío,
    retiro y cambios", lo editan los dueños): `store_settings.free_shipping_enabled` (apagado) + `free_shipping_min`.
    **Una sola regla en la base**: `shipping_cost_for(entrega, subtotal)` (invoker, solo `service_role`), la usan
    `create_order` y `coupon_quote`. El monto se compara con los productos a **precio de 1 pago (contado, con ofertas),
    ANTES del cupón** (decisión de Leo, 05/12/2026): vale igual en cuotas y un cupón no le quita el envío gratis. Un
    cupón de envío gratis con el envío ya gratis → `sin_efecto`. La misma regla para mostrar: `src/lib/shipping.ts`
    (`shippingCostFor`, `freeShippingProgress`, tests) + `shippingFrom()` / `freeShippingFromText()` en
    `store-settings.ts`. Tienda: barrita "Te faltan $ X para el envío gratis" (`cart/free-shipping-bar.tsx`) en el
    carrito y el checkout, "Envío gratis desde $ X" en la barra de beneficios, el producto, Cómo comprar, Envíos,
    Preguntas frecuentes y Términos. Un pedido con envío $ 0 dice "Gratis" (página del pedido, panel y mails).
    Test SQL: `supabase/tests/envio_gratis.sql` (begin…rollback; consume 7 números de pedido y 2 códigos de barras).
- **Total del pedido, calculado SIEMPRE en el servidor** (nunca confiar en lo que mande el navegador):
  productos − cupón + envío (envío = $ 0 si es retiro). El costo de envío se lee de `store_settings` en el
  momento del pago y **se guarda en el pedido** (igual que los precios de cada ítem), así cambiarlo después en
  Configuración no afecta los pedidos anteriores.
- **Compra como invitado** (nombre, email, teléfono, dirección si es envío) y **cuenta opcional**
  (Google en un clic) con "Mis pedidos" y el estado.
- **Paso 6 (cuenta del cliente): al iniciar sesión, el carrito del navegador NO se pierde.** Se conserva tal
  cual; si la cuenta llegara a guardar un carrito propio, se combinan (sumando cantidades, con el tope del stock).
  Hoy la cuenta NO guarda carrito: vive solo en `hd_carrito` y entrar/salir no lo toca.

### Cuenta del cliente (paso 6, implementado)
- `/mi-cuenta` (`src/app/(tienda)/mi-cuenta/`, componentes en `src/components/store/account/`). Sin sesión:
  ingreso con Google (`GoogleSignInButton` con `onSignedIn`) o con código por email (`sendLoginCode` →
  `signInWithOtp`, `verifyLoginCode` → `verifyOtp` tipo `email`). Si no existe la cuenta, se crea sola.
  `?volver=` validado con `safeReturnPath()` (solo rutas de la tienda). Con sesión: Mis pedidos, Mis datos,
  Cerrar sesión (→ `/`) y Eliminar mi cuenta.
- **Mails de los códigos**: los manda Supabase Auth por el **SMTP de Resend** (configurado en el panel de
  Supabase: `smtp.resend.com:465`, usuario `resend`, clave propia "Supabase Auth"). Plantillas "Magic Link" y
  "Confirm signup" con `{{ .Token }}`. Código de 6 dígitos, vence a los 600 s. El límite de Resend (100/día en el
  plan gratis) lo comparten con los mails de pedidos.
- Datos de la cuenta: columnas en `profiles` (`phone`, `ship_address`, `ship_apartment`, `ship_city`,
  `ship_province`, `ship_postal_code`, `ship_notes`). `authenticated` solo tiene UPDATE por columna de esas +
  `full_name` (nunca `role`). Validación compartida: `src/lib/account-schema.ts` (reusa las reglas de
  `checkout-schema.ts`). Lectura: `getMyAccount()` (`src/lib/account.ts`, `cache()`, en `<Suspense>`).
- **Mis pedidos** (`getMyOrders(userId)`): cliente de sesión + `.eq("customer_id", userId)` (obligatorio: a un admin
  el RLS le deja ver todo). No muestra intentos de pago vencidos sin pagar. El detalle es la misma
  `/pedido/{id}?t=…` (el token se deriva del id con `orderToken()`). Estado corto: `customerOrderStatus()`.
  Cada pedido es una tarjeta: si está **en camino**, empresa + código con "Copiar" + "Seguir mi envío"
  (`trackingFor()` de `carriers.ts`, igual que la página del pedido); si está **listo para retirar**, la dirección
  y los horarios guardados en el pedido (`pickup_address` / `pickup_hours`).
- **Pedidos de invitado**: `link_my_guest_orders()` (security definer) asigna `customer_id` a los pedidos sin dueño
  con el mismo email, **solo si el email está verificado**. Se llama en cada ingreso (idempotente).
- **Checkout con sesión**: `startCheckout` guarda `customer_id` = id de la sesión (nunca del formulario).
  El formulario se completa con la cuenta (lo que falte, de `hd_datos_compra`), no escribe `hd_datos_compra`, y
  "Guardar estos datos en mi cuenta" actualiza el perfil (la dirección solo si eligió envío).
- **Eliminar mi cuenta** (Ley 25.326): `deleteMyAccount()` con el id de la sesión → `auth.admin.deleteUser`.
  `profiles` se borra en cascada; los pedidos quedan con `customer_id` en null (FK `on delete set null`) para la
  contabilidad. Las cuentas admin no se eliminan desde la tienda. Borra también `hd_datos_compra` del navegador.
- `/pedido/[id]` vacía el carrito solo si el pedido aprobado es reciente (< 3 h, el regreso de Mercado Pago):
  abrir un pedido viejo desde Mis pedidos o un mail no borra el carrito actual.
- **Probar como cliente con la tienda sin lanzar**: `STORE_PREVIEW_LOCAL=1` en `.env.local` + `npm run dev`. Solo
  funciona con `NODE_ENV=development` (en Vercel nunca): el proxy deja ver la tienda real a cualquier visitante.
  Para un cliente de prueba, un alias del Gmail de Leo con `+prueba-…` (no está en `admin_emails`).

### Pedidos en el panel (paso 5, implementado)
- Estados: Envío: Pagado → Preparando → Enviado (empresa + código) → Entregado. Retiro: Pagado → Preparando → Listo
  para retirar → Retirado. "Preparando" se puede saltear. **Nunca hacia atrás.** Cancelado solo desde Pagado, Preparando
  o Listo para retirar.
- **Todo cambio pasa por funciones de la base** (`20261128000002_gestion_pedidos.sql`), `security definer` con
  `is_admin()` primero y errores `HD4xx` con el texto para mostrar: `set_order_status` (tabla de transiciones; de
  `shipped` a `shipped` = corregir el seguimiento), `mark_orders_preparing` (en bloque, saltea los que no pueden),
  `cancel_order` (devuelve el stock con `adjust_stock(…, 'cancelacion')` una sola vez: `stock_returned_at`),
  `resolve_stock_issue` (`apply_stock` / `manual` con nota), `resolve_review` (`dismiss` con nota / `approve` solo si
  MP aprobó y el monto no coincidía), `admin_order_counts` (invoker, contadores de pestañas). Con "Pagado sin stock" o
  "Para revisar" no se puede avanzar el estado hasta resolverlos. `apply_order_stock` (todo o nada) es el único
  descuento de stock de un pedido (webhook y resoluciones).
- **Línea de tiempo**: tabla `order_events` (solo admins leen; escriben las funciones y el servidor). `actor_name` se
  copia al crear el evento (profiles solo deja leer el propio). Los mails también quedan (`email_sent` / `email_failed`).
- Empresas: `shipping_carrier` = `correo_argentino | andreani | oca | otra` (+ nombre y link opcional). Links en
  `src/lib/carriers.ts`: Correo Argentino y OCA solo tienen formulario (link a su página + código para copiar);
  Andreani `/envio/{código}` (**confirmar con el primer envío real**). Nombrar la empresa en la página del pedido del
  cliente está bien (es la que se usó); la regla de no nombrar transportes sigue para el resto de la tienda y los legales.
- Lista (`/admin/pedidos`): pestañas con contador (Para preparar · Preparando · Enviados · Para retirar · Entregados y
  retirados · Todos; `?estado=atencion` desde los avisos), búsqueda (n.º, nombre, email), filtro envío/retiro, filtros
  en la URL (`list-params.ts`). Para preparar / Preparando / Para retirar: del más viejo al más nuevo. Avisos arriba:
  "Pagado sin stock" (rojo), "Para revisar" (ámbar) y "cargá el email del negocio" si falta.
- Selección múltiple: **rótulos de envío** (A4 2 × 2, `src/lib/print/shipping-labels.ts`, "empezar en la posición",
  remitente de `senderForLabel()`: "Home Deko" + razón social/dirección/WhatsApp si están) y **lista de preparación**
  (`src/lib/print/picking-list.ts`: resumen "Para juntar" + por pedido, con casillas). Mismo patrón que las etiquetas:
  armado en mm → SVG (`DocPageSvg`) y PDF (`createDocPdf`) iguales, diálogo compartido `PdfPreviewDialog`
  (`src/components/admin/`), que también usa Etiquetas.
- Detalle (`/admin/pedidos/[id]`): tarjeta **"Próximo paso"** arriba (un botón principal según el estado, con
  confirmación), cliente, entrega (copiar datos, seguimiento), pago (n.º de operación de MP), productos, historial y
  "Cancelar pedido" (aclara que el dinero se devuelve desde MP). WhatsApp con mensaje según el estado
  (`src/lib/order-messages.ts`; teléfono → `549…`).
- Nombres, ciudades y provincias se MUESTRAN con mayúscula inicial (`titleCase()` en `src/lib/format.ts`: "de", "del",
  "la"… en minúscula salvo al principio; respeta "McDonald" y siglas cortas). Lo guardado en la base no se toca.
- Cliente (`/pedido/[id]`): pasos (Pago confirmado → Preparando → En camino → Entregado, o retiro), seguimiento con
  "Copiar código" y "Seguir mi envío", y texto de cancelado.

### Mails (paso 5, implementado)
- **Resend** por API REST (`src/lib/email/send.ts`, sin SDK), plantillas HTML con tablas + texto plano
  (`templates.ts`), armado y registro en el historial (`order-emails.ts`, `sendOrderEmails(id, evento)`).
- Disparadores (siempre con `after()`, nunca demoran la respuesta ni tiran error): webhook `approved` → cliente
  "Pago confirmado" + dueños "Pedido nuevo"; webhook `review` → dueños "Para revisar"; "Enviado" (y corrección del
  código) → cliente; "Listo para retirar" → cliente; "Confirmar el pago igual" → como `approved`.
  `Idempotency-Key` por pedido y tipo: un reintento no duplica.
- Email de los dueños = email del negocio de Configuración (`ownersEmail()`); si está vacío, el aviso no se manda
  (consola + historial) y Pedidos muestra el recordatorio. Reply-to de los mails al cliente: ese mismo email (si hay).
- **Diseño** (rama `mails-lindos`): encabezado rojo con el logo BLANCO (`/brand/logo-horizontal-sin-frase-blanco.png`
  por URL absoluta, `emailBrandLinks()` en `order-emails.ts`; en local sin `NEXT_PUBLIC_SITE_URL` va el texto), título
  en serif (Georgia), número de pedido en una pastilla, pasos del pedido (`steps()`), fotos de los productos
  (`order_items.image_path`, .webp: Outlook de escritorio no las muestra y queda el recuadro), total en rojo, código de
  seguimiento grande y un pie con la frase de la marca, la dirección y las redes. Vista previa sin mandar nada:
  `npx tsx --conditions=react-server scripts/preview-emails.ts <carpeta>` (abre los .html en el navegador).
- **Mail del código de ingreso** (Supabase Auth): mismo diseño en `supabase/templates/codigo-ingreso.html`. No lo usa
  el código: se pega a mano en Supabase → Authentication → Emails → Templates ("Magic Link" y "Confirm signup").
- Dominio: `homedekotrevelin.com` verificado en Resend (registros DNS en Vercel: MX + TXT SPF del subdominio `send`,
  TXT DKIM `resend._domainkey`, DMARC recomendado).

### Cupones (paso 7, implementado)
- Migración `20261201000001_cupones.sql`. Tablas `coupons` (código `^[A-Z0-9-]{3,30}$` en mayúsculas, `kind` =
  `percent | fixed | free_shipping`, `value`, `starts_on`/`ends_on` = **días de Argentina** (vale hasta las 23:59 del
  "hasta"), `max_uses`, `one_per_customer` (por email), `min_purchase` (subtotal de productos), `is_active`),
  `coupon_redemptions` (un uso = un pedido APROBADO; `order_id` único; `released_at` al cancelar; `over_limit`) y
  `coupon_attempts` (límite de intentos). Vista `admin_coupons` (usos, total descontado, `status`:
  paused → expired → exhausted → scheduled → active). `orders.coupon_id` (+ `coupon_code` como foto).
- Seguridad: las tablas solo las leen los admins (RLS `is_admin()`); nadie escribe directo. Panel: `save_coupon`,
  `set_coupon_active`, `delete_coupon` (definer, `is_admin()` primero, errores `HD4xx`). Checkout, **solo
  service_role**: `coupon_quote(p)` (calcula sin guardar), `coupon_attempt(key)`, `create_order` (acepta
  `coupon_code`; si ya no vale → excepción `cupon` con el jsonb del motivo en `detail`). `redeem_order_coupon` (interna).
- **Regla del mejor precio** (en `coupon_quote`, la única cuenta; la usan la vista previa y `create_order`): los
  descuentos NUNCA se suman. Porcentaje: por producto, el cliente paga `min(final_price, lista × (1 − p))`; el cupón
  aporta solo la diferencia. Monto fijo: gana la opción más barata entre A (ofertas con su descuento + cupón sobre los
  productos sin descuento) y B (todo a lista − cupón). Envío gratis: descuento = envío (retiro → no aplica). Nunca
  baja de $ 0; si el total daría $ 0 → `total_cero` ("escribinos por WhatsApp": MP no cobra $ 0). El descuento va en
  `discount_total`; `order_items.unit_price` sigue con el precio de la tienda. "Lista" de esta regla es el precio
  cargado sin oferta (no el "precio de lista" de cuotas): el cupón se aplica sobre el precio en 1 pago.
- **Usos**: se cuentan en el webhook (`apply_order_payment` → `redeem_order_coupon`) y en `resolve_review('approve')`,
  NUNCA al crear el pedido. La fila del cupón se bloquea (`for update`): dos aprobaciones simultáneas con el último uso
  se atienden de a una; la segunda **se respeta** (ya pagó) con `over_limit = true` (decisión de Leo) y queda en el
  historial y en la lista. `cancel_order` libera el uso (`released_at`). Un cupón usado no se borra ni cambia código/tipo.
- **Mercado Pago**: con cupón, la preferencia va con UN solo ítem por `orders.total` ("Compra en Home Deko · Pedido
  #N", descripción con el cupón): MP no acepta precios negativos y así coincide con el control de monto. Sin cupón,
  igual que antes.
- Checkout: `CouponField` (`src/components/store/checkout/coupon-field.tsx`) → `checkCoupon` (Server Action) →
  `coupon_quote`. Se vuelve a revisar al cambiar la entrega; si al pagar ya no vale, `startCheckout` devuelve
  `couponError` y el formulario lo quita. **Límite: 10 intentos por minuto por visitante** (`allowCouponAttempt` en
  `src/lib/coupon-rate-limit.ts`: HMAC de la IP con `ORDER_LINK_SECRET`, contado en la base; también cuenta cada pago
  con cupón).
- Textos y formato compartidos: `src/lib/coupons.ts` (mensajes por motivo, estados). Formulario: `src/lib/coupon-schema.ts`.
- Panel `/admin/cupones` (VENTAS): lista con estado, usos ("3 de 50"), descontado, interruptor Activo (optimista) y
  diálogo crear/editar con vista previa en una frase. Se ve "Cupón CÓDIGO" en el detalle del pedido, los mails y la
  página del pedido del cliente. Ayuda: guía `cupones` + preguntas frecuentes.

### Presencia en toda la tienda
- **Botón de WhatsApp flotante** en todas las páginas, con un mensaje ya escrito.
- Redes: **Instagram** (`homedeko.hogar`) y **TikTok**, en el pie de página y el menú.
- Pie de página con los datos del comercio (nombre o razón social, CUIT, dirección) y links a las páginas.

### Páginas de información y legales
Cómo comprar, Envíos y retiros, Cambios y devoluciones, Preguntas frecuentes, Contacto, Sobre nosotros,
Términos y condiciones, Política de privacidad y **Botón de arrepentimiento** (obligatorio en Argentina para
tiendas online). Los textos en un archivo de contenido (como `ayuda.ts`), fáciles de editar.

### Páginas de información + Botón de arrepentimiento (paso 9, implementado)
- Migración `20261203000001_paginas_info_arrepentimiento.sql`. "Sobre nosotros" quedó para más adelante (necesita
  la historia real del negocio).
- `store_settings.dispatch_time` ("Plazo de despacho", texto ≤ 60, opcional): Configuración → páginas, Términos y
  mail "Pago confirmado" ("Despachamos tu pedido en {plazo}"). Vacío = la frase no aparece.
- Páginas en `(tienda)`: `/como-comprar`, `/envios`, `/cambios-y-devoluciones`, `/preguntas-frecuentes` (acordeón con
  `hiddenUntilFound`), `/contacto` (mapa de Google sin clave que se carga recién al tocar "Ver el mapa") y
  `/arrepentimiento`. Textos en `src/content/informacion.ts` con `datosTienda()` (store-settings): lo que falta llega
  null y se omite; **nunca `[COMPLETAR]` en estas páginas ni en el pie** (queda solo en Términos y Privacidad).
  Links en el texto con `[texto](/ruta)` (`RichText`). Componentes en `src/components/store/info/`.
- Navegación (`src/lib/store-nav.ts`): `HELP_LINKS`, `LEGAL_LINKS`, `WITHDRAWAL_LINK`, `CONSUMER_DEFENSE_URL`.
  Pie: Ayuda · Legales (+ botón destacado en rojo) · El local, y "Defensa de las y los Consumidores. Para reclamos
  ingresá aquí". Sin lanzar, el pie muestra solo links de `ALWAYS_PUBLIC_PATHS`. Menú hamburguesa: grupos Ayuda (con
  el botón destacado) y Legales. PC: "Ayuda ▾" y el botón a la derecha de la barra de categorías (va siempre).
- **Botón de arrepentimiento (Disp. 954/2025, deroga la Res. 424/2020)**: link "a simple vista, en lugar destacado y
  en el primer acceso", **sin registración ni trámites** (nombre + email; n.º de pedido y motivo opcionales) y
  **código de identificación dentro de las 24 h por el mismo medio** (se muestra al instante y va por mail). No
  quitar el link del pie, el menú ni el encabezado. La Res. 274/2021 (link a la Ventanilla Federal) figura abrogada
  por la Disp. 890/2025; el link a Defensa del Consumidor se deja igual.
  - Tabla `withdrawal_requests` (código `ARR-XXXXXX`, estados `new | in_progress | resolved | rejected`, `order_id`
    solo si número + email coinciden, `*_email_sent_at`) y `withdrawal_attempts`. Solo admins leen; nadie escribe directo.
  - `create_withdrawal_request(p, key)` (invoker, solo service_role): límite 3 cada 10 min y 10 por día por visitante
    (`visitorKey("arrepentimiento")` en `src/lib/rate-limit.ts`, el mismo HMAC de IP que los cupones) y 3 por día por
    email → `HD429`. Server Action `submitWithdrawal` con honeypot (`website`) → `after(sendWithdrawalEmails)`
    (`src/lib/email/withdrawal-emails.ts`: cliente con el código + dueños con el link al panel).
  - Panel `/admin/arrepentimientos` (pestañas Nuevas · En gestión · Cerradas · Todas) y detalle con "Próximo paso":
    `set_withdrawal_status` (definer, `is_admin()`; no vuelve a `new`; "No corresponde" exige nota). Aviso si el mail
    del código no salió. `admin_home_attention()` suma `pending_withdrawals` (ítem en "Requiere atención").
  - Ayuda: guía `arrepentimientos` + 2 preguntas frecuentes.

### Dominio
- Se construye y prueba con `homedeko.vercel.app`. Cuando esté el dominio final, actualizar: Vercel,
  Supabase (Site URL y Redirect URLs), Google (orígenes y marca), Mercado Pago (URL del webhook)
  y el servicio de emails (verificación del dominio).
- Dominio final: **`https://www.homedekotrevelin.com`** (con www). Ese valor exacto va en `NEXT_PUBLIC_SITE_URL` de
  producción y en la URL del webhook de MP (`https://www.homedekotrevelin.com/api/mercadopago/webhook`).
- Lanzamiento con pagos reales: cambiar `MERCADOPAGO_ACCESS_TOKEN` y `MERCADOPAGO_WEBHOOK_SECRET` por las credenciales
  de producción y configurar el webhook en modo productivo.
- **Hecho el 06/12/2026**: se borraron los 16 pedidos de prueba (#1078–#1106), sus 2 movimientos de stock y las 4
  cuentas de cliente de prueba; la numeración se reinició (`restart with 1001`): el primer pedido real es el #1001.
- Lanzamiento: **compra real con cupón: verificar uso contado, mail, página del pedido y que vuelva al cancelar**
  (pendiente del paso 7: la prueba local del 24/11/2026 no llegó a aprobar el pago, así que esto no se probó en el navegador).

### Ventas: preparado para el futuro Módulo Local
La tabla de pedidos/ventas tiene desde el inicio:
- canal: `web` | `local` (hoy solo `web`)
- medio de pago: `mercadopago` | `debito` | `credito` | `efectivo` | `transferencia`
- creado por (usuario o sistema)
Los reportes del Inicio se calculan sobre esta tabla, así después suman las ventas del local sin cambios.

## Extras futuros (NO implementar: se cotizan aparte)
- **Módulo Local**: venta rápida en el mostrador con escáner, caja diaria (apertura, cierre, arqueo),
  ventas por medio de pago, precio de lista y de contado (descuento por efectivo), empleados con permisos
  limitados (sin ver ingresos ni costos) y reportes del local.
- **App Home Deko**: PWA instalable, escáner con la cámara del celular, notificaciones.
- **Fechas especiales**: calendario de fechas comerciales, avisos en el Inicio, campañas con tema visual (el tema visual del inicio ya está hecho: ver "Fechas especiales"),
  descuentos y resumen de ventas. (Ojo: "Hot Sale" y "Cyber Monday" son marcas de la CACE.)
- Facturación electrónica con ARCA. Envío calculado (Correo Argentino). Carrito abandonado.
  Conteo de inventario. Control de stock activable. Catálogo en Instagram y Google. Reseñas.

## Forma de trabajo
- **Una función por vez**: plan primero (modo plan), implementar, probar en `localhost:3000`, commit.
- Ramas: `git checkout -b nombre-funcion` desde `main` actualizado; nunca trabajar directo en `main`.
- Cierre de cada rama: el commit, el push de la rama y el Pull Request se hacen sin pedírselo a Leo. **El Merge en
  GitHub lo hace siempre y solamente Leo** (nunca mergear ni pushear a `main`). Después del merge: `git checkout main`
  → `git pull`.
- Antes de crear algo grande, proponer el plan y los archivos a tocar.
- Correr `npm test`, `npx tsc --noEmit`, `npm run lint` y `npm run build` antes de cada commit.
- Todo texto visible en la tienda o en el panel es para los dueños o los clientes:
  nunca notas de desarrollo ('lo armamos en el próximo paso', 'TODO', 'placeholder').
  Si algo todavía no existe, usar un texto final y amable pensado para ellos.
  Las notas para Leo van en comentarios del código o en el chat, nunca en pantalla.

## Pruebas y datos reales
- La base es la de **producción**: los dueños ya cargan productos reales.
- Pruebas de SQL dentro de una transacción con rollback.
- Pruebas de punta a punta: solo datos con el prefijo "prueba-", y se borran al terminar.
- Nunca modificar ni borrar datos que no haya creado la prueba. Nunca reiniciar `barcode_seq`.
- Si una prueba necesita crear muchos datos o gasta códigos de barras, avisar antes.

## Conexión con el cerebro y la app TuMarketing
- Este proyecto es una **rama del cerebro de Leo**: `c:\Users\tronc\OneDrive\Desktop\clase Claude\CLAUDE.md`.
  Sus reglas valen acá. Sobre todo: hablarle en español rioplatense, simple, y **NUNCA decir** (ni en textos
  para el cliente, ni en commits, ni en la web) que se usó IA para programar ni que el trabajo llevó poco tiempo.
- Home-deko es cliente de la agencia **TuMarketing**. Las tareas del proyecto viven en la app TuMarketing y se
  usan con el conector "TuMarketing" (herramientas `ver_clientes`, `ver_hoy`, `marcar_estado`,
  `ver_cerebro_cliente`, `guardar_en_cerebro`, `proponer_tarea`).
- **Al empezar a trabajar:** usar `ver_cerebro_cliente` de Home-deko (lo que sabemos del cliente) y `ver_hoy`
  para saber qué tareas hay. Nunca inventar ids: sacarlos de `ver_clientes` / `ver_hoy`.
- **Al terminar una tarea:** marcarla como hecha en la app con `marcar_estado` y avisarle a Leo en una línea
  ("Marqué TM-12 como hecha en la app").
- **Commits:** si el cambio termina una tarea, escribir `cierra TM-<número>` en el mensaje (el número aparece al
  lado de cada tarea en la app). GitHub le avisa a la app y la marca sola.
- Si en la charla surge algo nuevo para hacer que no está en la app, **no crearlo directo**: proponerlo con
  `proponer_tarea`, así Leo o Naty lo aprueban.
- Si se aprende algo importante del cliente (gustos, decisiones, qué funcionó), guardarlo con `guardar_en_cerebro`.
- El tiempo trabajado lo carga Leo con el cronómetro de la app: no hace falta registrarlo.
