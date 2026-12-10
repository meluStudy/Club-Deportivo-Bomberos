# CLAUDE.md · Web del Club Deportivo Bomberos de Madrid

Contexto para trabajar en este proyecto con Claude Code. Léelo entero antes de
tocar nada. Resume lo construido y lo acordado con el club hasta ahora.

## El cliente

- **Club Agrupación Deportiva Atlética Bomberos de Madrid** (nombre comercial
  «Club Deportivo Bomberos de Madrid»). CIF G-79411666. Parque de Bomberos nº 8,
  Calle Pío Felipe s/n, 28038 Madrid. Correo info@clubdeportivobomberos.es.
  Sin teléfono público. Instagram y Facebook en `src/lib/site.ts`.
- La Junta de la Agrupación ya ha aceptado la web. Se publicará en un VPS de
  Hostinger con Coolify (ver `DESPLIEGUE.md`).
- **No inventes contenido**: ni eslóganes, ni cifras, ni nombres, ni horarios.
  Si falta un dato real, usa un texto neutro y pregúntalo. Los textos de la web
  son en castellano de España, claros y sin grandilocuencia.

## Stack y comandos

Next.js 16 (App Router, Server Actions, Turbopack) · React 19 · TypeScript ·
Tailwind CSS 4 (tokens `brand-*` rojo #e10600 e `ink-*` negro) · framer-motion ·
Prisma 6 + PostgreSQL 16 · Stripe · Resend/SMTP · Leaflet · Node 22.

```bash
npm run dev                 # desarrollo en localhost:3000
npm run typecheck && npm run lint && npm run build   # comprobar antes de subir
npm run db:deploy           # aplica migraciones
npm run db:seed             # datos de DEMOSTRACIÓN (solo local y pruebas)
npm run db:seed:produccion  # arranque de la web REAL: admin, 11 secciones y cuotas
npm run db:studio           # ver la base de datos
npx prisma migrate dev --name <cambio>   # tras cambiar prisma/schema.prisma
npm run imagenes            # regenera las ilustraciones provisionales
```

No hay batería de tests en el repositorio: los cambios se verifican con
typecheck, lint, build y probando en el navegador (Playwright si hace falta).

## Ramas y despliegue

- `develop` = web de pruebas, `main` = web real. Se trabaja en `develop`, se
  prueba y, **solo cuando el usuario lo pide**, se pasa a `main`.
- Coolify despliega cada rama en su web; al arrancar se ejecuta
  `npm run db:deploy`, así que las migraciones viajan en el mismo commit.
- **Nunca** subas `.env`, claves, contraseñas ni datos de socios.
- Commits en castellano, describiendo el cambio.

## Estructura

- `prisma/schema.prisma` · modelo de datos. `prisma/migrations/` versionadas.
- `prisma/seed.ts` (demo) · `prisma/seed-produccion.ts` (real) · `prisma/secciones.ts` (las 11 secciones y responsables).
- `src/actions/` · Server Actions (formularios). Patrón: validar, comprobar
  permisos, hacer el cambio y `redirect` con parámetros (`?error=…`, `?ok=…`)
  que la página muestra con `<Alert>`.
- `src/lib/` · lógica: `payments.ts`, `stripe.ts`, `suscripciones.ts`,
  `gastos.ts`, `socios.ts`, `regalos.ts`, `avisos.ts` (correos), `cuentas.ts`,
  `importar-socios.ts`, `estados-tienda.ts`, `auth.ts`, `mail.ts`.
- `src/app/admin/` · panel. `src/app/[eventSlug]/` · microweb de cada evento.
- `src/app/api/tareas/diaria` · tarea programada (protegida con `CRON_SECRET`).
- `src/app/api/webhooks/stripe/[cuenta]` · webhook de cada cuenta de Stripe.

## Perfiles y permisos

- `Role`: `ADMIN` (puede haber varios), `SOCIO`, `PARTICIPANTE`.
- `User.shopManager` · **responsable de tienda** (6 personas): entregas, listas
  de la tienda, recepción de pedidos, cambios de talla, horarios, regalar
  prendas del stock y noticias generales. Pone su teléfono y una nota de
  contacto que ven los socios con algo por recoger.
- `User.managedSectionId` · **responsable de sección**: edita la página de su
  sección («Mi sección»), crea sus eventos y publica noticias de su sección o
  generales. Una persona puede ser a la vez de tienda y de una sección.
- Ser **socio al corriente** no es un rol: es tener una cuota `ACTIVE` no
  caducada (`cuotaAlCorriente` en `lib/socios.ts`).
- Helpers: `requireUser`, `requireAdmin`, `requireStaff`, `requireTienda`,
  `canManageSection`, `isAdmin`, `puedeTienda`.

## Reglas de negocio acordadas

**Precios y pagos**
- Precios con IVA incluido. Precio de socio solo para socios al corriente.
- En cada pago se cobran **gastos de gestión** = comisión de Stripe, calculados
  para que al club le llegue el importe íntegro (`lib/gastos.ts`:
  1,5 % + 0,25 €, y +0,7 % de Stripe Billing en cuotas con renovación
  automática; configurable por variables de entorno).
- **Tres cuentas de Stripe**, una por IBAN: cuotas, eventos y ropa
  (`STRIPE_SECRET_KEY_CUOTAS/_EVENTOS/_ROPA`). Cada pago va a la suya
  (`cuentaDePago`), y los reembolsos salen de la misma. Sin claves, modo demo.

**Tienda**
- Con stock se compra; sin stock se **solicita** y se paga igual (si el producto
  tiene `allowRequests`). Cada prenda es una línea con estado: `LISTA`,
  `SOLICITADA`, `ACEPTADA`, `PEDIDA`, `RECHAZADA`, `ENTREGADA`.
- El administrador acepta (pasa a «Productos a pedir») o rechaza con un motivo
  estándar (`MOTIVOS_RECHAZO`). Al rechazar se devuelve la prenda **y su parte
  de gastos de gestión**, y se avisa por correo.
- **Pedido al proveedor**: lo solicitado + regalos anuales + unidades extra para
  stock. Al llegar se marca qué ha llegado: se asigna a cada persona y se le
  avisa; los extras entran en stock.
- **Cambio de talla**: si aún no se ha pedido, se cambia al momento; si ya está
  en el club o entregada, lo aprueba la tienda solo si hay stock, moviendo el
  stock entre tallas.
- **Entregas**: se marcan varias a la vez y se anota quién recoge
  (`pickedUpBy`). El titular recibe un correo de cada entrega y su perfil
  muestra «Recogido el … por …».
- Todo cambio de stock queda en `StockMovement` (pantalla «Movimientos»).

**Regalo anual**
- Una campaña por temporada (`GiftCampaign`): prenda, fecha límite de talla y
  de recogida. Tienen derecho los socios al corriente de esa temporada.
- La **talla está en el perfil** del socio (`User.shirtSize`), viene en el
  Excel de socios y se usa para el regalo; si la cambia, se actualiza el regalo
  mientras no se haya pedido.
- Quien se hace socio con la campaña avanzada también tiene regalo, con plazo
  propio (60 días por defecto).
- Recordatorios de recogida a 14, 7 y 2 días y de talla a 7 y 2 días. Lo no
  recogido a tiempo pasa al stock de la tienda (tarea diaria o botón).

**Socios y cuotas**
- Cuota anual de enero a diciembre. Quien se da de alta en diciembre paga ya la
  temporada siguiente.
- Socios actuales: pagan por **transferencia** y un administrador los marca al
  corriente en «Socios».
- **Importación** del Excel (CSV) de socios al corriente: crea cuentas sin
  contraseña y envía por tandas (40 por clic, 150 al día) un correo para que la
  creen (enlace válido 14 días). Columnas: nombre, apellidos, email, dni,
  teléfono, fecha de nacimiento, nº de socio, modalidad, bombero, talla y
  **perfil** («administrador», «tienda» y/o la sección que dirige).
- Socios nuevos: enlace `/socios/alta`, pagan con tarjeta y queda una
  **suscripción anual en Stripe** que se cobra cada 1 de enero (quien entra en
  junio paga en junio y vuelve a pagar en enero, y tiene regalo ese año).
- El número de socio se mantiene de una temporada a otra (único por temporada).

**Secciones, noticias y eventos**
- 11 secciones reales con sus responsables en `prisma/secciones.ts`: Ciclismo,
  Baloncesto, Fútbol, CrossFit, Atletismo, Carreras verticales y TCA, Golf,
  Fútbol sala, Montaña, Frontón y Pádel.
- Noticias generales («Club») o de sección. Eventos con microweb propia
  (`/nombre-evento`) y pestañas, etapas con GPX, modalidades de inscripción y
  datos federativos. En enero se abren las inscripciones de la Vuelta/Marcha
  Ciclista.

## Calidad

- Todo debe verse bien en móvil (sin desbordes horizontales) y tablet.
- Accesible: etiquetas en los campos, contraste, `aria-label` en iconos.
- Correos: texto claro, con botón, desde `lib/avisos.ts`; sin proveedor
  configurado quedan registrados en «Correos» del panel.
- Antes de dar algo por terminado: typecheck, lint, build y probarlo.

## Pendiente (diciembre de 2026)

- Montar el VPS de Hostinger con Coolify, las dos bases de datos, los dominios,
  Resend, Stripe y la tarea diaria (`DESPLIEGUE.md`).
- Del club: Excel de socios (con correo, talla y perfil de los responsables),
  precios reales de las cuotas (las de `seed-produccion.ts` son de ejemplo:
  60/40/30 €; no hay pantalla para editarlas), catálogo de ropa con precios de
  socio y no socio (`docs/plantilla-tienda.xlsx`), textos de cada sección.
- Por programar: importador del catálogo de ropa desde la plantilla de Excel.

## Documentos

- `DESPLIEGUE.md` · servidor, Coolify, Stripe, correo, tarea diaria, copias.
- `TRABAJAR-EN-VSCODE.md` · trabajar en local y acceder a la base de datos.
- `DEMO.md` · la demo gratuita (Vercel + Neon).
- `docs/` · presentación, guion, presupuesto y plantillas para el club.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
