# 📑 Contrato de API y Arquitectura — FerroAdmin

> **Tareas:** T01 (versiones 1.x) y **T27** (versión 2.0)
> **Versión:** 2.0 · **Autor:** Carlos Adrian Zapata · **Fecha:** 2026-11-21 (v1.2: 2026-11-17, v1.1: 2026-11-13, v1.0: 2026-11-06)
> **Estado:** 🟡 En revisión. Ver [§10 Revisión del equipo](#10-revisión-del-equipo)

**Cambios en la v2.0 (tarea T27).** El cliente amplió el alcance y el contrato incorpora el plan de trabajo v2 (tareas T27 a T67). La versión es mayor porque los **roles** cambian el acceso a endpoints que ya existen (§9). Lo que trae:

- **Roles y permisos:** Administrador y Empleado, con una matriz de accesos (§4.5). Aparecen los errores `SIN_PERMISO` y `CUENTA_INACTIVA` (§3.3), y `/api/auth/me` devuelve el rol y los permisos.
- **Registro** con la pregunta "¿Eres empleado?" y solicitud de Administrador (§5.3, §5.7).
- **Módulos nuevos:** Ventas (POS) con descuentos y anulación, Pedidos a proveedores, **Ingresos de mercancía** (Inventario → Ingresos), Clientes, Proveedores, Gestión (usuarios y descuentos) y Dashboard con reporte de ventas y ranking (§5.7 a §5.14).
- **Productos:** tarifa de IVA, proveedor habitual, estado activo/inactivo, filtro por estado y edición de la imagen (§5.5).
- **Modelo de datos y reglas de negocio** nuevos: cálculo de la venta, estados del pedido y del ingreso (§6 y §6.1).
- **Correo de stock:** un solo aviso diario, a las 7:00 a. m. hora de Colombia, a los administradores (§11.3).
- **Navegación Mobile First** y login con una sola ilustración (§1.2).
- **Estado:** lo que lleva una tarea T27–T67 es **planeado**: todavía no está en el código. El estado de cada tarea está en el §7 y sus dependencias en el [Anexo A](#anexo-a-tareas-t27-a-t67).

Los cambios de la v1.2 (el contrato pasó a describir lo implementado y desplegado en Vercel) están en el historial de git, en el commit `b6dc74c`.

Este documento es el acuerdo entre frontend y backend. Si el código no coincide con el contrato, se corrige el código o se actualiza el contrato mediante un PR, pero nunca uno solo de los dos.

---

## 1. Arquitectura general

```text
Navegador (SPA)  ──fetch /api/*──▶  Vite :5173  ──proxy──▶  Express :3000  ──pg──▶  PostgreSQL
                 ◀── JSON + cookie HttpOnly ──
```

- En desarrollo el navegador solo habla con Vite (`localhost:5173`), que reenvía `/api` al backend. Como frontend y API comparten origen, **la cookie de sesión se envía sola** y no hace falta CORS.
- En producción (Vercel) el frontend compilado y la API se publican en el mismo dominio (ver §1.3 y §11.1).

### 1.1 Backend (Express, ES Modules)

Recorrido de una petición: `routes → middlewares → controllers → services → config/db`

| Carpeta | Responsabilidad | Archivos previstos |
|---|---|---|
| `app.js` y `server.js` | `app.js` arma la aplicación (middlewares, rutas, 404 de API y manejador global de errores) y la exporta. `server.js` solo la enciende en local (`npm run dev`). Vercel usa `api/index.js`, que importa `app.js` (§11.1) | `app.js`, `server.js` |
| `routes/` | Declarar rutas y encadenar middlewares. Sin lógica. | `auth.js`, `productos.js`, `categorias.js`, `tareas.js` y, por módulo (v2.0), `clientes.js`, `proveedores.js`, `ventas.js`, `pedidos.js`, `ingresos.js`, `usuarios.js`, `descuentos.js`, `dashboard.js`, `actividad.js` |
| `middlewares/` | Autenticación y permisos. | `authMiddleware.js` (`verificarToken`) y, en la v2.0, `requierePermiso` (§4.3) |
| `controllers/` | Leer `req`, llamar al servicio y responder con el formato del §3. | `auth.js`, `captcha.js`, `cuenta.js`, `recuperacion.js`, `productos.js`, `categorias.js` y uno por cada módulo nuevo |
| `services/` | Lógica de negocio y SQL. No conoce `req` ni `res`. | `auth.js`, `captcha.js`, `cuenta.js`, `recuperacion.js`, `correo.js`, `imagenes.js`, `stockBajo.js`, `productos.js`, `categorias.js` y, en la v2.0, `calculoVenta.js`, `actividad.js` y uno por cada módulo nuevo |
| `config/` | Conexión a la BD (`pg.Pool`) y, en la v2.0, la matriz de permisos. | `db.js`, `permisos.js` |
| `docs/` y `tests/` | Documentación Swagger (`/api/docs`, solo fuera de producción) y pruebas automáticas (`npm test`). Una prueba falla si una ruta de Express no está documentada, o al revés | `openapi.js`, `API_PRODUCTOS.md`, `*.test.js` |

Reglas:

- Todo SQL usa parámetros (`$1`, `$2`, …). Nunca se concatena texto que venga del usuario.
- Las columnas de la BD van en `snake_case` (`categoria_id`, `creado_en`) y los campos JSON en `camelCase` (`categoriaId`, `creadoEn`). La conversión se hace en `services/`.
- `pg` devuelve las columnas `NUMERIC` como texto: hay que convertir `precio` a `Number` antes de responder.
- **Dinero (v2.0):** el servidor calcula precios, IVA, descuentos y totales en la función pura `services/calculoVenta.js`, que tiene pruebas. El navegador solo envía ids, cantidades, ids de descuento y el medio de pago (§6.1).
- **Transacciones (v2.0):** la venta, su anulación, el ingreso de mercancía y su anulación se hacen en una sola transacción, con `SELECT ... FOR UPDATE` sobre los productos que tocan.
- **Cada endpoint nuevo** lleva validación, documentación en `docs/openapi.js` (la exige `tests/openapi.test.js`) y pruebas con `node:test`.

Dependencias principales (`backend/package.json`): `express`, `pg`, `dotenv`, `bcrypt`, `jsonwebtoken`, `cookie-parser`, `multer` (subida de imágenes), `nodemailer` (correos), `node-cron` (tarea programada local), `@vercel/functions` (`waitUntil`) y `swagger-ui-express` (documentación). `cors` sigue instalado pero no se usa: se puede quitar. `express-rate-limit` está previsto para el límite de intentos de login y todavía no se instaló.

Variables de entorno: la plantilla es `backend/.env.example` y la lista completa, con su significado, está en la tabla del §11.1. Para correr en local alcanzan `DATABASE_URL`, `JWT_SECRET` y `NODE_ENV`; las demás activan correos, imágenes, los datos de la tirilla y la tarea programada.

### 1.2 Frontend (SPA, Vanilla JS)

Una sola página (`index.html`) con un enrutador propio basado en el **hash de la dirección** (`#/login`, `#/inventario`, evento `hashchange`) en `js/app.js`. Se eligió el hash, y no History API, porque no necesita que el servidor devuelva `index.html` para cada ruta. **Desde la v2.0 el enrutador comprueba el permiso de cada ruta** con los permisos que entrega `GET /api/auth/me`; si el usuario no lo tiene, muestra `#/sin-permiso`. La seguridad real la pone siempre el servidor (§4.3).

| Ruta | Vista | Acceso | Tarea |
|---|---|---|---|
| `#/` | Redirige a `#/dashboard` (con sesión) o a `#/login` (sin sesión) | — | T33 |
| `#/login` | Formulario de login + CAPTCHA, con una sola ilustración | Pública (con sesión activa redirige a `#/dashboard`) | T36 |
| `#/registro` | Formulario de registro (con "¿Eres empleado?") + CAPTCHA | Pública | T30 |
| `#/recuperar` | Pedir el enlace para recuperar la clave + CAPTCHA | Pública | — |
| `#/restablecer?token=...` | Crear la clave nueva con el código del correo | Pública | — |
| `#/dashboard` | Inicio: tarjetas de resumen, stock bajo, actividad, ventas y ranking, tabla de inventario | `dashboard:ver` | T33, T45 a T47, T58 a T61, T63 |
| `#/ventas` | POS: carrito, descuentos, cliente, medio de pago y cobro | `ventas:crear` | T53 |
| `#/ventas/historial` | Historial de ventas, reimpresión de la tirilla y anulación | `ventas:crear` (el empleado ve solo las suyas) | T54, T62 |
| `#/pedidos` | Pedidos a proveedores: lista, borradores, envío, cancelación y cierre | `pedidos:editar` | T55 |
| `#/inventario` | Tabla, búsqueda, filtro y CRUD de productos | `productos:ver` | — |
| `#/productos` | Catálogo visual con las imágenes de los productos | `productos:ver` | — |
| `#/inventario/ingresos` | Lista de documentos de ingreso de mercancía, con filtros | `ingresos:ver` | T66 |
| `#/inventario/ingresos/nuevo` | Registrar un ingreso: se elige un pedido (o se llega desde el botón "Recibir mercancía" del pedido) | `ingresos:crear` | T66 |
| `#/inventario/ingresos/:id` | Documento de ingreso, imprimible en hoja carta, y anulación | `ingresos:ver` | T66 |
| `#/clientes` | Clientes | `clientes:editar` | T43 |
| `#/proveedores` | Proveedores | `proveedores:ver` | T42 |
| `#/gestion` | Gestión de usuarios, roles y solicitudes de administrador | `usuarios:gestionar` | T56 |
| `#/gestion/descuentos` | Descuentos y tope máximo | `descuentos:gestionar` | T57 |
| `#/sin-permiso` | Aviso de que no tiene permiso para esa pantalla | Sesión | T34 |
| Cualquier otra | **Página 404** con enlace para volver al inicio | — | — |

**Navegación Mobile First (T33, T34):**

- **Menos de 1024 px:** barra superior con logo, botón ☰, campana de alertas y avatar. El menú se abre como panel lateral deslizante (drawer): el foco queda atrapado dentro, se cierra con Esc o tocando fuera, y los botones miden 44 px o más.
- **1024 px o más:** menú lateral fijo.
- **Grupos del menú:** General (Dashboard); Operación (Ventas y Pedidos); Inventario (Inventario, Productos e Ingresos de mercancía); Terceros (Clientes y Proveedores); Administración (Gestión, solo administradores). El menú se arma con los permisos de `GET /api/auth/me`.
- **Tablas:** en celular se ven como tarjetas apiladas (patrón `data-label` de `inventario.js`).
- **Formularios:** cada campo pide el teclado adecuado (`inputmode`) y usa letra de 16 px o más, para que iOS no haga zoom.
- **POS:** en celular el carrito va en una hoja inferior, con el total siempre visible y el botón "Cobrar"; desde tablet, dos columnas.
- **Impresión:** `@media print` para la tirilla de 80 mm (ventas) y el documento de ingreso en hoja carta.
- **Login:** una sola ilustración en un único `<svg>` en línea, con `viewBox` fijo, que se escala como una pieza. En celular va sobre el formulario; no se descuadra en ningún tamaño de pantalla.

Estructura de `frontend/src/js/` en la v2.0 (T33, T35):

```text
frontend/src/js/
├── api.js · app.js (enrutador con permisos por ruta) · auth.js · validaciones.js · captcha.js · recuperacion.js
├── componentes/  modal.js · tabla.js · menu.js · formularioPersona.js · formato.js
└── modulos/      dashboard.js · ventas.js · comprobante.js · inventario.js · pedidos.js
                  proveedores.js · clientes.js · ingresos.js · gestion.js · descuentos.js · cuenta.js
```

| Archivo | Responsabilidad |
|---|---|
| `js/app.js` | Enrutador con permisos por ruta, plantillas de login y registro, vista 404 y página "Sin permiso" |
| `js/api.js` | Función única para llamar a la API: envía y recibe JSON, interpreta los errores del §3.2 y redirige a `#/login` ante un 401 en rutas protegidas |
| `js/auth.js` | Sesión (`GET /api/auth/me`), envío de login y registro, y cierre de sesión |
| `js/validaciones.js` | Validaciones de los formularios y marcado de errores bajo cada campo |
| `js/captcha.js` | Pedir y mostrar el desafío (`GET /api/auth/captcha`) |
| `js/recuperacion.js` | Pantallas de recuperar y restablecer la clave |
| `js/componentes/` | Piezas compartidas: modal único (reemplaza los de `inventario.js` y `cuenta.js`), tabla con paginación numerada y vista de tarjetas en celular, menú, formulario de persona natural o empresa, y formato de moneda COP y fechas relativas |
| `js/modulos/inventario.js` | Tabla de inventario y catálogo de productos: búsqueda en tiempo real, filtro (incluido el de estado), paginación y formularios de crear, editar, ajustar stock y eliminar |
| `js/modulos/cuenta.js` | Menú del nombre de usuario y ventana para cambiar la contraseña (§11.5) |
| `js/modulos/` (resto) | Una pantalla por módulo: `dashboard`, `ventas`, `comprobante`, `pedidos`, `proveedores`, `clientes`, `ingresos`, `gestion` y `descuentos`. Cada uno tiene su archivo CSS, importado en `main.css` |

- El JavaScript **no puede leer la cookie** (es `HttpOnly`). Para saber si hay sesión se llama a `GET /api/auth/me`.
- Búsqueda en tiempo real: esperar unos 300 ms después de la última tecla (debounce) antes de llamar a la API.
- La página 404 la muestra el frontend. El 404 de la API es JSON (§3.2). En desarrollo, Vite ya devuelve `index.html` para cualquier ruta desconocida, así que el enrutador decide.

### 1.3 Producción

`vite build` genera el frontend en `frontend/dist`. Vercel lo sirve como archivos estáticos y reenvía `/api/*` a Express (§11.1). Express **no** sirve el frontend. Como las rutas del frontend usan `#`, el servidor nunca recibe una ruta como `/login`, así que no hace falta devolver `index.html` para rutas desconocidas.

### 1.4 Paleta de colores

Todos los colores del frontend salen de estas variables CSS, declaradas una sola vez en el bloque `:root` de `frontend/src/css/tokens.css`. Las hojas de estilo no usan códigos hexadecimales sueltos.

| Variable | Color | Hex | Uso |
|---|---|---|---|
| `--color-primario` | Azul oscuro | `#172B4D` | Barra superior, botones principales, títulos y texto principal |
| `--color-acento` | Ámbar | `#F59E0B` | Elemento activo o seleccionado, resaltados y acción destacada (por ejemplo, "Nuevo producto") |
| `--color-fondo` | Fondo | `#F8FAFC` | Fondo general de la página |
| `--color-tarjeta` | Tarjetas | `#FFFFFF` | Tarjetas, tabla de productos, formularios y ventanas modales |
| `--color-exito` | Éxito | `#16A34A` | Confirmaciones: producto creado o actualizado, registro exitoso |
| `--color-error` | Error | `#DC2626` | Mensajes de error (incluidos los `#error-<campo>` del §3.2) y botón Eliminar |

```css
:root {
  --color-primario: #172B4D;
  --color-acento: #F59E0B;
  --color-fondo: #F8FAFC;
  --color-tarjeta: #FFFFFF;
  --color-exito: #16A34A;
  --color-error: #DC2626;
}
```

Contraste (WCAG AA pide 4.5:1 para texto normal y 3:1 para texto grande, es decir 24 px, o 19 px en negrita):

| Combinación | Contraste | Uso |
|---|---|---|
| Azul oscuro sobre tarjeta, o blanco sobre azul oscuro | 14.1:1 | Cualquier texto |
| Azul oscuro sobre fondo | 13.5:1 | Cualquier texto |
| Azul oscuro sobre ámbar | 6.6:1 | Texto de botones y etiquetas ámbar |
| Blanco sobre ámbar | 2.2:1 | ❌ No usar: el texto sobre ámbar va en azul oscuro |
| Blanco sobre error, o error sobre tarjeta | 4.8:1 | Cualquier texto |
| Blanco sobre éxito, o éxito sobre tarjeta | 3.3:1 | Solo texto grande o en negrita, o acompañado de un ícono. Para texto normal usar `--color-exito-texto` |

La paleta no incluye ningún gris. El texto secundario, los bordes, los estados hover y las versiones oscuras para texto (`--color-texto-suave`, `--color-borde`, `--color-exito-texto`, `--color-error-texto`, etc.) se **derivan** de estos 6 colores con `color-mix()` en `frontend/src/css/tokens.css`. Todos los detalles, componentes y reglas están en `GUIA_VISUAL.md`.

---

## 2. Convenciones generales

- Prefijo de todas las rutas: `/api`. Cuerpos en JSON (`Content-Type: application/json`), UTF-8.
- Campos en `camelCase` y en español, salvo `email` y `password`, que ya usa el formulario de login.
- IDs: enteros positivos autoincrementales. Los documentos (ventas, pedidos e ingresos) además llevan un número legible: `V-000001`, `P-000001` e `I-000001` (§6).
- Fechas: ISO 8601 en UTC, por ejemplo `"2026-11-06T15:30:00.000Z"`.
- Fechas de filtro (`desde`, `hasta`) y de vigencia: `AAAA-MM-DD`, tomadas en **hora de Colombia (UTC−5)**. `desde` incluye el día completo desde las 00:00 y `hasta` hasta las 23:59:59 de ese día.
- Dinero: el `precio` de un producto es un número con hasta 2 decimales (`28500` o `28500.5`). **Las ventas y sus totales van en pesos enteros (COP)**: cada línea se redondea al peso (§6.1).
- Textos: el backend aplica `trim()` antes de validar.
- **Paginación (v2.0):** todos los listados de clientes, proveedores, usuarios, descuentos, ventas, pedidos e ingresos usan `pagina` (≥ 1, por defecto 1) y `limite` (1 a 100, por defecto 20) y responden con el mismo `meta` de los productos (§3.1).
- **Permisos:** cada endpoint indica el permiso que exige (§4.5). Sin sesión responde `401`; con sesión pero sin el permiso, `403 SIN_PERMISO`.

---

## 3. Formato de respuestas

### 3.1 Éxito

Un recurso:

```json
{ "data": { "id": 15, "nombre": "Martillo de uña 16 oz" } }
```

Una lista:

```json
{
  "data": [],
  "meta": { "total": 42, "pagina": 1, "limite": 20, "totalPaginas": 3 }
}
```

`204 No Content` no lleva cuerpo.

### 3.2 Error (siempre con esta forma)

```json
{
  "error": {
    "codigo": "VALIDACION",
    "mensaje": "Hay campos con errores",
    "detalles": [
      { "campo": "precio", "mensaje": "Debe ser un número mayor o igual a 0" }
    ]
  }
}
```

- `codigo`: constante con la que el frontend decide qué hacer.
- `mensaje`: texto en español que se puede mostrar al usuario.
- `detalles`: en errores de validación, y en `STOCK_INSUFICIENTE` cuando hay varios productos. `campo` coincide con el `name` del input, así que el frontend puede mostrarlo en `#error-<campo>` (como ya hace el login con `#error-email` y `#error-password`).
- Nunca se envían trazas (stack) ni mensajes internos de PostgreSQL.

`STOCK_INSUFICIENTE` en una venta o en la anulación de un ingreso trae un detalle por cada producto que no alcanza:

```json
{
  "error": {
    "codigo": "STOCK_INSUFICIENTE",
    "mensaje": "No hay stock suficiente para algunos productos",
    "detalles": [
      { "campo": "items.15", "productoId": 15, "nombre": "Martillo de uña 16 oz", "disponible": 2, "solicitado": 5, "mensaje": "Solo hay 2 unidades" }
    ]
  }
}
```

### 3.3 Códigos HTTP y de error

| HTTP | `codigo` | Cuándo |
|---|---|---|
| 200 OK | — | Lectura o actualización correcta |
| 201 Created | — | Recurso creado |
| 204 No Content | — | Eliminación o logout |
| 400 Bad Request | `VALIDACION` | Campos faltantes o inválidos, JSON mal formado, id no numérico, parámetros de búsqueda inválidos, descuento por encima del tope, cantidad recibida mayor a la pendiente |
| 400 Bad Request | `CAPTCHA_INVALIDO` | Respuesta incorrecta, CAPTCHA expirado o ya usado |
| 400 Bad Request | `TOKEN_INVALIDO` | El código del correo de recuperación no existe, ya se usó o venció (30 minutos) |
| 401 Unauthorized | `NO_AUTENTICADO` | Sin cookie, o token inválido o expirado |
| 401 Unauthorized | `CREDENCIALES_INVALIDAS` | Correo o clave incorrectos (mismo mensaje en ambos casos) |
| 403 Forbidden | `SIN_PERMISO` | El usuario tiene sesión, pero su rol no incluye el permiso que exige el endpoint (§4.5) |
| 403 Forbidden | `CUENTA_INACTIVA` | La cuenta fue inactivada por un administrador. Aplica al iniciar sesión y en cada petición |
| 404 Not Found | `NO_ENCONTRADO` | El recurso o la ruta de API no existen |
| 409 Conflict | `CONFLICTO` | Correo ya registrado, nombre de producto repetido, documento repetido (clientes y proveedores) o una regla de Gestión (quitar el rol al último administrador, o que un administrador se quite el rol o se inactive a sí mismo) |
| 409 Conflict | `STOCK_INSUFICIENTE` | Un ajuste, una venta o la anulación de un ingreso dejaría el stock en negativo (con el detalle por producto) |
| 409 Conflict | `TRANSICION_INVALIDA` | El recurso no está en un estado que permita la acción: un pedido que no puede enviarse, cancelarse o cerrarse, una venta o un ingreso ya anulados, o una solicitud de administrador que no está pendiente |
| 429 Too Many Requests | `DEMASIADOS_INTENTOS` | Límite de intentos de login superado (con cabecera `Retry-After`) |
| 500 Internal Server Error | `ERROR_INTERNO` | Error no controlado |

---

## 4. Autenticación y permisos

### 4.1 Mecanismo

- JWT firmado con `JWT_SECRET` (HS256), con duración `JWT_EXPIRA` (8 h, una jornada). Payload: `{ "sub": 7 }` (id del usuario) más `iat` y `exp`. **El token no lleva el rol**: el rol se lee de la base en cada petición (§4.3).
- El token se entrega en una cookie, nunca en el cuerpo de la respuesta:

  ```http
  Set-Cookie: ferro_token=<jwt>; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800
  ```

  En producción se agrega `Secure`.
- `HttpOnly` impide que un script malicioso robe el token (XSS). `SameSite=Strict` impide que otro sitio haga peticiones con la cookie del usuario (CSRF).
- Contraseñas: `bcrypt` con costo 10. Solo se guarda el hash.
- No hay refresh token. Cuando el token expira, la API responde 401 y el frontend lleva a `/login`.

### 4.2 Flujo

```mermaid
sequenceDiagram
    participant F as Frontend
    participant A as API (Express)
    participant BD as PostgreSQL
    F->>A: GET /api/auth/captcha
    A-->>F: 200 { captchaId, pregunta }
    F->>A: POST /api/auth/login { email, password, captchaId, captchaRespuesta }
    A->>A: Verifica el CAPTCHA y lo invalida
    A->>BD: Busca el usuario por email
    A->>A: bcrypt.compare(password, hash)
    A->>A: Comprueba que la cuenta esté activa
    A-->>F: 200 { usuario, permisos } + Set-Cookie: ferro_token
    F->>A: GET /api/productos (la cookie viaja sola)
    A->>A: verificarToken
    A->>BD: Lee el usuario (rol y estado)
    A->>A: requierePermiso('productos:ver')
    A->>BD: SELECT ...
    A-->>F: 200 { data, meta }
    F->>A: POST /api/auth/logout
    A-->>F: 204 + cookie borrada
```

Orden de verificación en el login: (1) validar campos, (2) CAPTCHA, (3) credenciales, (4) cuenta activa. Así, un bot que no resuelve el CAPTCHA no llega a probar contraseñas.

### 4.3 Middlewares de protección y permisos

- `verificarToken` (T29): lee `req.cookies.ferro_token`, verifica el JWT y **lee el usuario de la base en cada petición**. Deja `req.usuario = { id, nombre, email, rol, permisos, activo }`. Si falla responde `401 NO_AUTENTICADO` (también si el usuario del token ya no existe); si la cuenta está inactiva, `403 CUENTA_INACTIVA`. Como el rol viene de la base, **un cambio de rol aplica de inmediato, sin cerrar sesión**.
- `requierePermiso('codigo')` (T29): se encadena después de `verificarToken` y responde `403 SIN_PERMISO` si el rol del usuario no incluye ese permiso. La matriz está en `config/permisos.js` (§4.5).
- Las reglas finas (por ejemplo, "el empleado solo ve sus ventas") las aplica el servicio, no el frontend: ocultar un botón nunca reemplaza la validación del servidor.

### 4.4 CAPTCHA (desafío matemático, tarea T07)

- El servidor genera la operación (por ejemplo `7 + 4`) y guarda la respuesta en la tabla `captchas` (§6) asociada a un `captchaId`, con expiración de 5 minutos. Se guarda en la base y no en memoria porque en Vercel cada petición puede atenderla una copia distinta del servidor (§11.1).
- Cada CAPTCHA **sirve una sola vez**: se borra al verificarlo, sea correcto o no. Después de cualquier intento fallido, el frontend pide uno nuevo.
- La respuesta nunca viaja al frontend. Validar el CAPTCHA en el navegador no protege de nada.

### 4.5 Roles y matriz de accesos (T29)

Hay dos roles: **Administrador** y **Empleado**. Un usuario inactivo no puede iniciar sesión. Con la solicitud de administrador pendiente, el usuario tiene los permisos de Empleado.

| Módulo | Acción | Administrador | Empleado | Permiso |
|---|---|---|---|---|
| Dashboard | Inventario, stock bajo, actividad, campana y ranking | ✅ | ✅ | `dashboard:ver` |
| Dashboard | Ventas de todos y filtro por empleado | ✅ | ❌ (solo las suyas) | `ventas:ver_todas` |
| Ventas | Registrar una venta | ✅ | ✅ | `ventas:crear` |
| Ventas | Aplicar descuentos creados en Gestión | ✅ | ✅ | `ventas:crear` |
| Ventas | Escribir un descuento libre (hasta el tope) | ✅ | ❌ | `ventas:descuento_libre` |
| Ventas | Historial y reimpresión | ✅ todas | ✅ solo las suyas | `ventas:ver_todas` |
| Ventas | Anular una venta completa (con motivo) | ✅ | ❌ | `ventas:anular` |
| Productos | Ver, crear, editar (con imagen y proveedor) y ajustar stock | ✅ | ✅ | `productos:ver`, `productos:editar`, `stock:ajustar` |
| Productos | Cambiar precio o tarifa de IVA | ✅ | ❌ | `productos:precio` |
| Productos | Eliminar o inactivar | ✅ | ❌ | `productos:eliminar` |
| Pedidos | Ver, crear y editar borradores | ✅ | ✅ | `pedidos:editar` |
| Pedidos | Enviar al proveedor, cancelar y cerrar con lo recibido | ✅ | ❌ | `pedidos:enviar`, `pedidos:cancelar` |
| Inventario | Ver y reimprimir documentos de ingreso | ✅ | ✅ | `ingresos:ver` |
| Inventario | Registrar un ingreso de mercancía (recibir un pedido) | ✅ | ✅ | `ingresos:crear` |
| Inventario | Anular un documento de ingreso (con motivo) | ✅ | ❌ | `ingresos:anular` |
| Proveedores | Ver | ✅ | ✅ | `proveedores:ver` |
| Proveedores | Crear, editar e inactivar | ✅ | ❌ | `proveedores:editar` |
| Clientes | Ver, crear y editar | ✅ | ✅ | `clientes:editar` |
| Clientes | Inactivar | ✅ | ❌ | `clientes:inactivar` |
| Gestión | Usuarios, roles, solicitudes y activar/inactivar | ✅ | ❌ (no ve el módulo) | `usuarios:gestionar` |
| Gestión | Crear, editar e inactivar descuentos, y cambiar el tope | ✅ | ❌ | `descuentos:gestionar` |
| Cuenta | Cambiar su propia contraseña | ✅ | ✅ | (con sesión) |

Notas sobre la matriz:

- `pedidos:cancelar` cubre cancelar un pedido y también **cerrarlo con lo recibido** (§5.12).
- El permiso `ventas:ver_todas` decide qué ve cada uno en el historial y en el reporte; el **ranking** lo ven todos los roles (§5.14).
- No existe el permiso para recibir un pedido: la mercancía entra con un **documento de ingreso** (`ingresos:crear`, §5.13), y el pedido ya no suma stock por sí mismo.
- La lista de códigos de permiso está en `config/permisos.js` y `GET /api/auth/me` devuelve los del usuario (`permisos`).

**Reglas de Gestión:**

- Siempre debe quedar al menos un Administrador activo: no se le puede quitar el rol ni inactivar su cuenta si eso dejara cero administradores activos.
- Un administrador no puede quitarse el rol ni inactivarse a sí mismo.
- Aprobar una solicitud convierte al usuario en Administrador; rechazarla lo deja como Empleado.

**Registro y primer usuario:**

- El primer usuario que se registra en el sistema queda como **Administrador**.
- Los demás eligen en el registro "¿Eres empleado?" (`esEmpleado`). **Sí:** rol Empleado. **No:** queda como Empleado con una **solicitud de Administrador pendiente**, y se avisa por correo a los administradores; otro administrador la aprueba o rechaza en Gestión (§5.7).
- Al migrar los usuarios existentes, el de id más bajo queda como Administrador y los demás como Empleado. El equipo confirma quién es Administrador en Supabase.

---

## 5. Endpoints

La columna **Acceso** es `Pública`, `Sesión` (cualquier usuario con sesión) o el permiso que exige (§4.5). La columna **Tarea** indica la tarea que lo construye; las de T27 en adelante están **planeadas**.

| Método | Ruta | Acceso | Tarea | Descripción |
|---|---|---|---|---|
| GET | `/api/health` | Pública | — | Estado del servidor |
| GET | `/api/auth/captcha` | Pública | — | Nuevo desafío anti-bot |
| POST | `/api/auth/registro` | Pública | T30 | Crear cuenta (con `esEmpleado`) |
| POST | `/api/auth/login` | Pública | T29 | Iniciar sesión |
| POST | `/api/auth/logout` | Pública* | — | Cerrar sesión |
| GET | `/api/auth/me` | Sesión | T29 | Usuario de la sesión actual, con su rol y permisos |
| POST | `/api/auth/recuperar` | Pública | — | Pedir el correo para recuperar la clave |
| POST | `/api/auth/restablecer` | Pública | — | Crear la clave nueva con el código del correo |
| PATCH | `/api/auth/password` | Sesión | — | Cambiar la contraseña (§11.5) |
| GET | `/api/categorias` | `productos:ver` | T29 | Listar categorías |
| GET | `/api/productos` | `productos:ver` | T32, T39 | Listar, buscar y filtrar (con `estado` y `proveedorId`) |
| GET | `/api/productos/:id` | `productos:ver` | T39 | Detalle de un producto |
| POST | `/api/productos` | `productos:editar` | T39 | Crear producto, con imagen opcional por URL o como archivo (§11.2) |
| PUT | `/api/productos/:id` | `productos:editar` | T39 | Actualizar producto (completo), con imagen, IVA y proveedor |
| PATCH | `/api/productos/:id/stock` | `stock:ajustar` | T39 | Sumar o restar stock (registra el movimiento) |
| DELETE | `/api/productos/:id` | `productos:eliminar` | T39 | Eliminar el producto, o inactivarlo si tiene historial |
| GET | `/api/usuarios` | `usuarios:gestionar` | T51 | Listar usuarios y solicitudes |
| PATCH | `/api/usuarios/:id/rol` | `usuarios:gestionar` | T51 | Cambiar el rol |
| PATCH | `/api/usuarios/:id/estado` | `usuarios:gestionar` | T51 | Activar o inactivar |
| PATCH | `/api/usuarios/:id/solicitud` | `usuarios:gestionar` | T51 | Aprobar o rechazar una solicitud de administrador |
| GET | `/api/descuentos` | `ventas:crear` o `descuentos:gestionar` | T41 | Listar descuentos (el POS solo recibe los activos y vigentes) |
| POST | `/api/descuentos` | `descuentos:gestionar` | T41 | Crear un descuento |
| GET | `/api/descuentos/:id` | `descuentos:gestionar` | T41 | Detalle de un descuento |
| PUT | `/api/descuentos/:id` | `descuentos:gestionar` | T41 | Editar un descuento |
| PATCH | `/api/descuentos/:id/estado` | `descuentos:gestionar` | T41 | Activar o inactivar un descuento |
| GET | `/api/parametros/descuento-maximo` | `ventas:crear` o `descuentos:gestionar` | T41 | Ver el tope de descuento |
| PUT | `/api/parametros/descuento-maximo` | `descuentos:gestionar` | T41 | Cambiar el tope de descuento |
| GET | `/api/clientes` | `clientes:editar` | T38 | Listar y buscar clientes |
| POST | `/api/clientes` | `clientes:editar` | T38 | Crear cliente |
| GET | `/api/clientes/:id` | `clientes:editar` | T38 | Detalle de un cliente |
| PUT | `/api/clientes/:id` | `clientes:editar` | T38 | Editar cliente |
| PATCH | `/api/clientes/:id/estado` | `clientes:inactivar` | T38 | Activar o inactivar un cliente |
| GET | `/api/proveedores` | `proveedores:ver` | T37 | Listar y buscar proveedores |
| POST | `/api/proveedores` | `proveedores:editar` | T37 | Crear proveedor |
| GET | `/api/proveedores/:id` | `proveedores:ver` | T37 | Detalle de un proveedor |
| PUT | `/api/proveedores/:id` | `proveedores:editar` | T37 | Editar proveedor |
| PATCH | `/api/proveedores/:id/estado` | `proveedores:editar` | T37 | Activar o inactivar un proveedor |
| POST | `/api/ventas` | `ventas:crear` | T48 | Registrar una venta (POS) |
| GET | `/api/ventas` | `ventas:crear` | T48 | Historial de ventas (el empleado ve solo las suyas) |
| GET | `/api/ventas/:id` | `ventas:crear` | T48 | Comprobante: venta completa con los datos del negocio |
| POST | `/api/ventas/:id/anular` | `ventas:anular` | T49 | Anular una venta completa, con motivo |
| GET | `/api/pedidos` | `pedidos:editar` | T50 | Listar pedidos |
| POST | `/api/pedidos` | `pedidos:editar` | T50 | Crear un pedido en borrador |
| GET | `/api/pedidos/:id` | `pedidos:editar` | T50 | Detalle del pedido (pedido, recibido y pendiente) |
| PUT | `/api/pedidos/:id` | `pedidos:editar` | T50 | Editar un borrador |
| POST | `/api/pedidos/:id/enviar` | `pedidos:enviar` | T50 | Enviar el pedido al proveedor por correo |
| POST | `/api/pedidos/:id/cancelar` | `pedidos:cancelar` | T50 | Cancelar el pedido |
| POST | `/api/pedidos/:id/cerrar` | `pedidos:cancelar` | T50 | Cerrar un pedido recibido parcial con lo recibido |
| GET | `/api/ingresos` | `ingresos:ver` | T65 | Historial de documentos de ingreso |
| POST | `/api/ingresos` | `ingresos:crear` | T65 | Registrar un ingreso de mercancía (recibir un pedido) |
| GET | `/api/ingresos/:id` | `ingresos:ver` | T65 | Documento de ingreso completo |
| POST | `/api/ingresos/:id/anular` | `ingresos:anular` | T65 | Anular un ingreso, con motivo |
| GET | `/api/dashboard/resumen` | `dashboard:ver` | T31 | Contadores del inventario |
| GET | `/api/dashboard/ventas` | `dashboard:ver` | T60 | Reporte de ventas y ranking |
| GET | `/api/actividad` | `dashboard:ver` | T40 | Actividad reciente |
| GET | `/api/tareas/stock-bajo` | Secreto del cron | T52 | Revisar el stock bajo y enviar el correo (§11.3) |

\* El logout responde 204 aunque no haya sesión, para que siempre pueda limpiar la cookie.

### 5.1 Objetos de salida

**Usuario** (nunca incluye la contraseña ni su hash). `permisos` solo viene en `login` y `GET /api/auth/me`.

```json
{
  "id": 7,
  "nombre": "Ana Gómez",
  "email": "ana@ejemplo.com",
  "rol": "empleado",
  "permisos": ["dashboard:ver", "ventas:crear", "productos:ver"],
  "solicitudAdmin": null,
  "activo": true,
  "creadoEn": "2026-11-06T15:30:00.000Z"
}
```

`rol` es `administrador` o `empleado`. `solicitudAdmin` es `null` (nunca pidió ser administrador), `pendiente`, `aprobada` o `rechazada`. (T29, T30)

**Categoría**

```json
{ "id": 2, "nombre": "Herramientas manuales" }
```

**Producto**

```json
{
  "id": 15,
  "nombre": "Martillo de uña 16 oz",
  "categoria": { "id": 2, "nombre": "Herramientas manuales" },
  "precio": 28500,
  "tarifaIva": 19,
  "stock": 12,
  "estado": "disponible",
  "proveedor": { "id": 3, "nombre": "Distribuidora Andina S.A.S." },
  "activo": true,
  "imagenUrl": "https://xyz.supabase.co/storage/v1/object/public/productos/15.webp",
  "creadoEn": "2026-11-06T15:30:00.000Z",
  "actualizadoEn": "2026-11-06T15:30:00.000Z"
}
```

- `imagenUrl` (v1.1) es `null` cuando el producto no tiene imagen.
- `tarifaIva` (v2.0) es `19`, `5` o `0` (exento), en porcentaje. El precio se guarda **sin IVA**. Por defecto, 19.
- `proveedor` (v2.0) es el proveedor habitual (`null` si no tiene). Sirve para sugerir pedidos.
- `activo` (v2.0): un producto con ventas o pedidos no se elimina, se inactiva (§5.5).
- `estado` (v2.0) se calcula con el stock: `agotado` (0 unidades), `bajo` (1 a 5) o `disponible` (6 o más). Es la regla oficial de §11.3.

**Cliente** y **Proveedor** (misma forma; el proveedor siempre tiene `correo`)

```json
{
  "id": 4,
  "tipoPersona": "empresa",
  "tipoDocumento": "NIT",
  "numeroDocumento": "900123456",
  "digitoVerificacion": "8",
  "nombre": "Distribuidora Andina S.A.S.",
  "nombres": null,
  "apellidos": null,
  "razonSocial": "Distribuidora Andina S.A.S.",
  "contacto": "Marta Ríos",
  "telefono": "3105550123",
  "correo": "ventas@andina.com",
  "direccion": "Calle 10 # 5-20",
  "ciudad": "Medellín",
  "notas": null,
  "activo": true,
  "creadoEn": "2026-11-21T15:30:00.000Z",
  "actualizadoEn": "2026-11-21T15:30:00.000Z"
}
```

`nombre` lo calcula el servidor: "nombres apellidos" si es persona natural, o la razón social si es empresa. (T37, T38)

**Descuento**

```json
{
  "id": 2,
  "nombre": "Promo martillos",
  "porcentaje": 10,
  "alcance": "producto",
  "categoria": null,
  "producto": { "id": 15, "nombre": "Martillo de uña 16 oz" },
  "vigenteDesde": "2026-11-21",
  "vigenteHasta": null,
  "activo": true,
  "creadoPor": { "id": 1, "nombre": "Carlos Zapata" },
  "creadoEn": "2026-11-21T15:30:00.000Z",
  "actualizadoEn": "2026-11-21T15:30:00.000Z"
}
```

`alcance` es `venta` (toda la venta), `categoria` o `producto`. (T41)

**Venta** (T48). El listado trae el encabezado y los totales; `GET /api/ventas/:id` agrega `lineas` y `negocio`.

```json
{
  "id": 31,
  "numero": "V-000031",
  "estado": "registrada",
  "vendedor": { "id": 7, "nombre": "Ana Gómez" },
  "cliente": { "id": 4, "nombre": "Distribuidora Andina S.A.S.", "tipoDocumento": "NIT", "numeroDocumento": "900123456" },
  "lineas": [
    {
      "productoId": 15,
      "nombre": "Martillo de uña 16 oz",
      "precioUnitario": 28500,
      "tarifaIva": 19,
      "cantidad": 2,
      "descuentoId": 2,
      "descuentoNombre": "Promo martillos",
      "descuentoPct": 10,
      "descuentoValor": 5700,
      "base": 51300,
      "iva": 9747,
      "total": 61047
    },
    {
      "productoId": 22,
      "nombre": "Tornillos (bolsa)",
      "precioUnitario": 4000,
      "tarifaIva": 0,
      "cantidad": 3,
      "descuentoId": 3,
      "descuentoNombre": "Cliente frecuente",
      "descuentoPct": 10,
      "descuentoValor": 1200,
      "base": 10800,
      "iva": 0,
      "total": 10800
    },
    {
      "productoId": 31,
      "nombre": "Cinta métrica 5 m",
      "precioUnitario": 9000,
      "tarifaIva": 5,
      "cantidad": 1,
      "descuentoId": 3,
      "descuentoNombre": "Cliente frecuente",
      "descuentoPct": 10,
      "descuentoValor": 900,
      "base": 8100,
      "iva": 405,
      "total": 8505
    }
  ],
  "subtotal": 78000,
  "descuento": 7800,
  "base": 70200,
  "iva": 10152,
  "ivaPorTarifa": [
    { "tarifa": 19, "base": 51300, "iva": 9747 },
    { "tarifa": 5, "base": 8100, "iva": 405 },
    { "tarifa": 0, "base": 10800, "iva": 0 }
  ],
  "total": 80352,
  "medioPago": "efectivo",
  "recibido": 100000,
  "cambio": 19648,
  "referencia": null,
  "creadoEn": "2026-11-21T15:30:00.000Z",
  "anulacion": null,
  "negocio": {
    "nombre": "Ferretería El Tornillo",
    "nit": "900.000.000-0",
    "direccion": "Calle 1 # 2-3",
    "telefono": "3000000000",
    "mensaje": "Gracias por su compra"
  }
}
```

- `cliente` es `null` para un "Consumidor final".
- Cada línea guarda una **copia** del nombre, el precio, la tarifa y el descuento aplicado, para que el comprobante no cambie si el producto se edita después.
- `anulacion` es `null`, o `{ "por": { "id": 1, "nombre": "Carlos Zapata" }, "en": "<fecha>", "motivo": "<texto>" }` cuando `estado` es `anulada`.
- Los valores de este ejemplo salen del cálculo del §6.1.

**Pedido** (T50)

```json
{
  "id": 8,
  "numero": "P-000008",
  "proveedor": { "id": 4, "nombre": "Distribuidora Andina S.A.S.", "correo": "ventas@andina.com" },
  "estado": "recibido_parcial",
  "notas": "Entregar en la mañana",
  "lineas": [
    { "productoId": 15, "nombre": "Martillo de uña 16 oz", "cantidad": 20, "cantidadRecibida": 12, "pendiente": 8 }
  ],
  "correoEnviado": true,
  "creadoPor": { "id": 7, "nombre": "Ana Gómez" },
  "enviadoEn": "2026-11-21T16:00:00.000Z",
  "creadoEn": "2026-11-21T15:30:00.000Z",
  "actualizadoEn": "2026-11-22T10:00:00.000Z"
}
```

`estado` es `borrador`, `enviado`, `recibido_parcial`, `recibido` o `cancelado` (§6.1). `cantidadRecibida` y `pendiente` se calculan con los ingresos que **no** están anulados. `correoEnviado` es `null` mientras el pedido es borrador.

**Ingreso de mercancía** (T65)

```json
{
  "id": 5,
  "numero": "I-000005",
  "pedido": { "id": 8, "numero": "P-000008" },
  "proveedor": { "id": 4, "nombre": "Distribuidora Andina S.A.S." },
  "recibidoPor": { "id": 7, "nombre": "Ana Gómez" },
  "remision": "FV-10234",
  "observaciones": "Llegó una caja golpeada",
  "estado": "registrado",
  "lineas": [
    { "productoId": 15, "nombre": "Martillo de uña 16 oz", "cantidadPedida": 20, "pendienteAntes": 20, "cantidadRecibida": 12 }
  ],
  "creadoEn": "2026-11-22T10:00:00.000Z",
  "anulacion": null
}
```

`estado` es `registrado` o `anulado`; `anulacion` tiene la misma forma que en la venta. El listado trae el encabezado sin `lineas`.

**Actividad** (T40)

```json
{
  "id": 120,
  "tipo": "venta_registrada",
  "descripcion": "Venta V-000031 por $80.352",
  "usuario": { "id": 7, "nombre": "Ana Gómez" },
  "creadoEn": "2026-11-21T15:30:00.000Z"
}
```

**ResumenDashboard** (T31) y **ReporteVentas** (T60): ver §5.14.

### 5.2 Reglas de validación de entrada

| Campo | Tipo | Reglas |
|---|---|---|
| `nombre` (usuario) | string | Obligatorio, 2 a 100 caracteres |
| `email` | string | Obligatorio, formato de correo, máximo 150 caracteres, se guarda en minúsculas, único |
| `password` | string | Registro: 8 a 72 caracteres (72 es el límite de bcrypt). Login: solo que no esté vacío |
| `esEmpleado` | boolean | Obligatorio en el registro (§5.3) |
| `captchaId` | string | Obligatorio |
| `captchaRespuesta` | integer | Obligatorio (el frontend lo convierte con `Number()` antes de enviarlo) |
| `nombre` (producto) | string | Obligatorio, 2 a 120 caracteres, único sin distinguir mayúsculas |
| `categoriaId` | integer | Obligatorio, debe existir en `categorias` |
| `precio` | number | Obligatorio, mayor o igual a 0, máximo 2 decimales |
| `tarifaIva` | integer | `19`, `5` o `0`. Opcional (por defecto 19 al crear; al editar se conserva la actual) |
| `proveedorId` | integer \| null | Opcional; si viene, debe ser un proveedor activo |
| `stock` | integer | Obligatorio, mayor o igual a 0 |
| `cantidad` (ajuste de stock) | integer | Obligatorio, distinto de 0 (positivo suma, negativo resta) |
| `imagenUrl` | string \| null | Opcional en `POST` y `PUT /api/productos`. Si viene, debe empezar por `http://` o `https://` y tener máximo 2048 caracteres. En el `PUT`, `null` quita la imagen. No se puede enviar junto con un archivo `imagen` |
| `imagen` (archivo) | JPEG, PNG o WebP | Opcional en `POST` y `PUT /api/productos` con `multipart/form-data`. Máximo 4 MB. Se revisa el contenido real del archivo |
| `token` (recuperación) | string | Obligatorio en `POST /api/auth/restablecer`: el código que llegó en el enlace del correo |
| `claveActual` (v1.1) | string | Obligatorio en el cambio de contraseña, no vacío |
| `claveNueva` (v1.1) | string | Obligatorio, 8 a 72 caracteres y distinta de `claveActual` |
| `tipoPersona` | string | `natural` o `empresa`. Obligatorio en clientes y proveedores |
| `tipoDocumento` | string | `CC`, `CE`, `NIT` o `PASAPORTE`. Una empresa usa `NIT` |
| `numeroDocumento` | string | `CC`, `CE` y `NIT`: solo dígitos, 5 a 15. `PASAPORTE`: letras y números, 5 a 20. **Único por tipo de documento** (si se repite, `409 CONFLICTO`) |
| `digitoVerificacion` | string | Obligatorio con `NIT`: un dígito que el servidor comprueba con el algoritmo oficial de la DIAN (módulo 11). Con otro tipo de documento no se envía |
| `nombres`, `apellidos` | string | Persona natural: obligatorios, 2 a 80 caracteres cada uno |
| `razonSocial` | string | Empresa: obligatoria, 2 a 150 caracteres |
| `contacto` | string | Empresa: opcional, 2 a 100 caracteres (persona de contacto) |
| `telefono` | string | Opcional. Se aceptan espacios, guiones y un `+` inicial al escribirlo; el servidor guarda solo los dígitos (7 a 15) y el `+` |
| `correo` | string | Formato de correo, máximo 150 caracteres. **Obligatorio en proveedores**; opcional en clientes |
| `direccion`, `ciudad`, `notas` | string | Opcionales. Máximo 200, 80 y 500 caracteres |
| `rol` | string | `administrador` o `empleado` |
| `activo` | boolean | Obligatorio en los endpoints `PATCH :id/estado` |
| `accion` (solicitud de administrador) | string | `aprobar` o `rechazar` |
| `porcentaje` (descuento) | number | Mayor que 0, máximo 2 decimales y **no mayor al tope** (§5.8) |
| `alcance` (descuento) | string | `venta`, `categoria` o `producto`. Con `categoria` se exige `categoriaId`; con `producto`, `productoId` |
| `vigenteDesde`, `vigenteHasta` | fecha | Opcionales, `AAAA-MM-DD`; `vigenteHasta` no puede ser anterior a `vigenteDesde` |
| `medioPago` | string | `efectivo`, `tarjeta` o `transferencia` |
| `recibido` | integer | Obligatorio con `efectivo` y mayor o igual al total; se ignora en los otros medios |
| `referencia` (pago) | string | Opcional con tarjeta o transferencia, máximo 60 caracteres |
| `motivo` (anulaciones) | string | Obligatorio, 5 a 255 caracteres |
| `cantidad` (venta o pedido) | integer | Mayor o igual a 1 |
| `cantidadRecibida` | integer | Mayor o igual a 0 y no mayor a lo pendiente de ese producto en el pedido; al menos una línea del ingreso debe ser mayor que 0 |
| `remision` | string | Opcional, máximo 60 caracteres (número de remisión o factura del proveedor) |
| `observaciones` | string | Opcional, máximo 500 caracteres |
| `desde`, `hasta` | fecha | `AAAA-MM-DD`, `desde` no posterior a `hasta` |

Los campos que genera el servidor (`id`, `numero`, `creadoEn`, `actualizadoEn`) se ignoran si vienen en el cuerpo.

### 5.3 Autenticación

#### `GET /api/auth/captcha`

`200 OK`

```json
{
  "data": {
    "captchaId": "b3f1c2e4-9a7d-4c1e-8f2a-1d2e3f4a5b6c",
    "pregunta": "¿Cuánto es 7 + 4?",
    "expiraEnSegundos": 300
  }
}
```

#### `POST /api/auth/registro` (cambia en T30)

Entrada:

```json
{
  "nombre": "Ana Gómez",
  "email": "ana@ejemplo.com",
  "password": "Clave1234",
  "esEmpleado": true,
  "captchaId": "b3f1c2e4-9a7d-4c1e-8f2a-1d2e3f4a5b6c",
  "captchaRespuesta": 11
}
```

`201 Created`: `{ "data": <Usuario> }`. El registro **no** inicia sesión; el frontend redirige a `/login` con un mensaje de éxito.

Qué rol queda (§4.5):

- El primer usuario del sistema queda como `administrador`, sin importar `esEmpleado`.
- `esEmpleado: true` → `empleado`.
- `esEmpleado: false` → `empleado` con `solicitudAdmin: "pendiente"`, y se avisa por correo a los administradores activos. Mientras tanto trabaja con los permisos de Empleado.

**Desde la T30 el servidor valida todos los campos** (§5.2): nombre de 2 a 100 caracteres, correo válido y clave de 8 a 72. Hasta ahora solo validaba el navegador.

Errores: `400 VALIDACION`, `400 CAPTCHA_INVALIDO`, `409 CONFLICTO` (correo ya registrado).

#### `POST /api/auth/login`

Entrada:

```json
{
  "email": "ana@ejemplo.com",
  "password": "Clave1234",
  "captchaId": "b3f1c2e4-9a7d-4c1e-8f2a-1d2e3f4a5b6c",
  "captchaRespuesta": 11
}
```

`200 OK`: `{ "data": <Usuario con permisos> }` + cabecera `Set-Cookie` (§4.1).

Errores: `400 VALIDACION`, `400 CAPTCHA_INVALIDO`, `401 CREDENCIALES_INVALIDAS` (mensaje: "Correo o clave incorrectos"), `403 CUENTA_INACTIVA` (credenciales correctas, pero la cuenta fue inactivada), `429 DEMASIADOS_INTENTOS` (5 intentos fallidos por IP en 15 minutos; **pendiente de implementar**, tarea opcional T64, ver §7).

#### `POST /api/auth/logout`

Sin cuerpo. `204 No Content` + `Set-Cookie: ferro_token=; Path=/; Max-Age=0`.

#### `GET /api/auth/me` (cambia en T29)

`200 OK`: `{ "data": <Usuario con permisos> }`. El frontend usa `rol` y `permisos` para armar el menú y proteger las rutas (§1.2).

Errores: `401 NO_AUTENTICADO` (también si el usuario del token ya no existe), `403 CUENTA_INACTIVA`.

#### `POST /api/auth/recuperar`

Entrada:

```json
{
  "email": "ana@ejemplo.com",
  "captchaId": "b3f1c2e4-9a7d-4c1e-8f2a-1d2e3f4a5b6c",
  "captchaRespuesta": 11
}
```

`200 OK`, **siempre con el mismo mensaje, exista o no el correo**, para no revelar quién tiene cuenta:

```json
{ "data": { "mensaje": "Si el correo está registrado, te enviamos un enlace para crear una clave nueva." } }
```

Si el correo existe, se le envía un enlace con un código que vence a los 30 minutos (§11.6). Pedir uno nuevo anula los anteriores.

Errores: `400 VALIDACION` (falta el correo), `400 CAPTCHA_INVALIDO`.

#### `POST /api/auth/restablecer`

Entrada: el código del enlace y la clave nueva (8 a 72 caracteres).

```json
{ "token": "<código del enlace del correo>", "password": "ClaveNueva123" }
```

`200 OK`: `{ "data": { "mensaje": "Tu clave fue cambiada. Ya puedes iniciar sesión." } }`. No inicia sesión.

Errores: `400 VALIDACION` (faltan campos o la clave no tiene entre 8 y 72 caracteres), `400 TOKEN_INVALIDO` (el código no existe, ya se usó o venció).

#### `PATCH /api/auth/password`

Cambiar la contraseña con la sesión abierta (cualquier usuario con sesión). Ver §11.5.

### 5.4 Categorías

`GET /api/categorias` (permiso `productos:ver`, T29).

`200 OK`, ordenadas por nombre y sin paginación (es una lista corta que llena el `<select>` del formulario y el filtro):

```json
{
  "data": [
    { "id": 1, "nombre": "Eléctricos" },
    { "id": 2, "nombre": "Herramientas manuales" },
    { "id": 3, "nombre": "Plomería" }
  ]
}
```

Las categorías se cargan con el script de semilla. En esta versión no hay CRUD de categorías.

### 5.5 Productos

Los permisos de cada operación están en la tabla del §5 y en la matriz del §4.5.

#### `GET /api/productos`

Parámetros de consulta (todos opcionales):

| Parámetro | Tipo | Por defecto | Descripción |
|---|---|---|---|
| `buscar` | string | — | Coincidencia parcial en `nombre`, sin distinguir mayúsculas. Máximo 100 caracteres |
| `categoriaId` | integer | — | Filtrar por categoría |
| `estado` (T32) | `disponible` \| `bajo` \| `agotado` | — | Filtrar por estado del stock: `agotado` = 0 unidades, `bajo` = 1 a 5, `disponible` = 6 o más (§11.3) |
| `proveedorId` (T39) | integer | — | Productos cuyo proveedor habitual es ese. Sirve para sugerir pedidos al proveedor |
| `incluirInactivos` (T39) | boolean | `false` | Solo lo respetan los administradores; para los demás se ignora. Por defecto los productos inactivos no salen en listados ni en el POS |
| `pagina` | integer ≥ 1 | `1` | Página solicitada |
| `limite` | integer 1–100 | `20` | Productos por página |
| `orden` | `nombre` \| `precio` \| `stock` \| `creadoEn` | `nombre` | Campo de ordenamiento |
| `direccion` | `asc` \| `desc` | `asc` | Sentido del ordenamiento |

Ejemplos: `GET /api/productos?buscar=mart&categoriaId=2&pagina=1&limite=20` y `GET /api/productos?estado=bajo&orden=stock&limite=4` (el panel "Stock bajo" del Dashboard).

`200 OK`

```json
{
  "data": [
    {
      "id": 15,
      "nombre": "Martillo de uña 16 oz",
      "categoria": { "id": 2, "nombre": "Herramientas manuales" },
      "precio": 28500,
      "tarifaIva": 19,
      "stock": 12,
      "estado": "disponible",
      "proveedor": { "id": 3, "nombre": "Distribuidora Andina S.A.S." },
      "activo": true,
      "imagenUrl": null,
      "creadoEn": "2026-11-06T15:30:00.000Z",
      "actualizadoEn": "2026-11-06T15:30:00.000Z"
    }
  ],
  "meta": { "total": 1, "pagina": 1, "limite": 20, "totalPaginas": 1 }
}
```

Si no hay resultados se responde `200` con `"data": []` y `"total": 0` (no es un 404).

Errores: `400 VALIDACION` (parámetro inválido, incluido un `estado` que no existe), `401 NO_AUTENTICADO`, `403 SIN_PERMISO`.

Notas para el backend:

- `orden` se valida contra una lista fija de columnas, porque los nombres de columna no se pueden pasar como parámetro `$1`.
- Escapar `%` y `_` en el texto de `buscar` antes de usarlo en `ILIKE`.
- Para que la búsqueda sea eficiente se recomienda un índice trigram: `CREATE EXTENSION pg_trgm;` y `CREATE INDEX idx_productos_nombre_trgm ON productos USING gin (nombre gin_trgm_ops);`.
- El `estado` se filtra con el stock (`stock = 0`, `stock BETWEEN 1 AND 5`, `stock >= 6`), igual que el correo de stock bajo.

#### `GET /api/productos/:id`

`200 OK`: `{ "data": <Producto> }`

Errores: `400 VALIDACION` (id no válido), `401`, `403 SIN_PERMISO`, `404 NO_ENCONTRADO`.

#### `POST /api/productos`

Entrada:

```json
{ "nombre": "Martillo de uña 16 oz", "categoriaId": 2, "precio": 28500, "tarifaIva": 19, "stock": 12, "proveedorId": 3 }
```

`tarifaIva` y `proveedorId` son opcionales (por defecto, 19 % y sin proveedor).

`201 Created`: `{ "data": <Producto> }`

La imagen es opcional (campo `imagenUrl` en JSON, o archivo `imagen` en `multipart/form-data`; ver §11.2).

Errores: `400 VALIDACION`, `401`, `403 SIN_PERMISO`, `409 CONFLICTO` (ya existe un producto con ese nombre).

#### `PUT /api/productos/:id` (cambia en T39)

Entrada: los campos de `POST`, con `nombre`, `categoriaId`, `precio` y `stock` obligatorios (reemplazo completo). `tarifaIva` y `proveedorId` son opcionales: si no vienen, se conservan (para quitar el proveedor, enviar `proveedorId: null`). También acepta `activo` (boolean) para **reactivar o inactivar** el producto; cambiarlo exige el permiso `productos:eliminar`.

**La imagen se puede cambiar o quitar** (antes el `PUT` la ignoraba):

- Con un archivo `imagen` (`multipart/form-data`) o con `imagenUrl` en JSON → reemplaza la imagen. Si la anterior estaba en Supabase Storage, se borra.
- Con `imagenUrl: null` → quita la imagen (y borra la anterior de Supabase si era un archivo).
- Si no viene ni archivo ni `imagenUrl` → se conserva la que tenía.

**Permisos finos:** un Empleado puede editar el producto, pero si el `precio` o la `tarifaIva` son distintos de los actuales responde `403 SIN_PERMISO` (se exige `productos:precio`). Mandar los mismos valores no es un cambio.

`200 OK`: `{ "data": <Producto> }` con `actualizadoEn` renovado.

Errores: `400 VALIDACION`, `401`, `403 SIN_PERMISO`, `404 NO_ENCONTRADO`, `409 CONFLICTO`.

#### `PATCH /api/productos/:id/stock`

Registra entradas y salidas de mercancía sin editar el resto del producto.

Entrada:

```json
{ "cantidad": -3 }
```

`200 OK`: `{ "data": <Producto> }` con el stock actualizado. **Desde la T39 también registra un movimiento de inventario** de tipo `AJUSTE` en `movimientos_inventario` (§6) y una entrada en la actividad.

Errores: `400 VALIDACION`, `401`, `403 SIN_PERMISO`, `404 NO_ENCONTRADO`, `409 STOCK_INSUFICIENTE`.

Se resuelve en una sola consulta atómica, para que dos usuarios que venden la última unidad al mismo tiempo no dejen el stock en negativo:

```sql
UPDATE productos
SET stock = stock + $1, actualizado_en = now()
WHERE id = $2 AND stock + $1 >= 0
RETURNING *;
```

Si no se actualiza ninguna fila, se comprueba si el producto existe para responder `404` o `409`.

#### `DELETE /api/productos/:id` (cambia en T39)

Solo administradores (`productos:eliminar`).

- Si el producto **no tiene historia** (ni ventas, ni pedidos, ni ingresos), se elimina: `204 No Content`.
- Si **tiene historia**, no se borra: se **inactiva** y se responde `200 OK` con `{ "data": <Producto> }` con `activo: false`. Así, al anular una venta, el stock siempre se puede devolver. Un producto inactivo no sale en los listados ni en el POS (salvo para el administrador con `incluirInactivos=true`).

Errores: `400 VALIDACION`, `401`, `403 SIN_PERMISO`, `404 NO_ENCONTRADO`.

### 5.6 Health

`GET /api/health` responde `200 { "status": "ok" }`. Se usa para comprobar que el servidor responde (por ejemplo con `curl`); es la única respuesta que no va dentro de `data`.

### 5.7 Usuarios y Gestión (T51)

Todos exigen `usuarios:gestionar` (solo administradores). Las reglas de Gestión están en el §4.5.

#### `GET /api/usuarios`

Parámetros: `buscar` (nombre o correo, máximo 150 caracteres), `rol`, `activo` (`true` o `false`), `solicitud=pendiente` (solo los que pidieron ser administradores), `pagina` y `limite`. `200 OK` con `{ "data": [<Usuario>], "meta": {...} }` (sin `permisos`).

#### `PATCH /api/usuarios/:id/rol`

Entrada: `{ "rol": "administrador" }`. `200 OK`: `{ "data": <Usuario> }`. El cambio aplica de inmediato, sin que el usuario cierre sesión.

Errores: `400 VALIDACION`, `403 SIN_PERMISO`, `404 NO_ENCONTRADO`, `409 CONFLICTO` (quitar el rol al último administrador activo, o a uno mismo).

#### `PATCH /api/usuarios/:id/estado`

Entrada: `{ "activo": false }`. Inactiva o reactiva la cuenta; un usuario inactivo no puede iniciar sesión y sus peticiones responden `403 CUENTA_INACTIVA`. `200 OK`: `{ "data": <Usuario> }`.

Errores: `400 VALIDACION`, `403 SIN_PERMISO`, `404 NO_ENCONTRADO`, `409 CONFLICTO` (un administrador no puede inactivarse a sí mismo ni se puede inactivar al último administrador activo).

#### `PATCH /api/usuarios/:id/solicitud`

Entrada: `{ "accion": "aprobar" }` o `{ "accion": "rechazar" }`. Aprobar convierte al usuario en Administrador (`solicitudAdmin: "aprobada"`); rechazar lo deja como Empleado (`"rechazada"`). `200 OK`: `{ "data": <Usuario> }`.

Errores: `400 VALIDACION`, `403 SIN_PERMISO`, `404 NO_ENCONTRADO`, `409 TRANSICION_INVALIDA` (la solicitud no está pendiente) o `409 CONFLICTO` (rechazarla dejaría el sistema sin un administrador activo, o quitaría el rol de administrador al actor).

Cada cambio queda en la actividad (§5.14).

### 5.8 Descuentos y tope máximo (T41)

Los descuentos se crean en **Gestión → Descuentos** (solo administradores). En el POS **el Empleado solo aplica descuentos ya creados**; el Administrador, además, puede escribir un porcentaje libre (§5.11).

#### `GET /api/descuentos`

Parámetros: `buscar`, `alcance`, `activo`, `soloVigentes` (boolean), `productoId`, `categoriaId`, `pagina` y `limite`. `200 OK` con `{ "data": [<Descuento>], "meta": {...} }`.

- Con `descuentos:gestionar` (administrador) se ven todos y se filtran como se quiera.
- Quien solo tiene `ventas:crear` (empleado) recibe **siempre y únicamente los descuentos activos, vigentes y que no superen el tope**, para llenar la lista del POS. Con `productoId` o `categoriaId` se limita a los que aplican a ese producto o categoría (más los de toda la venta).
- Un descuento está **vigente** hoy (hora de Colombia) si `vigenteDesde` no es posterior a hoy y `vigenteHasta` no es anterior a hoy; las fechas vacías no limitan.

#### `POST /api/descuentos`

Entrada:

```json
{ "nombre": "Promo martillos", "porcentaje": 10, "alcance": "producto", "productoId": 15, "vigenteDesde": "2026-11-21", "vigenteHasta": null }
```

`201 Created`: `{ "data": <Descuento> }`. Reglas (§5.2): el `porcentaje` no puede superar el tope, y `alcance` `categoria` o `producto` exige su `categoriaId` o `productoId`. Nace activo.

Errores: `400 VALIDACION` (incluye un porcentaje por encima del tope), `403 SIN_PERMISO` (un empleado que intenta crear uno), `409 CONFLICTO` (ya existe un descuento con ese nombre).

#### `GET /api/descuentos/:id` y `PUT /api/descuentos/:id`

El `PUT` reemplaza los mismos campos del `POST`. Errores: `400 VALIDACION`, `403 SIN_PERMISO`, `404 NO_ENCONTRADO`, `409 CONFLICTO`.

#### `PATCH /api/descuentos/:id/estado`

Entrada: `{ "activo": false }`. Los descuentos no se eliminan, se inactivan. `200 OK`: `{ "data": <Descuento> }`.

#### `GET /api/parametros/descuento-maximo` y `PUT /api/parametros/descuento-maximo`

El tope máximo de descuento es un parámetro (`descuento_maximo_pct`, **10 por defecto**). `GET` (con `ventas:crear` o `descuentos:gestionar`) responde `{ "data": { "porcentaje": 10 } }`. `PUT` (solo `descuentos:gestionar`) recibe `{ "porcentaje": 15 }` con un valor de 0 a 100 y responde lo mismo.

Bajar el tope **no modifica** los descuentos ya creados, pero el servidor deja de aceptar (y de listar para el POS) los que lo superen: la venta que intente usarlos responde `400 VALIDACION`.

### 5.9 Clientes (T38)

Persona natural o empresa; ver las reglas de documento, teléfono y correo en el §5.2. Ver, crear y editar: `clientes:editar` (Administrador y Empleado). Activar o inactivar: `clientes:inactivar` (solo administrador). **No se borran:** se inactivan, para conservar las ventas.

- `GET /api/clientes`: parámetros `buscar` (nombre o número de documento, para la búsqueda rápida del POS), `activo`, `tipoPersona`, `pagina` y `limite`. `200 OK` con `{ "data": [<Cliente>], "meta": {...} }`.
- `POST /api/clientes`: entrada con los campos del §5.2. `201 Created`: `{ "data": <Cliente> }`.
- `GET /api/clientes/:id` y `PUT /api/clientes/:id`: el `PUT` reemplaza los mismos campos del `POST`.
- `PATCH /api/clientes/:id/estado`: entrada `{ "activo": false }`.

Entrada de ejemplo (persona natural):

```json
{
  "tipoPersona": "natural", "tipoDocumento": "CC", "numeroDocumento": "1020304050",
  "nombres": "Luis", "apellidos": "Pérez", "telefono": "3001234567",
  "correo": "luis@ejemplo.com", "direccion": "Carrera 7 # 8-9", "ciudad": "Bogotá"
}
```

Errores: `400 VALIDACION` (incluye un dígito de verificación del NIT incorrecto), `403 SIN_PERMISO`, `404 NO_ENCONTRADO`, `409 CONFLICTO` (el documento ya existe con ese tipo).

### 5.10 Proveedores (T37)

Igual que los clientes, con estas diferencias: el **correo es obligatorio** (a él se envía el pedido, §5.12), ver exige `proveedores:ver` (Administrador y Empleado) y crear, editar e inactivar exigen `proveedores:editar` (solo administrador). Un proveedor inactivo no puede usarse en pedidos nuevos ni como proveedor habitual de un producto.

- `GET /api/proveedores`: parámetros `buscar` (nombre o documento), `activo`, `tipoPersona`, `pagina` y `limite`. `200 OK` con `{ "data": [<Proveedor>], "meta": {...} }`.
- `POST /api/proveedores`: entrada con los campos del §5.2 (incluido `correo`). `201 Created`: `{ "data": <Proveedor> }`.
- `GET /api/proveedores/:id` y `PUT /api/proveedores/:id`: el `PUT` reemplaza los mismos campos del `POST`.
- `PATCH /api/proveedores/:id/estado`: entrada `{ "activo": false }`.

Errores: `400 VALIDACION`, `403 SIN_PERMISO`, `404 NO_ENCONTRADO`, `409 CONFLICTO` (el documento ya existe con ese tipo).

### 5.11 Ventas — POS y anulación (T48, T49)

#### `POST /api/ventas`

Permiso `ventas:crear`. Registra la venta en una sola transacción, bloqueando el stock de los productos.

Entrada:

```json
{
  "items": [
    { "productoId": 15, "cantidad": 2, "descuentoId": 2 },
    { "productoId": 22, "cantidad": 3 },
    { "productoId": 31, "cantidad": 1 }
  ],
  "descuentoVentaId": 3,
  "clienteId": 4,
  "medioPago": "efectivo",
  "recibido": 100000,
  "referencia": null
}
```

- **Los precios, el IVA y los totales no se envían:** los calcula el servidor (§6.1).
- Cada línea puede llevar `descuentoId` (un descuento creado) o, solo con el permiso `ventas:descuento_libre` (el administrador), `descuentoLibrePct` (un porcentaje escrito a mano, hasta el tope). Lo mismo para toda la venta: `descuentoVentaId` o `descuentoVentaLibrePct`. Un empleado que envíe un descuento libre recibe `403 SIN_PERMISO`; si el administrador supera el tope, `400 VALIDACION`.
- `clienteId` es opcional: sin él es un "Consumidor final".
- Con `efectivo`, `recibido` debe ser mayor o igual al total y el servidor calcula el `cambio`.

`201 Created`: `{ "data": <Venta> }` completa, con `lineas` y `negocio` (ejemplo en §5.1). Numeración `V-000001`. Descuenta el stock, registra los movimientos de salida y la actividad.

Errores: `400 VALIDACION` (descuento inactivo, vencido, que no aplica al producto o por encima del tope; producto inactivo; efectivo insuficiente), `401`, `403 SIN_PERMISO`, `404 NO_ENCONTRADO` (producto o cliente inexistente), `409 STOCK_INSUFICIENTE` (no se guarda nada; el detalle trae cada producto que no alcanza, §3.2).

#### `GET /api/ventas`

Historial, del más reciente al más antiguo. Parámetros: `desde`, `hasta`, `estado` (`registrada` o `anulada`), `clienteId`, `buscar` (número de venta), `vendedorId`, `pagina` y `limite`. `200 OK` con `{ "data": [<Venta sin lineas>], "meta": {...} }`.

El Empleado (sin `ventas:ver_todas`) **solo recibe sus ventas**: el servidor ignora `vendedorId`. El Administrador ve todas y puede filtrar por vendedor.

#### `GET /api/ventas/:id`

`200 OK`: `{ "data": <Venta> }` con `lineas` y el bloque `negocio` (nombre, NIT, dirección, teléfono y mensaje final de la tirilla), tomado de las variables de entorno `NEGOCIO_*` (§11.1). Sirve para imprimir o reimprimir la tirilla de 80 mm. Un empleado que pida la venta de otro recibe `404 NO_ENCONTRADO`.

#### `POST /api/ventas/:id/anular`

Solo el administrador (`ventas:anular`). Anula **la venta completa**, en cualquier fecha, con motivo obligatorio:

```json
{ "motivo": "Producto equivocado" }
```

En una sola transacción: devuelve al stock las cantidades de cada línea, registra los movimientos de entrada y la actividad, y marca la venta como `anulada` (quién, cuándo y por qué). La venta no se borra: queda con la marca "ANULADA", también en la tirilla reimpresa, y **deja de contar en los totales y en el ranking**.

`200 OK`: `{ "data": <Venta> }`.

Errores: `400 VALIDACION` (motivo), `403 SIN_PERMISO`, `404 NO_ENCONTRADO`, `409 TRANSICION_INVALIDA` (la venta ya estaba anulada).

### 5.12 Pedidos a proveedores (T50)

Ver, crear y editar borradores: `pedidos:editar` (Administrador y Empleado). Enviar, cancelar y cerrar: solo administrador. **Un pedido no suma stock por sí mismo:** el inventario sube cuando se registra un documento de ingreso (§5.13).

- `GET /api/pedidos`: parámetros `estado`, `proveedorId`, `desde`, `hasta`, `buscar` (número), `pagina` y `limite`. `200 OK` con `{ "data": [<Pedido>], "meta": {...} }`.
- `POST /api/pedidos`: entrada `{ "proveedorId": 4, "notas": "Entregar en la mañana", "items": [{ "productoId": 15, "cantidad": 20 }] }`. `201 Created`, `{ "data": <Pedido> }` en estado `borrador`, número `P-000001`. Para sugerir productos se usa `GET /api/productos?estado=bajo&proveedorId=<id>` (§5.5).
- `GET /api/pedidos/:id`: el pedido con `lineas` (`cantidad`, `cantidadRecibida` y `pendiente` por producto).
- `PUT /api/pedidos/:id`: reemplaza `proveedorId`, `notas` e `items`. **Solo un borrador se puede editar**; en otro estado, `409 TRANSICION_INVALIDA`.
- `POST /api/pedidos/:id/enviar`: sin cuerpo. Pasa el pedido de `borrador` a `enviado` y manda el correo al proveedor (número del pedido, datos de la ferretería, productos y cantidades, y notas; **sin precios de compra**). El servidor espera la respuesta del servidor de correo: si el correo falla, el pedido queda `enviado` con `correoEnviado: false` y el error se registra; **se puede reenviar** llamando de nuevo a este endpoint mientras `correoEnviado` sea `false`. Respuesta `200 OK`: `{ "data": <Pedido> }`.
- `POST /api/pedidos/:id/cancelar`: sin cuerpo. Se puede cancelar un pedido `borrador` o `enviado` (este último, sin ingresos vigentes). `200 OK`.
- `POST /api/pedidos/:id/cerrar`: sin cuerpo. Un pedido `recibido_parcial` que no se va a completar se cierra como `recibido`, **descartando lo pendiente**. `200 OK`.

Cualquier otro cambio de estado responde `409 TRANSICION_INVALIDA`. Errores comunes: `400 VALIDACION` (proveedor inactivo, producto repetido, cantidad menor que 1), `403 SIN_PERMISO`, `404 NO_ENCONTRADO`. Los estados y sus transiciones están en el §6.1.

### 5.13 Ingresos de mercancía (T65)

El **documento de ingreso** se genera al recibir un pedido y suma al inventario **solo lo realmente recibido**. La recepción puede ser **total o parcial**; un pedido puede tener varios ingresos. Se crea **desde el pedido** (botón "Recibir mercancía") **y desde Inventario → Ingresos**: ambos llaman a este mismo endpoint. Es un documento interno, sin validez fiscal. No hay ingresos sin pedido.

#### `POST /api/ingresos`

Permiso `ingresos:crear` (Administrador y Empleado). Entrada:

```json
{
  "pedidoId": 8,
  "remision": "FV-10234",
  "observaciones": "Llegó una caja golpeada",
  "lineas": [
    { "productoId": 15, "cantidadRecibida": 12 }
  ]
}
```

`remision` y `observaciones` son opcionales. Reglas:

- El pedido debe estar `enviado` o `recibido_parcial`; en otro estado, `409 TRANSICION_INVALIDA`.
- Cada `productoId` debe pertenecer al pedido, y `cantidadRecibida` no puede superar lo **pendiente** de ese producto (`400 VALIDACION`). Si llegó de más, el stock se ajusta a mano (§5.5).
- Al menos una línea debe tener una cantidad mayor que 0 (`400 VALIDACION`). Las líneas con 0 se guardan en el documento para dejar constancia de lo que no llegó.

En una sola transacción: bloquea los productos, suma al stock lo recibido, registra los movimientos de entrada con el número del documento (`I-000001`), actualiza el estado del pedido (**`recibido_parcial`** si falta algo, **`recibido`** si llegó todo) y registra la actividad.

`201 Created`: `{ "data": <Ingreso> }`.

Errores: `400 VALIDACION`, `403 SIN_PERMISO`, `404 NO_ENCONTRADO` (pedido inexistente), `409 TRANSICION_INVALIDA`.

#### `GET /api/ingresos` y `GET /api/ingresos/:id`

Permiso `ingresos:ver`. El listado acepta `pedidoId`, `proveedorId`, `estado` (`registrado` o `anulado`), `desde`, `hasta`, `pagina` y `limite`, y responde `{ "data": [<Ingreso sin lineas>], "meta": {...} }`. `GET /api/ingresos/:id` devuelve el documento completo con sus `lineas`, listo para imprimir en hoja carta.

#### `POST /api/ingresos/:id/anular`

Solo el administrador (`ingresos:anular`), con motivo obligatorio (`{ "motivo": "Se registró en el pedido equivocado" }`). En una sola transacción: baja del stock lo que había subido, registra los movimientos de salida y la actividad, marca el ingreso como `anulado` y **recalcula el estado del pedido** con los ingresos que queden vigentes (§6.1). `200 OK`: `{ "data": <Ingreso> }`.

Errores: `400 VALIDACION` (motivo), `403 SIN_PERMISO` (un empleado), `404 NO_ENCONTRADO`, `409 STOCK_INSUFICIENTE` (si alguna unidad ya se vendió y el stock quedaría negativo; hay que corregir con un ajuste), `409 TRANSICION_INVALIDA` (el ingreso ya estaba anulado).

### 5.14 Dashboard y actividad (T31, T40, T60)

Todos exigen `dashboard:ver`.

#### `GET /api/dashboard/resumen` (T31)

`200 OK`, en una sola consulta (`COUNT(*) FILTER`) sobre los productos activos:

```json
{ "data": { "totalProductos": 120, "enStock": 95, "stockBajo": 18, "agotados": 7 } }
```

`enStock` son los productos disponibles (6 o más unidades). La campana de alertas muestra `stockBajo + agotados`.

#### `GET /api/dashboard/ventas` (T60)

Parámetros: `desde` y `hasta` (por defecto, **este mes** hasta hoy; el frontend ofrece Hoy, Últimos 7 días, Este mes y Rango) y `usuarioId` (solo con `ventas:ver_todas`).

```json
{
  "data": {
    "periodo": { "desde": "2026-11-01", "hasta": "2026-11-21" },
    "totalVentas": 4520000,
    "numeroVentas": 63,
    "ticketPromedio": 71746,
    "ventasAnuladas": 2,
    "ranking": [
      { "posicion": 1, "usuarioId": 7, "nombre": "Ana Gómez", "numeroVentas": 31, "total": 2310000 }
    ]
  }
}
```

- El **Administrador** ve el total de todos y puede filtrar por empleado. El **Empleado** recibe solo sus propios totales (el servidor ignora `usuarioId`), pero **sí recibe el ranking**.
- `ranking` trae los **5 primeros** por total vendido (nombre, número de ventas y total). Las ventas anuladas no suman, pero `ventasAnuladas` informa cuántas hubo en el periodo.

#### `GET /api/actividad` (T40)

Parámetro `limite` (1 a 50, por defecto 5). `200 OK`: `{ "data": [<Actividad>] }`, de la más reciente a la más antigua. Los tipos (`tipo`) son: `producto_creado`, `producto_editado`, `producto_inactivado`, `stock_ajustado`, `venta_registrada`, `venta_anulada`, `pedido_creado`, `pedido_enviado`, `pedido_cancelado`, `pedido_cerrado`, `ingreso_registrado`, `ingreso_anulado`, `usuario_rol_cambiado`, `usuario_estado_cambiado` y `solicitud_admin`. La registra `services/actividad.js` y el Dashboard la muestra con tiempo relativo.

---

## 6. Modelo de datos de referencia

La fuente de verdad del esquema es `backend/sql/setup.sql`. Esta tabla resume lo que usa la API. Todas las migraciones van en una sola carpeta, `backend/sql/migraciones/` (T28), y se pueden correr dos veces sin error y sin borrar datos.

| Tabla | Columnas |
|---|---|
| `usuarios` | `id SERIAL PK`, `nombre VARCHAR(100)`, `email VARCHAR(150) UNIQUE`, `password_hash TEXT`, `rol` (`administrador` o `empleado`; reemplaza al antiguo `rol VARCHAR(50) DEFAULT 'Operador'`), `es_empleado BOOLEAN`, `solicitud_admin` (`pendiente`, `aprobada`, `rechazada` o nulo), `activo BOOLEAN DEFAULT true`, `creado_en TIMESTAMPTZ DEFAULT now()` |
| `categorias` | `id SERIAL PK`, `nombre VARCHAR(60) UNIQUE` |
| `productos` | `id SERIAL PK`, `nombre VARCHAR(120)`, `descripcion TEXT` (la API no la usa todavía), `imagen_url TEXT NULL`, `categoria_id INT REFERENCES categorias`, `precio NUMERIC(12,2) CHECK (precio >= 0)`, `stock INT CHECK (stock >= 0)`, `tarifa_iva` (0, 5 o 19; por defecto 19), `proveedor_id INT NULL REFERENCES proveedores`, `activo BOOLEAN DEFAULT true`, `creado_en`, `actualizado_en`. Índice único sobre `lower(nombre)` e índice trigram (`pg_trgm`) sobre `nombre` para la búsqueda |
| `clientes` y `proveedores` | `id`, `tipo_persona` (`natural` o `empresa`), `tipo_documento` (`CC`, `CE`, `NIT`, `PASAPORTE`), `numero_documento`, `digito_verificacion`, `nombres`, `apellidos`, `razon_social`, `contacto`, `telefono`, `correo`, `direccion`, `ciudad`, `notas`, `activo`, `creado_en`, `actualizado_en`. **Único** `(tipo_documento, numero_documento)` |
| `ventas` | `id`, `numero` (`V-000001`, único), `usuario_id` (vendedor), `cliente_id` (nulo = consumidor final), `subtotal`, `descuento`, `base`, `iva`, `total` (pesos enteros), `medio_pago`, `recibido`, `cambio`, `referencia`, `creado_en`, `estado` (`registrada` o `anulada`), `anulada_por`, `anulada_en`, `motivo_anulacion` |
| `ventas_detalle` | `id`, `venta_id`, `producto_id`, copia de `nombre`, `precio_unitario` y `tarifa_iva` al vender, `cantidad`, `descuento_id`, `descuento_nombre`, `descuento_pct`, `descuento_valor`, `base`, `iva`, `total` |
| `descuentos` | `id`, `nombre` (único), `porcentaje`, `alcance` (`venta`, `categoria` o `producto`), `categoria_id`, `producto_id`, `vigente_desde`, `vigente_hasta`, `activo`, `creado_por`, `creado_en`, `actualizado_en` |
| `parametros` | `clave TEXT PK`, `valor TEXT`, `actualizado_en`. Por ejemplo, `descuento_maximo_pct = 10` |
| `pedidos` | `id`, `numero` (`P-000001`, único), `proveedor_id`, `usuario_id` (creador), `estado` (`borrador`, `enviado`, `recibido_parcial`, `recibido`, `cancelado`), `notas`, `correo_enviado`, `enviado_en`, `creado_en`, `actualizado_en` |
| `pedidos_detalle` | `id`, `pedido_id`, `producto_id`, `cantidad` (pedida). Lo recibido y lo pendiente **se calculan** con los ingresos no anulados; no se guardan |
| `ingresos` | `id`, `numero` (`I-000001`, único), `pedido_id`, `proveedor_id`, `usuario_id` (quién recibió), `remision`, `observaciones`, `creado_en`, `estado` (`registrado` o `anulado`), `anulado_por`, `anulado_en`, `motivo_anulacion` |
| `ingresos_detalle` | `id`, `ingreso_id`, `producto_id`, copia del `nombre` del producto, `cantidad_pedida`, `pendiente_antes`, `cantidad_recibida` |
| `actividad` | `id`, `usuario_id`, `tipo`, `descripcion`, `creado_en` |
| `movimientos_inventario` | `id`, `producto_id`, `usuario_id`, `tipo_movimiento` (`ENTRADA`, `SALIDA`, `AJUSTE`), `cantidad`, `motivo`, `referencia` (número del documento: `V-`, `I-`, o vacío en un ajuste), `creado_en`. Desde la v2.0 la usan las ventas, las anulaciones de ventas, los ingresos (y su anulación) y los ajustes de stock |
| `tokens_recuperacion` | `id`, `usuario_id`, `token_hash TEXT UNIQUE` (solo el hash, nunca el código), `vence_en`, `usado`, `creado_en`. Ver §11.6 |
| `captchas` | `id UUID PK`, `respuesta INT NOT NULL`, `vence TIMESTAMPTZ NOT NULL`. Ver §4.4 |

**Numeración:** secuencias de PostgreSQL para `V-`, `P-` e `I-`, con 6 dígitos. Una secuencia no reutiliza números: si una transacción falla, puede quedar un hueco.

**Índices:** `ventas(creado_en)`, `ventas(usuario_id)`, `pedidos(estado)`, `ingresos(pedido_id)`, `ingresos(creado_en)`, el documento de clientes y de proveedores, y `descuentos(activo)`.

```mermaid
erDiagram
  usuarios ||--o{ ventas : "vende"
  clientes |o--o{ ventas : "compra"
  ventas ||--|{ ventas_detalle : "tiene"
  productos ||--o{ ventas_detalle : "se vende en"
  descuentos |o--o{ ventas_detalle : "se aplica"
  proveedores ||--o{ pedidos : "recibe"
  pedidos ||--|{ pedidos_detalle : "tiene"
  productos ||--o{ pedidos_detalle : "se pide en"
  pedidos ||--o{ ingresos : "se recibe con"
  ingresos ||--|{ ingresos_detalle : "tiene"
  productos ||--o{ ingresos_detalle : "entra en"
  proveedores |o--o{ productos : "proveedor habitual"
  categorias ||--o{ productos : "agrupa"
  productos ||--o{ movimientos_inventario : "registra"
  usuarios ||--o{ actividad : "genera"
```

### 6.1 Reglas de negocio

**Cálculo de la venta** (`services/calculoVenta.js`, T48):

1. Por línea: precio sin IVA × cantidad, menos el descuento de la línea.
2. **Descuentos:** el navegador envía el id del descuento (por línea, o uno para toda la venta). El servidor comprueba que esté activo, vigente, que no supere el tope y que aplique a ese producto o categoría. **Cada línea recibe como máximo un descuento:** el descuento de la venta solo se aplica a las líneas que no tienen uno propio, así que nunca se acumulan por encima del tope. El IVA se calcula sobre la base ya descontada.
3. **IVA** por línea = base × tarifa del producto (19 %, 5 % o 0 %). La base y el IVA de cada línea se **redondean al peso**, y los totales son la suma de las líneas.
4. **Pago:** en efectivo, lo recibido debe ser mayor o igual al total y se calcula el cambio. Con tarjeta o transferencia, la referencia es opcional.
5. **Descuento libre:** si lo envía un empleado, `403`; si lo envía el administrador y supera el tope, `400`.
6. **Falta de stock:** no se guarda nada y se responde `409 STOCK_INSUFICIENTE`, con el detalle por producto.

**Ejemplo numérico.** Tres líneas; el martillo lleva el descuento propio "Promo martillos" (10 %) y toda la venta lleva "Cliente frecuente" (10 %), que se aplica a las líneas sin descuento propio:

| Producto | Cantidad × precio | Descuento | Base | IVA | Total línea |
|---|---|---|---|---|---|
| Martillo de uña 16 oz (19 %) | 2 × 28.500 = 57.000 | 10 % propio = 5.700 | 51.300 | 19 % = 9.747 | 61.047 |
| Tornillos, bolsa (0 %) | 3 × 4.000 = 12.000 | 10 % de la venta = 1.200 | 10.800 | 0 | 10.800 |
| Cinta métrica 5 m (5 %) | 1 × 9.000 = 9.000 | 10 % de la venta = 900 | 8.100 | 5 % = 405 | 8.505 |

Totales: subtotal 78.000 − descuento 7.800 = base 70.200; IVA 10.152 (9.747 + 0 + 405); **total 80.352**. Si el cliente entrega 100.000 en efectivo, el cambio es 19.648.

**Anulación de una venta** (§5.11): solo el administrador, venta completa, con motivo. Devuelve el stock exacto, la venta queda marcada "ANULADA" y deja de contar en los totales y en el ranking. Una venta ya anulada no se anula de nuevo (`409`). Si el reporte de un mes ya cerrado cambia por una anulación, el reporte informa cuántas ventas se anularon.

**Estados del pedido:**

```mermaid
stateDiagram-v2
  [*] --> borrador
  borrador --> enviado: enviar (administrador)
  borrador --> cancelado: cancelar (administrador)
  enviado --> cancelado: cancelar, sin ingresos
  enviado --> recibido_parcial: ingreso con lo pendiente
  enviado --> recibido: ingreso que completa
  recibido_parcial --> recibido_parcial: otro ingreso parcial
  recibido_parcial --> recibido: ingreso final, o cerrar (administrador)
  recibido --> [*]
  cancelado --> [*]
```

- Solo un `borrador` se puede editar.
- Al **anular un ingreso**, el pedido se recalcula con los ingresos que quedan: sin ingresos vigentes vuelve a `enviado`; con algo recibido y algo pendiente, `recibido_parcial`; si todo está recibido, `recibido`. Si el pedido se había cerrado con lo recibido, se reabre.
- Cualquier otro cambio responde `409 TRANSICION_INVALIDA`.

**Ingreso de mercancía** (§5.13): siempre ligado a un pedido `enviado` o `recibido_parcial`. En una transacción suma al stock solo lo recibido, registra los movimientos de entrada con el número del documento y actualiza el estado del pedido. Al anularlo (solo administrador, con motivo) baja del stock lo que subió y se rechaza con `409 STOCK_INSUFICIENTE` si ya no alcanza. El estado del ingreso es `registrado` o `anulado`.

**Producto con historia:** un producto con ventas, pedidos o ingresos no se elimina, se inactiva (§5.5). Lo mismo con clientes, proveedores y usuarios: se inactivan, no se borran.

**Correos** (`nodemailer` y `waitUntil`, `services/correo.js`): pedido al proveedor (§5.12), stock faltante (§11.3), aviso de solicitud de administrador a los administradores, y los de bienvenida, recuperación y cambio de contraseña (§11.5 y §11.6). El pedido se envía esperando al servidor de correo, para poder informar si falló.

---

## 7. Estado de implementación

Qué del contrato ya está en el código y qué falta. Se actualiza cuando cambia algo.

### 7.1 Lo construido hasta la v1.2

| # | Tema | Estado | Detalle |
|---|---|---|---|
| 1 | Conexión a PostgreSQL con `pg` (T09) | ✅ Hecho | `config/db.js`, con SSL opcional y pool de 3 conexiones |
| 2 | 404 de la API y manejador global de errores en el formato del §3.2 | ✅ Hecho | En `backend/app.js` |
| 3 | Frontend sin colores sueltos | ✅ Hecho | Las variables están en `css/tokens.css` (§1.4) |
| 4 | Build del frontend en `frontend/dist` | ✅ Hecho | `vite.config.js` |
| 5 | Variables de entorno de ejemplo | ✅ Hecho | `backend/.env.example` |
| 6 | CRUD de productos, búsqueda, filtro y paginación (T13, T14, T15) | ✅ Hecho | Con pruebas automáticas y documentación Swagger |
| 7 | Registro, login, logout y sesión con cookie HttpOnly (T10, T11) | ✅ Hecho | |
| 8 | CAPTCHA en login, registro y recuperación (T07) | ✅ Hecho | Guardado en la base (§4.4) |
| 9 | Recuperar clave y correos de bienvenida y de aviso (T21) | ✅ Hecho | §11.6 |
| 10 | Imágenes de productos (T22) | ✅ Hecho | §11.2 |
| 11 | Deploy en Vercel y base en Supabase (T23, T26) | ✅ Hecho | §11.1 y §11.4 |
| 12 | Cambiar contraseña (T25) | ✅ Hecho | §11.5 |
| 13 | README con instalación y demostración (T20) | ✅ Hecho | `README.md` en la raíz |
| 14 | Validación de los datos del registro en el servidor (§5.2) | ❌ Pendiente → **T30** | Hoy el servidor solo comprueba que los campos vengan; solo el navegador valida |
| 15 | Límite de intentos de login (`429 DEMASIADOS_INTENTOS`, §5.3) | ❌ Pendiente → **T64** (opcional) | `express-rate-limit` no está instalado. En Vercel el contador debe guardarse en la base (§11.1) |
| 16 | Correo de stock bajo (T24, §11.3) | ✅ Hecho (T52) | Aviso diario opcional a los administradores activos |
| 17 | Quitar la dependencia `cors`, que no se usa | ⚪ Menor | `backend/package.json` |
| 18 | Unificar `sql/migraciones/` y `sql/migrations/` | ✅ Hecho (T28) | Migraciones numeradas en una sola carpeta |
| 19 | Registrar movimientos de inventario | ⚪ Menor → **T39** y **T48** | La tabla existe, pero el ajuste de stock no escribe en ella todavía |

### 7.2 Plan v2: tareas T27 a T67

El plan de trabajo v2 tiene **41 tareas, de la T27 a la T67**. El contrato define su alcance y esta tabla refleja el estado de implementación.

| Tarea | Qué se construye | Responsable | Estado |
| --- | --- | --- | --- |
| T27 | Contrato v2.0: matriz de accesos, modelo de datos, API, reglas de venta, descuentos y pedidos, navegación móvil | Carlos | ⚪ Planeada |
| T28 | Modelo de datos y migraciones v2 (local y Supabase) | Aaron | ✅ Hecho |
| T29 | Roles y permisos en el backend | Aaron | ✅ Hecho |
| T30 | Registro con "¿Eres empleado?" y validación en el servidor | Rafaela | ⚪ Planeada |
| T31 | API de resumen del Dashboard | Carlos | ⚪ Planeada |
| T32 | Filtro por estado en productos | Andrés | ⚪ Planeada |
| T33 | Cascarón común (menú y encabezado) y ruta `#/dashboard` | Andrés | ⚪ Planeada |
| T34 | Menú móvil y navegación según el rol | Andrés | ⚪ Planeada |
| T35 | Componentes compartidos del frontend | Carlos | ⚪ Planeada |
| T36 | Login con una sola ilustración | Carlos | ⚪ Planeada |
| T37 | API de proveedores | Carlos | ⚪ Planeada |
| T38 | API de clientes | Rafaela | ⚪ Planeada |
| T39 | API de productos: IVA, proveedor habitual y edición de imagen | Andrés | ⚪ Planeada |
| T40 | API de actividad reciente | Aaron | ✅ Hecho |
| T41 | API de descuentos parametrizables y tope | Andrés | ⚪ Planeada |
| T42 | Pantalla de proveedores | Carlos | ⚪ Planeada |
| T43 | Pantalla de clientes | Rafaela | ⚪ Planeada |
| T44 | Formulario de producto con IVA, proveedor e imagen | Andrés | ⚪ Planeada |
| T45 | Tarjetas de resumen del Dashboard | Carlos | ⚪ Planeada |
| T46 | Panel "Stock bajo" | Rafaela | ⚪ Planeada |
| T47 | Campana de alertas | Carlos | ⚪ Planeada |
| T48 | API de ventas | Andrés | ⚪ Planeada |
| T49 | API de anulación de ventas | Carlos | ⚪ Planeada |
| T50 | API de pedidos (correo al proveedor, estados y cierre) | Carlos | ⚪ Planeada |
| T51 | API de gestión de usuarios | Aaron | ✅ Hecho |
| T52 | Correo diario de stock faltante (completa T24) | Aaron | ✅ Hecho |
| T53 | Pantalla POS | Rafaela | ⚪ Planeada |
| T54 | Tirilla de 80 mm e historial de ventas | Rafaela | ⚪ Planeada |
| T55 | Pantalla de pedidos | Aaron | ⚪ Planeada |
| T56 | Pantalla de gestión de usuarios | Aaron | ✅ Hecho |
| T57 | Pantalla de descuentos en Gestión | Aaron | ✅ Hecho |
| T58 | Tabla de inventario del Dashboard | Andrés | ⚪ Planeada |
| T59 | Panel "Actividad reciente" | Carlos | ⚪ Planeada |
| T65 | API de ingresos de mercancía (recibir un pedido y sumar al inventario) | Carlos | ⚪ Planeada |
| T66 | Pantalla de ingresos de mercancía (Inventario → Ingresos) | Rafaela | ⚪ Planeada |
| T60 | API del reporte de ventas y ranking | Andrés | ⚪ Planeada |
| T61 | Ventas y ranking en el Dashboard | Rafaela | ⚪ Planeada |
| T62 | Anular ventas desde el historial | Rafaela | ⚪ Planeada |
| T63 | Dashboard adaptable y accesible | Rafaela | ⚪ Planeada |
| T64 | (Opcional) Límite de intentos de login | Rafaela | ⚪ Planeada (opcional) |
| T67 | Pruebas finales v2 (por rol y por tamaño de pantalla) | Todos | ⚪ Planeada |

---

## 8. Decisiones del cliente y supuestos

Ya están incluidas en el contrato. Si alguien no está de acuerdo, se discute en el PR.

### 8.1 Decisiones de la v1.x

1. **`PATCH /api/productos/:id/stock`.** Es la interpretación de "autosuma" en la especificación: entradas y salidas de mercancía sin editar el producto completo.
2. **CAPTCHA también en el registro.** La especificación solo lo pide en el login; se reutiliza el mismo componente.
3. **Desafío matemático propio en lugar de reCAPTCHA.** No requiere claves ni conexión a Google. Si el equipo prefiere reCAPTCHA, solo cambian `captchaId` y `captchaRespuesta` por un único `captchaToken`.
4. **Nombre de producto único.** Evita duplicados como "Martillo" y "martillo".
5. **El registro no inicia sesión.** Después de registrarse, el usuario va al login.

### 8.2 Decisiones del cliente para la v2.0 (confirmadas)

| Tema | Decisión |
|---|---|
| Registro | "¿Eres empleado?". **Sí:** rol Empleado. **No:** solicitud de Administrador que aprueba otro administrador en Gestión; mientras tanto trabaja como Empleado. El primer usuario del sistema es Administrador |
| IVA | Por producto: 19 %, 5 % o 0 % (exento). Precio guardado **sin IVA**. El comprobante muestra subtotal, descuentos, IVA por tarifa y total |
| POS | Cliente o "Consumidor final", medio de pago (efectivo, tarjeta, transferencia) con cálculo de cambio, y descuentos |
| Descuentos parametrizables | Se crean en **Gestión → Descuentos** (solo administrador). Cada uno lleva nombre, porcentaje, alcance (toda la venta, una categoría o un producto), vigencia opcional y estado activo/inactivo. **Ningún descuento puede superar el tope del 10 %**; el tope es un parámetro que el administrador puede cambiar. En el POS, **el empleado solo aplica descuentos creados**; el administrador además puede escribir un porcentaje libre, también limitado por el tope |
| Anulación de ventas | **Solo el administrador**, siempre de la **venta completa**, en cualquier fecha y con motivo obligatorio. La venta no se borra: queda marcada como anulada, **el stock vuelve al inventario** y deja de contar en totales y ranking |
| Comprobante | Tirilla de 80 mm impresa desde el navegador, con número consecutivo (`V-000001`). No es factura electrónica ni fiscal |
| Pedidos | Borrador → Enviado (sale el correo al proveedor) → Recibido parcial → Recibido, o Cancelado. **El pedido no suma stock por sí mismo:** el inventario sube cuando se registra un documento de ingreso |
| Ingreso de mercancía | **Documento de ingreso** con número consecutivo (`I-000001`) que se genera al recibir un pedido y **suma al inventario solo lo realmente recibido**. La recepción puede ser **total o parcial** y se crea **desde el pedido** y **desde Inventario → Ingresos**. Lo registran el Administrador y el Empleado. **Solo el administrador lo anula**, con motivo: el stock baja lo que había subido (se rechaza si ya no alcanza) y el pedido vuelve a su estado anterior. Documento interno, sin validez fiscal |
| Reporte de ventas | El administrador ve el total de todos y filtra por empleado. El empleado ve solo lo suyo, pero sí ve el ranking |
| Correo de stock | Una vez al día, a las 7:00 a. m. hora de Colombia, a todos los administradores activos. Si no hay faltantes, no se envía |
| Login | Una sola ilustración que escala igual en todas las pantallas |
| Dashboard | Es la pantalla de inicio. Estados: agotado = 0, stock bajo = 1 a 5, disponible = 6 o más. Campana = stock bajo + agotados. "Ver todos" abre el inventario filtrado |

### 8.3 Supuestos aprobados

1. **Descuentos:** tope del 10 %, parametrizable, que se aplica al crear cada descuento.
2. **Clientes y proveedores:** persona natural (nombres y apellidos) o empresa (razón social, NIT con dígito de verificación y contacto); documento CC, CE, NIT o Pasaporte, único por tipo; el proveedor debe tener correo.
3. **No se borra lo que tiene historia:** clientes, proveedores y usuarios se inactivan; un producto con ventas o pedidos se inactiva en vez de eliminarse.
4. **Producto:** tarifa de IVA (por defecto 19 %) y proveedor habitual opcional, que sirve para sugerir pedidos.
5. **Usuarios existentes:** al migrar, el de id más bajo queda como Administrador y el resto como Empleado.
6. **Reporte:** periodo por defecto "este mes"; el ranking muestra los 5 primeros; las ventas anuladas no suman, pero se informa cuántas hubo.
7. **Correo del pedido:** número de pedido, datos de la ferretería, productos y cantidades, y notas. No lleva precios de compra.
8. **Datos para la tirilla:** nombre, NIT, dirección, teléfono y mensaje final. **Pendiente: los debe entregar el cliente** (variables `NEGOCIO_*`, §11.1).
9. **Ingresos de mercancía (por confirmar en la revisión):** siempre ligados a un pedido Enviado o Recibido parcial; la cantidad recibida no puede superar lo pendiente; la remisión y las observaciones son opcionales; el documento se imprime en hoja carta; un pedido parcial que no se va a completar lo cierra el administrador con "Cerrar con lo recibido".

### 8.4 Decisiones de detalle que fija este contrato

El plan no las precisaba. El equipo puede cambiarlas durante la revisión de la T27:

1. **Dinero:** las ventas y sus totales van en **pesos enteros** (COP); los precios de producto conservan hasta 2 decimales y cada línea se redondea al peso.
2. **Paginación:** `pagina` y `limite` (1 a 100, 20 por defecto) y `meta` iguales a los de productos, en todos los listados nuevos.
3. **Fechas del reporte:** `desde` y `hasta` en `AAAA-MM-DD`, en hora de Colombia (UTC−5); las fechas de salida siguen en ISO UTC.
4. **Producto con historial:** `DELETE /api/productos/:id` responde `204` si se eliminó, o `200` con el producto inactivo si tenía ventas, pedidos o ingresos. Los inactivos no salen en listados ni en el POS, salvo para el administrador con `incluirInactivos=true`. Para reactivarlo, el `PUT` acepta `activo`.
5. **Venta (`POST /api/ventas`):** entrada con `items` (`productoId`, `cantidad`, `descuentoId` o `descuentoLibrePct`), `descuentoVentaId` o `descuentoVentaLibrePct`, `clienteId` opcional, `medioPago`, `recibido` y `referencia`. Las líneas guardan una copia del nombre, el precio, la tarifa y el descuento aplicado.
6. **Anulación de ventas:** `POST /api/ventas/:id/anular` con `motivo` de 5 a 255 caracteres.
7. **Pedidos:** `proveedorId`, `notas` e `items` (`productoId`, `cantidad`). Enviar, cancelar y cerrar no llevan cuerpo. **Ya no existe `recibir`:** la mercancía entra por un documento de ingreso. El pedido devuelve por producto `cantidad`, `cantidadRecibida` y `pendiente`. El envío espera al servidor de correo y, si falla, se puede reenviar.
8. **Gestión de usuarios:** `PATCH :id/rol` con `rol`, `PATCH :id/estado` con `activo` y `PATCH :id/solicitud` con `accion` (`aprobar` o `rechazar`).
9. **Tope de descuento:** `GET/PUT /api/parametros/descuento-maximo` con `porcentaje` (0 a 100, por defecto 10); solo administradores lo cambian.
10. **Comprobante:** `GET /api/ventas/:id` incluye el bloque `negocio` (nombre, NIT, dirección, teléfono y mensaje) tomado de variables de entorno `NEGOCIO_*`.
11. **Ranking:** muestra nombre, número de ventas y total de cada empleado; lo ven todos los roles, como se aprobó.
12. **Cron local:** la revisión de stock de `server.js` también pasa a las 7:00 a. m. (hora de Colombia) y solo envía correo si `ENVIAR_ALERTAS_STOCK=true`.
13. **Ingreso de mercancía (`POST /api/ingresos`):** entrada con `pedidoId`, `remision` y `observaciones` (opcionales) y `lineas` (`productoId`, `cantidadRecibida`). Solo para pedidos `enviado` o `recibido_parcial`; al menos una línea con cantidad mayor que 0 y ninguna por encima de lo pendiente (`400`). No hay ingresos sin pedido. Numeración `I-000001`.
14. **Estado del pedido tras un ingreso:** `recibido_parcial` si queda algo pendiente, `recibido` si todo llegó. Al anular un ingreso se recalcula con los ingresos que queden. `POST /api/pedidos/:id/cerrar` (administrador) cierra un pedido `recibido_parcial` como `recibido`, descartando lo pendiente.
15. **Anulación de un ingreso:** `POST /api/ingresos/:id/anular` con `motivo` de 5 a 255 caracteres; baja del stock lo que subió y responde `409 STOCK_INSUFICIENTE` si ya no alcanza. Los movimientos de inventario llevan el número del documento como referencia.
16. **Producto: precio y tarifa de IVA.** Al **crear** un producto, el Empleado puede fijar el precio inicial y la tarifa; **cambiarlos** después exige `productos:precio` (solo administrador, §5.5).
17. **Descuento sobre el tope:** al bajar el tope, los descuentos ya creados no se modifican, pero el servidor deja de aceptarlos y de listarlos en el POS (§5.8).
18. **Reenvío del pedido:** `POST /api/pedidos/:id/enviar` se puede repetir mientras `correoEnviado` sea `false`.

**Fuera de alcance de la v2.0:** factura electrónica o fiscal (la tirilla y el documento de ingreso son internos y sin validez fiscal), anulación parcial de una venta, e ingresos de mercancía sin pedido.

---

## 9. Cómo se cambia este contrato

- Todo cambio se hace con un PR que modifique este archivo, antes o junto con el código.
- Un cambio que rompe compatibilidad (renombrar o quitar campos, cambiar códigos) sube la versión mayor. Agregar campos opcionales sube la menor (1.1).
- **La v2.0 es una versión mayor** porque los roles cambian el acceso a endpoints que ya existían (ahora exigen permisos) y porque `PUT` y `DELETE` de productos cambian su comportamiento (§5.5).
- Cada tarea del plan (T27 a T67) debe dejar el contrato al día: si al construirla algo difiere de lo escrito aquí, se corrige el contrato en el mismo PR (§7.2).

---

## 10. Revisión del equipo

Cada integrante revisa el PR de este documento y lo aprueba o deja comentarios. Quien trabaje en frontend revisa sobre todo los campos, los formatos de error y las rutas de la SPA; quien trabaje en backend revisa que los endpoints, validaciones y consultas sean viables.

- [x] Carlos Adrian Zapata (autor)
- [ ] Rafaela Martinez Jimenez
- [ ] Aaron Medina
- [ ] Andres Lozano

La v2.0 amplía mucho el contrato y las casillas se reiniciaron: cada área revisa lo suyo.

- **Carlos:** proveedores, pedidos e ingresos (T37, T50, T65), componentes (T35) y el resumen del Dashboard.
- **Andrés:** productos (T32, T39), descuentos (T41), ventas y reporte (T48, T60) y la navegación (T33, T34).
- **Aaron:** modelo de datos, roles y permisos (T28, T29), actividad (T40), gestión de usuarios (T51) y correo de stock (T52), además de las pantallas de pedidos, gestión y descuentos.
- **Rafaela:** clientes (T38), registro (T30), POS, tirilla e historial (T53, T54), pantalla de ingresos (T66) y el Dashboard (T61, T63).

Al aprobar, marcar la casilla y, cuando estén las cuatro, cambiar el estado del encabezado a "Aprobado".

## 11. Segunda fase (tareas T21 a T26)

| Tarea | Responsable | Resumen | Estado | Sección |
|---|---|---|---|---|
| T21 Mejorar login | Rafaela | Recuperar clave por correo y correo de bienvenida | Hecho | §11.6 |
| T22 Componente nuevo Productos | Aaron | Ver productos con su imagen; la imagen se carga por URL o desde el computador | Hecho | §11.2 |
| T23 Deployar | Carlos y Andrés | Publicar el proyecto en Vercel | Hecho | §11.1 |
| T24 Envío de correo con stock bajo | Aaron | Tarea programada que revisa el stock bajo y envía un correo (la v2.0 la deja en un solo aviso diario, T52) | Hecho (T52) | §11.3 |
| T25 Cambiar contraseña desde el panel principal | Carlos | El usuario con sesión cambia su contraseña | Hecho | §11.5 |
| T26 BD externa | Carlos | Usar una base de datos en la nube (Supabase) en lugar de la local | Hecho | §11.4 |

### 11.1 Deploy en Vercel (T23) · hecho

```text
Navegador ──▶ Vercel ──┬── archivos estáticos (frontend/dist)
                       └── /api/* ──▶ Express como función ──pg──▶ PostgreSQL en Supabase (§11.4)
```

- Frontend y API se publican en **el mismo dominio** de Vercel, igual que en desarrollo con el proxy de Vite. Así la cookie `SameSite=Strict` sigue funcionando y no hace falta CORS.
- La configuración está en `vercel.json` (raíz): instala `backend/` y `frontend/`, compila con `vite build` hacia `frontend/dist`, reenvía `/api/*` a la función y declara los crons (§11.3; la T52 deja uno solo). `api/index.js` exporta la app Express.
- La app Express vive en `backend/app.js` y no enciende el servidor. `backend/server.js` solo se usa en local: comprueba la base, programa la tarea de stock bajo con `node-cron` y llama a `app.listen`.
- En producción `NODE_ENV=production`: la cookie lleva `Secure` y Swagger (`/api/docs`) no se publica.

**Implicaciones de usar funciones de Vercel** (el servidor no queda encendido todo el tiempo: cada petición puede atenderla una copia distinta):

| Qué | Problema | Solución | Estado |
|---|---|---|---|
| CAPTCHA | La memoria no se comparte entre copias | Tabla `captchas` (§6): un solo uso y 5 minutos | Hecho |
| Imágenes subidas | Los archivos del servidor se pierden | Supabase Storage (§11.2) | Hecho |
| Tarea programada | No hay un proceso encendido con temporizador | Vercel Cron llama a un endpoint (§11.3) | Hecho; el correo falta (T24) |
| Correos | Vercel congela la función al responder y el envío se cortaba | `waitUntil` de `@vercel/functions` mantiene viva la función hasta que el correo sale | Hecho |
| Límite de intentos de login (§5.3) | Un contador en memoria no se comparte | Contar los intentos en la base de datos | **Pendiente** |

Variables de entorno (se configuran en Vercel y en `backend/.env`, nunca en el repositorio; la plantilla es `backend/.env.example`):

| Variable | Obligatoria | Qué es |
|---|---|---|
| `DATABASE_URL` | Sí | Conexión a PostgreSQL. En Supabase, la del *Transaction pooler* (puerto 6543), sin `sslmode` |
| `DATABASE_SSL` | En Supabase | `true` para activar SSL. En local se deja vacía |
| `JWT_SECRET` | Sí | Secreto para firmar la sesión. Uno distinto en cada entorno |
| `JWT_EXPIRA` | No (`8h`) | Duración de la sesión |
| `NODE_ENV` | Sí | `development` o `production` |
| `PORT` | No (`3000`) | Puerto local. Vercel lo ignora |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Para enviar correos | Servidor de correo (Gmail con contraseña de aplicación, o Ethereal en pruebas) |
| `FRONTEND_URL` | No | Dirección pública para los enlaces de los correos. Ver §11.6 |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` | Para subir imágenes | Proyecto, llave de servicio (solo en el servidor) y bucket (`productos`, público) |
| `CRON_SECRET` | En Vercel | Secreto que Vercel Cron envía a `/api/tareas/stock-bajo` |
| `ENVIAR_ALERTAS_STOCK` (T52) | No (`false`) | `true` para que la revisión de stock envíe el correo; con otro valor solo escribe en los logs. Evita enviar correos desde un entorno de pruebas |
| `NEGOCIO_NOMBRE`, `NEGOCIO_NIT`, `NEGOCIO_DIRECCION`, `NEGOCIO_TELEFONO`, `NEGOCIO_MENSAJE` (T48) | Para la tirilla | Datos del negocio que salen en el comprobante de venta (bloque `negocio`, §5.11). **Pendiente: los debe entregar el cliente** |

### 11.2 Imágenes de productos (T22) · hecho; la T39 amplía la edición

- El objeto Producto tiene el campo `imagenUrl` (`null` si no tiene). La tabla tiene la columna `imagen_url` (§6).
- **No existe** un endpoint aparte para subir la imagen. La imagen se envía al **crear** el producto con `POST /api/productos`, de una de dos formas (nunca las dos a la vez):
  - **Como URL**, en JSON: `imagenUrl` con una dirección `http` o `https` de máximo 2048 caracteres.
  - **Como archivo**, en `multipart/form-data`: el campo `imagen` (JPEG, PNG o WebP, máximo **4 MB**; Vercel acepta como máximo 4,5 MB por petición) junto con los demás campos como texto. El servidor revisa el contenido real del archivo, lo guarda en Supabase Storage y guarda su URL pública.
- **Editar la imagen (T39, v2.0):** `PUT /api/productos/:id` sí puede cambiarla o quitarla. Con un archivo `imagen` o con `imagenUrl` la reemplaza (y borra la anterior de Supabase Storage si era un archivo); con `imagenUrl: null` la quita; si no viene ninguna de las dos, el producto conserva la que tenía (§5.5).
- Errores de la imagen (en `POST` y `PUT`): `400 VALIDACION` (URL inválida, archivo que no es una imagen permitida, más de 4 MB, o URL y archivo juntos) y `500 ERROR_INTERNO` si Supabase Storage rechaza la subida.
- Frontend: `#/productos` es el catálogo visual con las imágenes; `#/inventario` es la tabla. Las dos comparten la misma vista (`inventario.js`).

### 11.3 Correo de stock bajo (T24 y T52) · hecho

**Regla oficial de stock bajo:** un producto tiene stock bajo cuando tiene **entre 1 y 5 unidades**. Con 0 unidades está **agotado**; con 6 o más está **disponible**. Es la misma regla que usa la tabla del inventario (`STOCK_BAJO = 5` en `frontend/src/js/inventario.js`), el filtro `estado` de `GET /api/productos` y el Dashboard; si cambia, se cambia aquí y en el código a la vez.

#### `GET /api/tareas/stock-bajo`

Lo llama Vercel Cron **una sola vez al día, a las 7:00 a. m. hora de Colombia** (`0 12 * * *` en UTC, porque Vercel usa UTC; ver `vercel.json`). En el plan gratuito de Vercel cada cron puede ejecutarse como máximo una vez al día, con margen de hasta una hora. No se llama desde el frontend. En local, `server.js` programa la misma revisión con `node-cron`, también a las 7:00 a. m. hora de Colombia.

- Acceso: cabecera `Authorization: Bearer <CRON_SECRET>`. Sin ella, o sin `CRON_SECRET` configurado, responde `401 NO_AUTENTICADO`.
- Revisa los productos con `stock BETWEEN 1 AND 5` y los agotados (`stock = 0`), y registra el resultado en los logs.
- Si existen faltantes y `ENVIAR_ALERTAS_STOCK=true` (§11.1), envía **un solo correo** con listas separadas de productos con stock bajo y agotados (nombre y unidades) a todos los usuarios que actualmente tienen `rol = 'administrador'` y `activo = true`. Los destinatarios se consultan en la base de datos en cada ejecución; no se configura una lista manual. Si el indicador está desactivado o no hay productos faltantes, no envía correo.
- La respuesta es `200` e incluye las cantidades y si se envió el correo:

```json
{ "data": { "stockBajo": 3, "agotados": 1, "correoEnviado": true } }
```

Errores: `401 NO_AUTENTICADO`; `500 ERROR_INTERNO` si falla la consulta, no hay administradores activos para notificar o el correo no se entrega a todos los destinatarios.

### 11.4 Base de datos externa (T26) · hecho

- Se usa PostgreSQL en Supabase. No cambia el código de las consultas: solo la `DATABASE_URL`.
- `config/db.js` activa SSL cuando `DATABASE_SSL=true` (Supabase lo exige) y usa un pool de 3 conexiones.
- **Conexión desde Vercel:** se usa el *Transaction pooler* de Supabase (puerto 6543), con el usuario `postgres.<código del proyecto>`. La conexión directa (`db.<proyecto>.supabase.co`) no funciona desde Vercel porque requiere IPv6.
- Las tablas se crean ejecutando `sql/setup.sql` y después `sql/seed.sql`. `setup.sql` **borra y recrea** todas las tablas. Las extensiones `uuid-ossp` y `pg_trgm` están disponibles en Supabase.
- Para agregar tablas o columnas sin borrar datos, aplica en orden los archivos numerados de `sql/migraciones/`. La T28 unificó allí las migraciones anteriores y agregó el esquema v2; los mismos archivos se aplican en local y Supabase. Son reejecutables y no sustituyen `setup.sql`, que borra las tablas.
- La base local se sigue usando para desarrollar. Cada integrante decide con su `.env` a cuál se conecta.
- Al cargar los `.sql` desde PowerShell hay que fijar la codificación antes, o las tildes se guardan mal: `$env:PGCLIENTENCODING="UTF8"`.

### 11.5 Cambiar contraseña (T25)

Interfaz: en el encabezado del inventario, al hacer clic en el nombre del usuario se despliega un menú con la opción **Cambiar contraseña**. Esa opción abre una ventana modal con tres campos: contraseña actual, contraseña nueva y repetir contraseña nueva. Al guardar, el frontend envía la contraseña actual y la nueva. El campo "repetir contraseña nueva" solo sirve para que el navegador compruebe que la persona escribió bien la nueva; por eso no se envía al servidor.

#### `PATCH /api/auth/password`

Entrada:

```json
{ "claveActual": "Clave1234", "claveNueva": "OtraClave5678" }
```

`200 OK`: `{ "data": <Usuario> }`. **La sesión sigue abierta**: no se pide iniciar sesión de nuevo.

Errores:

- `400 VALIDACION` cuando falta un campo, la nueva no cumple §5.2 o es igual a la actual.
- `400 VALIDACION` cuando la contraseña actual es incorrecta, con `detalles: [{ "campo": "claveActual", "mensaje": "La contraseña actual no es correcta" }]`, para que el frontend lo muestre debajo de ese campo. No se usa `401` para no confundirlo con una sesión vencida.
- `401 NO_AUTENTICADO` sin sesión.

Reglas del servidor: compara `claveActual` con el hash guardado usando `bcrypt.compare` y guarda `claveNueva` con `bcrypt` costo 10.
Después del cambio se envía un correo de aviso al usuario (no bloquea la respuesta; si el envío falla, la contraseña ya quedó cambiada).

### 11.6 Recuperar clave y correos (T21) · hecho

La tarjeta T21 no tiene descripción en Trello; esto es lo que está implementado.

- **Recuperar clave** (§5.3): `POST /api/auth/recuperar` y `POST /api/auth/restablecer`. Pantallas `#/recuperar` y `#/restablecer?token=...`.
  - El código del correo vence a los **30 minutos** y sirve una sola vez. En la base solo se guarda su hash (tabla `tokens_recuperacion`, §6). Pedir uno nuevo anula los anteriores.
  - La respuesta de `recuperar` es la misma exista o no el correo, para no revelar quién tiene cuenta.
- **Correo de bienvenida** al registrarse.
- **Correo de aviso** cuando se cambia la contraseña (§11.5).
- Los correos se envían con `nodemailer` (`services/correo.js`) y `waitUntil` (§11.1).
- **Enlace del correo de recuperación:** se arma con la dirección pública de la aplicación. En el computador usa `FRONTEND_URL` o, si no existe, `http://localhost:5173`. En Vercel usa `FRONTEND_URL` solo si **no** es de `localhost`; si no, el dominio del proyecto (variable `VERCEL_PROJECT_PRODUCTION_URL`, que Vercel crea sola). No se arma con la cabecera `Host` de la petición, porque un atacante podría falsificarla.

Lo que sigue pendiente en el login y el registro:

- Validación de los datos del registro en el servidor (§5.2): hoy solo se comprueba en el navegador; la T30 la agrega.
- Límite de intentos de login (§5.3 y §11.1): tarea opcional T64.

### 11.7 Decisiones de esta fase

1. **Vercel para frontend y API en el mismo dominio**, en lugar de separar el backend en otro servicio.
2. **CAPTCHA en la base de datos** (tabla `captchas`) para que funcione en Vercel.
3. **Imágenes en Supabase Storage**, máximo 4 MB, enviadas al crear el producto.
4. **Stock bajo = entre 1 y 5 unidades;** el correo se envía una vez al día, a las 7:00 a. m., a los administradores, e incluye también los agotados (cambió en la v2.0).
5. **Cambiar la contraseña no cierra la sesión** y avisa por correo.
6. **Rutas del frontend con `#`** (`#/login`, `#/inventario`), no con History API (§1.2).

---

## Anexo A. Tareas T27 a T67

Tipo: Back = backend, Front = frontend, Doc = documento, QA = pruebas. Tamaño: S = medio día, M = 1 día, L = 2 días. La tarea T64 es opcional. En Trello la última tarea anterior es la T26.

| Fase | Tarea | Qué se construye | Tipo | Responsable | Tam. | Depende de |
| --- | --- | --- | --- | --- | --- | --- |
| 0 · Acuerdo | T27 | Contrato v2.0: matriz de accesos, modelo de datos, API, reglas de venta, descuentos y pedidos, navegación móvil | Doc | Carlos | M | — |
| 1 · Fundaciones | T28 | Modelo de datos y migraciones v2 (local y Supabase) | Back | Aaron | M | T27 |
|  | T29 | Roles y permisos en el backend | Back | Aaron | L | T28 |
|  | T30 | Registro con "¿Eres empleado?" y validación en el servidor | Back + Front | Rafaela | M | T28 |
|  | T31 | API de resumen del Dashboard | Back | Carlos | S | T28 |
|  | T32 | Filtro por estado en productos | Back | Andrés | S | T27 |
|  | T33 | Cascarón común (menú y encabezado) y ruta `#/dashboard` | Front | Andrés | M | T27 |
|  | T34 | Menú móvil y navegación según el rol | Front | Andrés | M | T29, T33 |
|  | T35 | Componentes compartidos del frontend | Front | Carlos | M | T27 |
|  | T36 | Login con una sola ilustración | Front | Carlos | M | — |
| 2 · Catálogos y Dashboard base | T37 | API de proveedores | Back | Carlos | M | T28, T29 |
|  | T38 | API de clientes | Back | Rafaela | M | T28, T29 |
|  | T39 | API de productos: IVA, proveedor habitual y edición de imagen | Back | Andrés | M | T28, T29 |
|  | T40 | API de actividad reciente | Back | Aaron | M | T28 |
|  | T41 | API de descuentos parametrizables y tope | Back | Andrés | M | T28, T29 |
|  | T42 | Pantalla de proveedores | Front | Carlos | M | T35, T37 |
|  | T43 | Pantalla de clientes | Front | Rafaela | M | T35, T38 |
|  | T44 | Formulario de producto con IVA, proveedor e imagen | Front | Andrés | S | T35, T37, T39 |
|  | T45 | Tarjetas de resumen del Dashboard | Front | Carlos | S | T31, T33 |
|  | T46 | Panel "Stock bajo" | Front | Rafaela | S | T32, T33 |
|  | T47 | Campana de alertas | Front | Carlos | S | T31, T32, T33 |
| 3 · Operación | T48 | API de ventas | Back | Andrés | L | T38, T39, T40, T41 |
|  | T49 | API de anulación de ventas | Back | Carlos | M | T48 |
|  | T50 | API de pedidos (correo al proveedor, estados y cierre) | Back | Carlos | M | T37, T39, T40 |
|  | T51 | API de gestión de usuarios | Back | Aaron | M | T29, T40 |
|  | T52 | Correo diario de stock faltante (completa T24) | Back | Aaron | M | T29 |
|  | T53 | Pantalla POS | Front | Rafaela | L | T35, T48 |
|  | T54 | Tirilla de 80 mm e historial de ventas | Front | Rafaela | M | T48 |
|  | T55 | Pantalla de pedidos | Front | Aaron | L | T35, T50 |
|  | T56 | Pantalla de gestión de usuarios | Front | Aaron | M | T35, T51 |
|  | T57 | Pantalla de descuentos en Gestión | Front | Aaron | M | T35, T41 |
|  | T58 | Tabla de inventario del Dashboard | Front | Andrés | L | T32, T33, T35 |
|  | T59 | Panel "Actividad reciente" | Front | Carlos | S | T33, T40 |
|  | T65 | API de ingresos de mercancía (recibir un pedido y sumar al inventario) | Back | Carlos | M | T39, T40, T50 |
|  | T66 | Pantalla de ingresos de mercancía (Inventario → Ingresos) | Front | Rafaela | M | T35, T65 |
| 4 · Reportes y cierre | T60 | API del reporte de ventas y ranking | Back | Andrés | M | T48 |
|  | T61 | Ventas y ranking en el Dashboard | Front | Rafaela | M | T33, T60 |
|  | T62 | Anular ventas desde el historial | Front | Rafaela | S | T49, T54 |
|  | T63 | Dashboard adaptable y accesible | Front | Rafaela | M | T45, T46, T47, T58, T59, T61 |
|  | T64 | (Opcional) Límite de intentos de login | Back | Rafaela | S | T29 |
|  | T67 | Pruebas finales v2 (por rol y por tamaño de pantalla) | QA | Todos | M | Todas las anteriores |

**Ruta crítica** (la cadena más larga; si una de estas tareas se atrasa, se atrasa todo el proyecto): T27 → T28 → T29 → T39 (o T38 o T41) → T48 → T60 → T61 → T63 → T67. Son unos 11 días hábiles. La cadena de ingresos (T27 → T28 → T29 → T39 → T50 → T65 → T66 → T67) suma 9 días.

**Carga por persona** (días): Carlos 10, Andrés 10, Aaron 10 y Rafaela 10,5 (con la T64 opcional); unos 41 días-persona en total con la T67.

**Para no bloquear al equipo:** las tareas que destraban a más gente se fusionan primero: T27, T28, T29, T33 y T35. T36 (login) y T32 (filtro por estado) se pueden hacer mientras tanto.

Soy yo Aaron Pryor no el bug 