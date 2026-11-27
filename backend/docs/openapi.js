// Descripción de la API en formato OpenAPI 3 (lo que muestra Swagger en /api/docs).
// Es un módulo JavaScript, no un YAML, para poder definir una vez el objeto
// Producto y cada error, y reutilizarlos en todas las rutas.
//
// Si agregas o cambias un endpoint, actualiza este archivo: tests/openapi.test.js
// falla cuando una ruta de Express no está aquí, o al revés.
// El acuerdo del equipo sigue siendo CONTRATO_API.md; esto describe lo implementado.

// ---------- Ayudas para no repetir ----------

const ref = (nombre) => ({ $ref: `#/components/schemas/${nombre}` });

// Respuesta JSON con un solo ejemplo.
const json = (descripcion, esquema, ejemplo) => ({
  description: descripcion,
  content: { 'application/json': { schema: esquema, example: ejemplo } },
});

// Cuerpo de error del contrato §3.2.
const cuerpoError = (codigo, mensaje, detalles) => ({
  error: { codigo, mensaje, ...(detalles ? { detalles } : {}) },
});

// Respuesta de error con uno o varios ejemplos: { 'nombre del caso': cuerpo }.
const error = (descripcion, casos) => ({
  description: descripcion,
  content: {
    'application/json': {
      schema: ref('Error'),
      examples: Object.fromEntries(
        Object.entries(casos).map(([caso, valor]) => [caso, { value: valor }])
      ),
    },
  },
});

const validacion = (detalles) => cuerpoError('VALIDACION', 'Hay campos con errores', detalles);

// ---------- Ejemplos reutilizados ----------

const martillo = {
  id: 1,
  nombre: 'Martillo de uña 16 oz',
  categoria: { id: 1, nombre: 'Herramientas manuales' },
  precio: 28500,
  tarifaIva: 19,
  stock: 12,
  estado: 'disponible',
  proveedor: { id: 3, nombre: 'Distribuidora Andina S.A.S.' },
  activo: true,
  imagenUrl: '/productos/Martillo.png',
  creadoEn: '2026-11-16T00:22:01.429Z',
  actualizadoEn: '2026-11-16T00:22:01.429Z',
};

const serrucho = {
  id: 7,
  nombre: 'Serrucho 20 pulgadas',
  categoria: { id: 1, nombre: 'Herramientas manuales' },
  precio: 32000,
  tarifaIva: 19,
  stock: 8,
  estado: 'disponible',
  proveedor: null,
  activo: true,
  imagenUrl: 'https://ejemplo.com/fotos/serrucho.png',
  creadoEn: '2026-11-16T00:22:12.901Z',
  actualizadoEn: '2026-11-16T00:22:12.901Z',
};

const usuario = {
  id: 7,
  nombre: 'Ana Gómez',
  email: 'ana@ejemplo.com',
  creadoEn: '2026-11-06T15:30:00.000Z',
};

const usuarioSesion = {
  ...usuario,
  rol: 'empleado',
  permisos: ['dashboard:ver', 'ventas:crear', 'productos:ver'],
  solicitudAdmin: null,
  activo: true,
};

// ---------- Errores que se repiten ----------

const noAutenticado = error('Sin sesión, o token inválido o vencido', {
  'Sin cookie': cuerpoError('NO_AUTENTICADO', 'No se encontró una sesión activa'),
  'Token inválido o vencido': cuerpoError('NO_AUTENTICADO', 'Token inválido o expirado'),
  'Usuario eliminado': cuerpoError('NO_AUTENTICADO', 'No se encontró una sesión activa'),
});

const cuentaInactiva = error('La cuenta existe, pero fue inactivada', {
  'Cuenta inactiva': cuerpoError('CUENTA_INACTIVA', 'La cuenta está inactiva'),
});

const sinPermiso = error('El rol no tiene permiso para esta acción', {
  'Sin permiso': cuerpoError('SIN_PERMISO', 'No tienes permiso para realizar esta acción'),
});

const productoNoEncontrado = error('El producto no existe', {
  'No existe': cuerpoError('NO_ENCONTRADO', 'El producto no existe'),
});

const idInvalido = validacion([{ campo: 'id', mensaje: 'Debe ser un número entero positivo' }]);

const nombreRepetido = error('Ya existe otro producto con ese nombre (sin distinguir mayúsculas)', {
  'Nombre repetido': cuerpoError('CONFLICTO', 'Ya existe un producto con ese nombre'),
});

const captchaInvalido = cuerpoError(
  'CAPTCHA_INVALIDO',
  'La verificación es incorrecta o venció. Resuelve el nuevo reto.'
);

const parametroId = {
  name: 'id',
  in: 'path',
  required: true,
  description: 'Id del producto',
  schema: { type: 'integer', minimum: 1, maximum: 2147483647 },
  example: 1,
};

const parametroIdUsuario = {
  name: 'id',
  in: 'path',
  required: true,
  description: 'Id del usuario',
  schema: { type: 'integer', minimum: 1, maximum: 2147483647 },
  example: 7,
};

const conSesion = [{ cookieSesion: [] }];

// ---------- Clientes (T38) ----------

const clienteEjemplo = {
  id: 4,
  tipoPersona: 'natural',
  tipoDocumento: 'CC',
  numeroDocumento: '1020304050',
  digitoVerificacion: null,
  nombre: 'Luis Pérez',
  nombres: 'Luis',
  apellidos: 'Pérez',
  razonSocial: null,
  contacto: null,
  telefono: '3001234567',
  correo: 'luis@ejemplo.com',
  direccion: 'Carrera 7 # 8-9',
  ciudad: 'Bogotá',
  notas: null,
  activo: true,
  creadoEn: '2026-11-21T15:30:00.000Z',
  actualizadoEn: '2026-11-21T15:30:00.000Z',
};

const clienteNoEncontrado = error('El cliente no existe', {
  'No existe': cuerpoError('NO_ENCONTRADO', 'El cliente no existe'),
});

const clienteRepetido = error('Ya existe un cliente con ese tipo y número de documento', {
  'Documento repetido': cuerpoError('CONFLICTO', 'Ya existe un cliente con ese tipo y número de documento'),
});

const parametroIdCliente = { ...parametroId, description: 'Id del cliente' };

const entradaCliente = {
  tipoPersona: 'natural',
  tipoDocumento: 'CC',
  numeroDocumento: '1020304050',
  nombres: 'Luis',
  apellidos: 'Pérez',
  telefono: '3001234567',
  correo: 'luis@ejemplo.com',
  direccion: 'Carrera 7 # 8-9',
  ciudad: 'Bogotá',
};

// ---------- Proveedores (T37) ----------

const proveedorEjemplo = {
  id: 3,
  tipoPersona: 'empresa',
  tipoDocumento: 'NIT',
  numeroDocumento: '900123456',
  digitoVerificacion: '8',
  nombre: 'Ferretodo S.A.S.',
  nombres: null,
  apellidos: null,
  razonSocial: 'Ferretodo S.A.S.',
  contacto: 'Marta Ríos',
  telefono: '6015550123',
  correo: 'ventas@ferretodo.co',
  direccion: 'Calle 13 # 45-67',
  ciudad: 'Bogotá',
  notas: null,
  activo: true,
  creadoEn: '2026-11-27T15:30:00.000Z',
  actualizadoEn: '2026-11-27T15:30:00.000Z',
};

const proveedorNoEncontrado = error('El proveedor no existe', {
  'No existe': cuerpoError('NO_ENCONTRADO', 'El proveedor no existe'),
});

const proveedorRepetido = error('Ya existe un proveedor con ese tipo y número de documento', {
  'Documento repetido': cuerpoError('CONFLICTO', 'Ya existe un proveedor con ese tipo y número de documento'),
});

const parametroIdProveedor = { ...parametroId, description: 'Id del proveedor' };

const entradaProveedor = {
  tipoPersona: 'empresa',
  tipoDocumento: 'NIT',
  numeroDocumento: '900123456',
  digitoVerificacion: '8',
  razonSocial: 'Ferretodo S.A.S.',
  contacto: 'Marta Ríos',
  telefono: '6015550123',
  correo: 'ventas@ferretodo.co',
  direccion: 'Calle 13 # 45-67',
  ciudad: 'Bogotá',
};

// ---------- Pedidos (T50) ----------

const pedidoEjemplo = {
  id: 8,
  numero: 'P-000008',
  proveedor: { id: 4, nombre: 'Distribuidora Andina S.A.S.', correo: 'ventas@andina.com' },
  estado: 'borrador',
  notas: 'Entregar en la mañana',
  lineas: [{ productoId: 15, nombre: 'Martillo de uña 16 oz', cantidad: 20, cantidadRecibida: 0, pendiente: 20 }],
  correoEnviado: null,
  creadoPor: { id: 7, nombre: 'Ana Gómez' },
  enviadoEn: null,
  creadoEn: '2026-11-21T15:30:00.000Z',
  actualizadoEn: '2026-11-21T15:30:00.000Z',
};

const pedidoEnviadoEjemplo = {
  ...pedidoEjemplo,
  estado: 'enviado',
  correoEnviado: true,
  enviadoEn: '2026-11-21T16:00:00.000Z',
  actualizadoEn: '2026-11-21T16:00:00.000Z',
};

const pedidoNoEncontrado = error('El pedido no existe', {
  'No existe': cuerpoError('NO_ENCONTRADO', 'El pedido no existe'),
});

const parametroIdPedido = { ...parametroId, description: 'Id del pedido' };

const entradaPedido = {
  proveedorId: 4,
  notas: 'Entregar en la mañana',
  items: [{ productoId: 15, cantidad: 20 }],
};

// 409 de un cambio de estado que no está permitido (§6.1).
const transicionPedido = (caso, mensaje) =>
  error('El pedido no está en un estado que permita esta acción', {
    [caso]: cuerpoError('TRANSICION_INVALIDA', mensaje),
  });

// ---------- Ingresos de mercancía (T65) ----------

const ingresoEjemplo = {
  id: 5,
  numero: 'I-000005',
  pedido: { id: 8, numero: 'P-000008' },
  proveedor: { id: 4, nombre: 'Distribuidora Andina S.A.S.' },
  recibidoPor: { id: 7, nombre: 'Ana Gómez' },
  remision: 'FV-10234',
  observaciones: 'Llegó una caja golpeada',
  estado: 'registrado',
  lineas: [
    { productoId: 15, nombre: 'Martillo de uña 16 oz', cantidadPedida: 20, pendienteAntes: 20, cantidadRecibida: 12 },
  ],
  creadoEn: '2026-11-22T10:00:00.000Z',
  anulacion: null,
};

// El listado trae solo el encabezado, sin las líneas.
const { lineas: _lineasIngreso, ...ingresoEncabezadoEjemplo } = ingresoEjemplo;

const ingresoAnuladoEjemplo = {
  ...ingresoEjemplo,
  estado: 'anulado',
  anulacion: { por: { id: 1, nombre: 'Carlos Zapata' }, en: '2026-11-22T11:00:00.000Z', motivo: 'Se registró en el pedido equivocado' },
};

const ingresoNoEncontrado = error('El ingreso no existe', {
  'No existe': cuerpoError('NO_ENCONTRADO', 'El ingreso no existe'),
});

const parametroIdIngreso = { ...parametroId, description: 'Id del ingreso' };

const entradaIngreso = {
  pedidoId: 8,
  remision: 'FV-10234',
  observaciones: 'Llegó una caja golpeada',
  lineas: [{ productoId: 15, cantidadRecibida: 12 }],
};

// ---------- Descuentos (T41) ----------

const descuentoEjemplo = {
  id: 2,
  nombre: 'Promo martillos',
  porcentaje: 10,
  alcance: 'producto',
  categoria: null,
  producto: { id: 15, nombre: 'Martillo de uña 16 oz' },
  vigenteDesde: '2026-11-21',
  vigenteHasta: null,
  activo: true,
  creadoPor: { id: 1, nombre: 'Carlos Zapata' },
  creadoEn: '2026-11-21T15:30:00.000Z',
  actualizadoEn: '2026-11-21T15:30:00.000Z',
};

const descuentoNoEncontrado = error('El descuento no existe', {
  'No existe': cuerpoError('NO_ENCONTRADO', 'El descuento no existe'),
});

const parametroIdDescuento = { ...parametroId, description: 'Id del descuento' };

// El ejemplo del §5.1 y §6.1: tres líneas, descuento propio y descuento de la venta.
const ventaResumenEjemplo = {
  id: 31,
  numero: 'V-000031',
  estado: 'registrada',
  vendedor: { id: 7, nombre: 'Ana Gómez' },
  cliente: { id: 4, nombre: 'Distribuidora Andina S.A.S.', tipoDocumento: 'NIT', numeroDocumento: '900123456' },
  subtotal: 78000,
  descuento: 7800,
  base: 70200,
  iva: 10152,
  total: 80352,
  medioPago: 'efectivo',
  recibido: 100000,
  cambio: 19648,
  referencia: null,
  creadoEn: '2026-11-21T15:30:00.000Z',
  anulacion: null,
};

const ventaEjemplo = {
  id: 31,
  numero: 'V-000031',
  estado: 'registrada',
  vendedor: { id: 7, nombre: 'Ana Gómez' },
  cliente: { id: 4, nombre: 'Distribuidora Andina S.A.S.', tipoDocumento: 'NIT', numeroDocumento: '900123456' },
  lineas: [
    { productoId: 15, nombre: 'Martillo de uña 16 oz', precioUnitario: 28500, tarifaIva: 19, cantidad: 2, descuentoId: 2, descuentoNombre: 'Promo martillos', descuentoPct: 10, descuentoValor: 5700, base: 51300, iva: 9747, total: 61047 },
    { productoId: 22, nombre: 'Tornillos (bolsa)', precioUnitario: 4000, tarifaIva: 0, cantidad: 3, descuentoId: 3, descuentoNombre: 'Cliente frecuente', descuentoPct: 10, descuentoValor: 1200, base: 10800, iva: 0, total: 10800 },
    { productoId: 31, nombre: 'Cinta métrica 5 m', precioUnitario: 9000, tarifaIva: 5, cantidad: 1, descuentoId: 3, descuentoNombre: 'Cliente frecuente', descuentoPct: 10, descuentoValor: 900, base: 8100, iva: 405, total: 8505 },
  ],
  subtotal: 78000,
  descuento: 7800,
  base: 70200,
  iva: 10152,
  ivaPorTarifa: [
    { tarifa: 19, base: 51300, iva: 9747 },
    { tarifa: 5, base: 8100, iva: 405 },
    { tarifa: 0, base: 10800, iva: 0 },
  ],
  total: 80352,
  medioPago: 'efectivo',
  recibido: 100000,
  cambio: 19648,
  referencia: null,
  creadoEn: '2026-11-21T15:30:00.000Z',
  anulacion: null,
  negocio: {
    nombre: 'Ferretería El Tornillo',
    nit: '900.000.000-0',
    direccion: 'Calle 1 # 2-3',
    telefono: '3000000000',
    mensaje: 'Gracias por su compra',
  },
};

// ---------- Documento ----------

export const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'FerroAdmin API',
    version: '1.0.0',
    description: [
      'API del sistema de inventario FerroAdmin. El acuerdo del equipo es `CONTRATO_API.md`; esta página describe lo que está implementado.',
      '',
      '**Cómo probar las rutas protegidas desde esta página**',
      '',
      '1. Ejecuta `GET /api/auth/captcha` y copia el `captchaId`. La `pregunta` es una suma.',
      '2. Ejecuta `POST /api/auth/login` con tu correo, tu clave, ese `captchaId` y el resultado de la suma en `captchaRespuesta`.',
      '3. El navegador guarda la cookie `ferro_token` y la envía sola: ya puedes ejecutar las rutas de categorías y productos.',
      '',
      'La cookie es `HttpOnly`, así que no se escribe en el botón **Authorize**: se obtiene iniciando sesión. Cada CAPTCHA sirve una sola vez y vence a los 5 minutos.',
      '',
      'Todos los errores tienen la misma forma: `{ "error": { "codigo", "mensaje", "detalles" } }`. `detalles` viene cuando la validación identifica campos específicos.',
    ].join('\n'),
  },
  servers: [{ url: '/', description: 'Este servidor' }],
  tags: [
    { name: 'Productos', description: 'CRUD del inventario (CONTRATO_API.md §5.5). Requieren sesión.' },
    { name: 'Categorías', description: 'Lista para el formulario y el filtro (§5.4). Requiere sesión.' },
    { name: 'Clientes', description: 'Clientes del POS: personas naturales y empresas (T38, §5.9).' },
    { name: 'Proveedores', description: 'Proveedores de la ferretería: personas naturales y empresas, con correo obligatorio (T37, §5.10).' },
    { name: 'Pedidos', description: 'Pedidos de compra a proveedores: borrador, envío por correo, cancelación y cierre (T50, §5.12). Un pedido no suma stock: lo hace el ingreso de mercancía.' },
    { name: 'Ingresos', description: 'Ingresos de mercancía: el documento que suma al inventario lo que llegó de un pedido, y su anulación (T65, §5.13).' },
    { name: 'Descuentos', description: 'Descuentos parametrizables y tope máximo (T41, §5.8).' },
    { name: 'Ventas', description: 'Ventas del POS (T48, §5.11). Requieren `ventas:crear`.' },
    { name: 'Actividad', description: 'Actividad reciente del Dashboard. Requiere sesión y `dashboard:ver`.' },
    { name: 'Dashboard', description: 'Resumen del inventario para el Dashboard. Requiere sesión y `dashboard:ver`.' },
    { name: 'Usuarios', description: 'Gestión de usuarios, roles y solicitudes. Requiere `usuarios:gestionar`.' },
    { name: 'Tareas programadas', description: 'Tareas invocadas por Vercel Cron con secreto Bearer.' },
    { name: 'Autenticación', description: 'CAPTCHA, registro, inicio y cierre de sesión (§5.3).' },
    { name: 'Estado', description: 'Comprobación de que el servidor responde (§5.6).' },
  ],

  paths: {
    // ----- Productos -----
    '/api/productos': {
      get: {
        tags: ['Productos'],
        summary: 'Listar, buscar, filtrar, ordenar y paginar',
        description:
          'Requiere `productos:ver`. Todos los parámetros son opcionales. Por defecto los productos inactivos no salen. Si no hay resultados responde 200 con `data: []` (no es un 404). `meta.total` cuenta todos los productos que cumplen los filtros, no solo los de la página.',
        security: conSesion,
        parameters: [
          {
            name: 'buscar',
            in: 'query',
            description: 'Coincidencia parcial en el nombre, sin distinguir mayúsculas',
            schema: { type: 'string', maxLength: 100 },
            example: 'mart',
          },
          {
            name: 'categoriaId',
            in: 'query',
            description: 'Solo productos de esa categoría',
            schema: { type: 'integer', minimum: 1 },
          },
          {
            name: 'estado',
            in: 'query',
            description: 'Estado del stock (T32): agotado = 0 unidades, bajo = 1 a 5, disponible = 6 o más',
            schema: { type: 'string', enum: ['disponible', 'bajo', 'agotado'] },
          },
          {
            name: 'proveedorId',
            in: 'query',
            description: 'Solo productos cuyo proveedor habitual es ese (T39)',
            schema: { type: 'integer', minimum: 1 },
          },
          {
            name: 'incluirInactivos',
            in: 'query',
            description:
              'Incluir los productos inactivos (T39). Solo lo respetan los administradores; para los demás se ignora',
            schema: { type: 'boolean', default: false },
          },
          {
            name: 'pagina',
            in: 'query',
            description: 'Página pedida',
            schema: { type: 'integer', minimum: 1, default: 1 },
          },
          {
            name: 'limite',
            in: 'query',
            description: 'Productos por página',
            schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
          },
          {
            name: 'orden',
            in: 'query',
            description: 'Columna de ordenamiento',
            schema: { type: 'string', enum: ['nombre', 'precio', 'stock', 'creadoEn'], default: 'nombre' },
          },
          {
            name: 'direccion',
            in: 'query',
            description: 'Sentido del ordenamiento',
            schema: { type: 'string', enum: ['asc', 'desc'], default: 'asc' },
          },
        ],
        responses: {
          200: json('Lista de productos', ref('ListaProductos'), {
            data: [martillo],
            meta: { total: 1, pagina: 1, limite: 20, totalPaginas: 1 },
          }),
          400: error('Algún parámetro es inválido', {
            'pagina y orden inválidos': validacion([
              { campo: 'pagina', mensaje: 'Debe ser un número entero mayor o igual a 1' },
              { campo: 'orden', mensaje: 'Debe ser uno de: nombre, precio, stock, creadoEn' },
            ]),
          }),
          401: noAutenticado,
          403: sinPermiso,
        },
      },
      post: {
        tags: ['Productos'],
        summary: 'Crear un producto',
        description: [
          'Los 4 campos son obligatorios. `tarifaIva` (0, 5 o 19; por defecto 19) y `proveedorId` (un proveedor activo; por defecto sin proveedor) son opcionales. `id`, `creadoEn` y `actualizadoEn` se ignoran si vienen en el cuerpo.',
          '',
          'La imagen es opcional y se puede enviar de dos formas, nunca las dos a la vez:',
          '',
          '- **Como URL**, en JSON: el campo `imagenUrl` con una dirección `http` o `https` de máximo 2048 caracteres. En JSON los tipos son estrictos: `"2"` (texto) no vale como `categoriaId`.',
          '- **Como archivo**, en `multipart/form-data`: el campo `imagen` con un JPEG, PNG o WebP de máximo 4 MB. Los demás campos viajan como texto y el servidor los convierte a número. El archivo se guarda en Supabase Storage, así que necesita `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` en el `.env`.',
          '',
          'Sin imagen, el producto queda con `imagenUrl: null`.',
          '',
          'Requiere `productos:editar`.',
        ].join('\n'),
        security: conSesion,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: ref('ProductoCrear'),
              example: {
                nombre: 'Serrucho 20 pulgadas',
                categoriaId: 1,
                precio: 32000,
                stock: 8,
                imagenUrl: 'https://ejemplo.com/fotos/serrucho.png',
              },
            },
            'multipart/form-data': { schema: ref('ProductoCrearConArchivo') },
          },
        },
        responses: {
          201: json('Producto creado', ref('RespuestaProducto'), { data: serrucho }),
          400: error('Campos faltantes o inválidos, categoría inexistente, imagen inválida o JSON mal formado', {
            'URL de imagen inválida': validacion([
              { campo: 'imagenUrl', mensaje: 'La URL debe comenzar con http o https' },
            ]),
            'Archivo y URL a la vez': validacion([
              { campo: 'imagenUrl', mensaje: 'Elige una URL o un archivo, no ambos' },
            ]),
            'El archivo no es una imagen permitida': cuerpoError('VALIDACION', 'El archivo debe ser JPEG, PNG o WebP'),
            'El archivo supera 4 MB': cuerpoError('VALIDACION', 'La imagen no puede superar 4 MB'),
            'Campos inválidos': validacion([
              { campo: 'nombre', mensaje: 'Debe tener entre 2 y 120 caracteres' },
              { campo: 'precio', mensaje: 'Debe ser un número mayor o igual a 0' },
              { campo: 'stock', mensaje: 'Debe ser un número entero mayor o igual a 0' },
            ]),
            'La categoría no existe': validacion([
              { campo: 'categoriaId', mensaje: 'La categoría no existe' },
            ]),
            'JSON mal formado': cuerpoError('VALIDACION', 'El cuerpo de la petición no es un JSON válido'),
          }),
          401: noAutenticado,
          403: sinPermiso,
          409: nombreRepetido,
          500: error('Solo al subir un archivo: el almacenamiento de imágenes no está configurado o no responde', {
            'Almacenamiento sin configurar': cuerpoError(
              'ERROR_INTERNO',
              'El almacenamiento de imágenes no está configurado'
            ),
          }),
        },
      },
    },

    '/api/productos/{id}': {
      get: {
        tags: ['Productos'],
        summary: 'Detalle de un producto',
        description: 'Requiere `productos:ver`.',
        security: conSesion,
        parameters: [parametroId],
        responses: {
          200: json('El producto', ref('RespuestaProducto'), { data: martillo }),
          400: error('El id no es un entero positivo', { 'Id inválido': idInvalido }),
          401: noAutenticado,
          403: sinPermiso,
          404: productoNoEncontrado,
        },
      },
      put: {
        tags: ['Productos'],
        summary: 'Actualizar un producto (reemplazo completo)',
        description:
          [
            'Requiere `productos:editar`. Reemplaza nombre, categoría, precio y stock: si falta alguno responde 400. `creadoEn` no cambia y `actualizadoEn` se renueva. Guardar un producto con su mismo nombre no es conflicto.',
            '',
            'Opcionales (si no vienen, se conservan):',
            '',
            '- `tarifaIva`: 0, 5 o 19.',
            '- `proveedorId`: un proveedor activo, o `null` para quitarlo.',
            '- `activo`: `false` inactiva y `true` reactiva. Cambiarlo requiere `productos:eliminar`.',
            '- Imagen (T39): un archivo `imagen` (`multipart/form-data`) o `imagenUrl` la reemplazan; `imagenUrl: null` la quita. Si la anterior estaba en Supabase Storage, se borra.',
            '',
            '**Permisos finos:** un Empleado puede editar, pero si el `precio` o la `tarifaIva` son distintos de los actuales responde 403 (se exige `productos:precio`). Mandar los mismos valores no es un cambio.',
          ].join('\n'),
        security: conSesion,
        parameters: [parametroId],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: ref('ProductoEditar'),
              example: {
                nombre: 'Serrucho 22 pulgadas',
                categoriaId: 1,
                precio: 35000.5,
                tarifaIva: 19,
                stock: 10,
                proveedorId: null,
                imagenUrl: null,
              },
            },
            'multipart/form-data': { schema: ref('ProductoEditarConArchivo') },
          },
        },
        responses: {
          200: json('Producto actualizado', ref('RespuestaProducto'), {
            data: {
              ...serrucho,
              nombre: 'Serrucho 22 pulgadas',
              precio: 35000.5,
              stock: 10,
              imagenUrl: null,
              actualizadoEn: '2026-11-16T00:22:14.145Z',
            },
          }),
          400: error('Faltan campos, son inválidos o el id no es un entero positivo', {
            'Faltan campos': validacion([
              { campo: 'categoriaId', mensaje: 'La categoría es obligatoria' },
              { campo: 'precio', mensaje: 'El precio es obligatorio' },
              { campo: 'stock', mensaje: 'El stock es obligatorio' },
            ]),
            'Id inválido': idInvalido,
            'Proveedor inactivo': validacion([{ campo: 'proveedorId', mensaje: 'El proveedor está inactivo' }]),
          }),
          401: noAutenticado,
          403: error('El rol no tiene el permiso, o un Empleado intenta cambiar precio, IVA o el estado activo', {
            'Cambiar el precio o el IVA': cuerpoError(
              'SIN_PERMISO',
              'No tienes permiso para cambiar el precio o la tarifa de IVA del producto'
            ),
            'Inactivar o reactivar': cuerpoError(
              'SIN_PERMISO',
              'No tienes permiso para inactivar o reactivar el producto'
            ),
          }),
          404: productoNoEncontrado,
          409: nombreRepetido,
        },
      },
      delete: {
        tags: ['Productos'],
        summary: 'Eliminar o inactivar un producto',
        description:
          'Requiere `productos:eliminar` (solo administradores). Si el producto no tiene historia, se elimina (204). Si tiene historia (ventas, pedidos, ingresos, movimientos de inventario o descuentos), no se borra: se inactiva y responde 200 con el producto. Repetirlo sobre un producto ya inactivo responde 200 igual.',
        security: conSesion,
        parameters: [parametroId],
        responses: {
          200: json('Tenía historia: quedó inactivo', ref('RespuestaProducto'), {
            data: { ...martillo, activo: false },
          }),
          204: { description: 'Eliminado. La respuesta no lleva cuerpo.' },
          400: error('El id no es un entero positivo', { 'Id inválido': idInvalido }),
          401: noAutenticado,
          403: sinPermiso,
          404: productoNoEncontrado,
        },
      },
    },

    '/api/productos/{id}/stock': {
      patch: {
        tags: ['Productos'],
        summary: 'Sumar o restar stock',
        description:
          'Requiere `stock:ajustar`. Registra una entrada (cantidad positiva) o una salida (negativa) sin tocar el resto del producto. Se resuelve con un solo `UPDATE` atómico: si dos personas venden la última unidad a la vez, solo una pasa.',
        security: conSesion,
        parameters: [parametroId],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: ref('AjusteStock'), example: { cantidad: -3 } },
          },
        },
        responses: {
          200: json('Producto con el stock actualizado', ref('RespuestaProducto'), {
            data: { ...serrucho, stock: 5, actualizadoEn: '2026-11-16T00:22:14.249Z' },
          }),
          400: error('Cantidad inválida o id que no es un entero positivo', {
            'Cantidad inválida': validacion([
              { campo: 'cantidad', mensaje: 'Debe ser un número entero distinto de 0' },
            ]),
            'Id inválido': idInvalido,
          }),
          401: noAutenticado,
          403: sinPermiso,
          404: productoNoEncontrado,
          409: error('La salida dejaría el stock en negativo. El stock no cambia.', {
            'Stock insuficiente': cuerpoError(
              'STOCK_INSUFICIENTE',
              'No hay stock suficiente para registrar esa salida'
            ),
          }),
        },
      },
    },

    // ----- Categorías -----
    '/api/categorias': {
      get: {
        tags: ['Categorías'],
        summary: 'Listar categorías',
        description: 'Requiere `productos:ver`. Ordenadas por nombre y sin paginación. Se cargan con `sql/seed.sql`; no hay CRUD de categorías.',
        security: conSesion,
        responses: {
          200: json(
            'Lista de categorías',
            { type: 'object', properties: { data: { type: 'array', items: ref('Categoria') } } },
            {
              data: [
                { id: 5, nombre: 'Electricidad' },
                { id: 3, nombre: 'Ferretería' },
                { id: 2, nombre: 'Herramientas eléctricas' },
                { id: 1, nombre: 'Herramientas manuales' },
                { id: 4, nombre: 'Pinturas' },
              ],
            }
          ),
          401: noAutenticado,
          403: sinPermiso,
        },
      },
    },

    // ----- Actividad -----
    '/api/actividad': {
      get: {
        tags: ['Actividad'],
        summary: 'Listar actividad reciente',
        description: 'Requiere `dashboard:ver`. Ordena de la más reciente a la más antigua.',
        security: conSesion,
        parameters: [
          {
            name: 'limite',
            in: 'query',
            description: 'Cantidad máxima de actividades',
            schema: { type: 'integer', minimum: 1, maximum: 50, default: 5 },
          },
        ],
        responses: {
          200: json('Actividad reciente', {
            type: 'object',
            properties: { data: { type: 'array', items: ref('Actividad') } },
          }, {
            data: [{
              id: 120,
              tipo: 'venta_registrada',
              descripcion: 'Venta V-000031 por $80.352',
              usuario: { id: 7, nombre: 'Ana Gómez' },
              creadoEn: '2026-11-21T15:30:00.000Z',
            }],
          }),
          400: error('El límite es inválido', {
            'Límite fuera de rango': validacion([
              { campo: 'limite', mensaje: 'Debe ser un número entero entre 1 y 50' },
            ]),
          }),
          401: noAutenticado,
          403: sinPermiso,
        },
      },
    },

    // ----- Dashboard -----
    '/api/dashboard/resumen': {
      get: {
        tags: ['Dashboard'],
        summary: 'Resumen del inventario',
        description: 'Requiere `dashboard:ver`. Cuenta los productos activos: agotado = 0 unidades, stock bajo = de 1 a 5, en stock = 6 o más. La campana de alertas muestra `stockBajo + agotados`.',
        security: conSesion,
        responses: {
          200: json('Contadores del inventario', {
            type: 'object',
            properties: {
              data: {
                type: 'object',
                properties: {
                  totalProductos: { type: 'integer', example: 120 },
                  enStock: { type: 'integer', example: 95 },
                  stockBajo: { type: 'integer', example: 18 },
                  agotados: { type: 'integer', example: 7 },
                },
              },
            },
          }, {
            data: { totalProductos: 120, enStock: 95, stockBajo: 18, agotados: 7 },
          }),
          401: noAutenticado,
          403: sinPermiso,
        },
      },
    },

    // ----- Reporte de ventas y ranking (T60) -----
    '/api/dashboard/ventas': {
      get: {
        tags: ['Dashboard'],
        summary: 'Reporte de ventas y ranking de vendedores',
        description: [
          'Requiere `dashboard:ver`. `desde` y `hasta` son días en hora de Colombia; `hasta` incluye todo ese día.',
          '',
          '- **Periodo por defecto:** este mes hasta hoy. Si solo llega `hasta`, `desde` es el primer día de ese mes; si solo llega `desde`, `hasta` es hoy.',
          '- **Administrador** (`ventas:ver_todas`): totales de todos; con `usuarioId`, solo los de ese vendedor.',
          '- **Empleado:** recibe solo sus propios totales (se ignora `usuarioId`), pero **sí** recibe el ranking.',
          '- Las ventas anuladas no suman en los totales ni en el ranking; `ventasAnuladas` dice cuántas hubo en el periodo.',
          '- `ranking` trae los 5 primeros por total vendido, de toda la tienda. `ticketPromedio` es `totalVentas / numeroVentas`, redondeado (0 si no hay ventas).',
        ].join('\n'),
        security: conSesion,
        parameters: [
          { name: 'desde', in: 'query', schema: { type: 'string', format: 'date' }, description: 'Por defecto, el primer día del mes' },
          { name: 'hasta', in: 'query', schema: { type: 'string', format: 'date' }, description: 'Por defecto, hoy' },
          { name: 'usuarioId', in: 'query', description: 'Solo administradores: totales de ese vendedor', schema: { type: 'integer', minimum: 1 } },
        ],
        responses: {
          200: json('Totales del periodo y ranking', {
            type: 'object',
            properties: { data: ref('ReporteVentas') },
          }, {
            data: {
              periodo: { desde: '2026-11-01', hasta: '2026-11-21' },
              totalVentas: 4520000,
              numeroVentas: 63,
              ticketPromedio: 71746,
              ventasAnuladas: 2,
              ranking: [
                { posicion: 1, usuarioId: 7, nombre: 'Ana Gómez', numeroVentas: 31, total: 2310000 },
                { posicion: 2, usuarioId: 1, nombre: 'Carlos Zapata', numeroVentas: 32, total: 2210000 },
              ],
            },
          }),
          400: error('Algún parámetro es inválido', {
            'Fecha inválida': validacion([{ campo: 'desde', mensaje: 'Debe ser una fecha AAAA-MM-DD' }]),
            'Fechas al revés': validacion([{ campo: 'hasta', mensaje: 'No puede ser anterior a desde' }]),
            'usuarioId inválido': validacion([{ campo: 'usuarioId', mensaje: 'Debe ser un número entero positivo' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
        },
      },
    },

    // ----- Descuentos (T41) -----
    '/api/descuentos': {
      get: {
        tags: ['Descuentos'],
        summary: 'Listar descuentos',
        description: [
          'Requiere `ventas:crear` o `descuentos:gestionar`.',
          '',
          '- **Administrador** (`descuentos:gestionar`): ve todos y filtra como quiera.',
          '- **Empleado** (solo `ventas:crear`): recibe siempre y únicamente los descuentos **activos, vigentes y que no superan el tope**, para el POS. Los filtros `activo` y `soloVigentes` se ignoran.',
          '',
          'Con `productoId` se limita a los de ese producto, los de su categoría y los de toda la venta; con `categoriaId`, a los de esa categoría y los de toda la venta. Vigente = hoy (hora de Colombia) está entre `vigenteDesde` y `vigenteHasta`; las fechas vacías no limitan.',
        ].join('\n'),
        security: conSesion,
        parameters: [
          { name: 'buscar', in: 'query', description: 'Parte del nombre', schema: { type: 'string', maxLength: 100 } },
          { name: 'alcance', in: 'query', schema: { type: 'string', enum: ['venta', 'categoria', 'producto'] } },
          { name: 'activo', in: 'query', description: 'Solo administradores', schema: { type: 'boolean' } },
          { name: 'soloVigentes', in: 'query', description: 'Solo administradores', schema: { type: 'boolean', default: false } },
          { name: 'productoId', in: 'query', schema: { type: 'integer', minimum: 1 } },
          { name: 'categoriaId', in: 'query', schema: { type: 'integer', minimum: 1 } },
          { name: 'pagina', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limite', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
        ],
        responses: {
          200: json('Lista de descuentos', ref('ListaDescuentos'), {
            data: [descuentoEjemplo],
            meta: { total: 1, pagina: 1, limite: 20, totalPaginas: 1 },
          }),
          400: error('Algún parámetro es inválido', {
            'Alcance inválido': validacion([{ campo: 'alcance', mensaje: 'Debe ser venta, categoria o producto' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
        },
      },
      post: {
        tags: ['Descuentos'],
        summary: 'Crear un descuento',
        description:
          'Requiere `descuentos:gestionar`. Nace activo. El `porcentaje` no puede superar el tope. `alcance` `categoria` exige `categoriaId` y `producto` exige `productoId`; la otra referencia se ignora.',
        security: conSesion,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: ref('DescuentoEntrada'),
              example: { nombre: 'Promo martillos', porcentaje: 10, alcance: 'producto', productoId: 15, vigenteDesde: '2026-11-21', vigenteHasta: null },
            },
          },
        },
        responses: {
          201: json('Descuento creado', ref('RespuestaDescuento'), { data: descuentoEjemplo }),
          400: error('Campos inválidos o porcentaje por encima del tope', {
            'Supera el tope': validacion([{ campo: 'porcentaje', mensaje: 'No puede superar el tope de descuento (10 %)' }]),
            'Falta el producto': validacion([{ campo: 'productoId', mensaje: 'Con alcance producto, el producto es obligatorio' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
          409: error('Ya existe un descuento con ese nombre', {
            'Nombre repetido': cuerpoError('CONFLICTO', 'Ya existe un descuento con ese nombre'),
          }),
        },
      },
    },

    '/api/descuentos/{id}': {
      get: {
        tags: ['Descuentos'],
        summary: 'Detalle de un descuento',
        description: 'Requiere `descuentos:gestionar`.',
        security: conSesion,
        parameters: [parametroIdDescuento],
        responses: {
          200: json('El descuento', ref('RespuestaDescuento'), { data: descuentoEjemplo }),
          400: error('El id no es un entero positivo', { 'Id inválido': idInvalido }),
          401: noAutenticado,
          403: sinPermiso,
          404: descuentoNoEncontrado,
        },
      },
      put: {
        tags: ['Descuentos'],
        summary: 'Editar un descuento',
        description: 'Requiere `descuentos:gestionar`. Reemplaza los mismos campos del POST; el porcentaje tampoco puede superar el tope.',
        security: conSesion,
        parameters: [parametroIdDescuento],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: ref('DescuentoEntrada'),
              example: { nombre: 'Promo martillos', porcentaje: 8, alcance: 'producto', productoId: 15, vigenteDesde: null, vigenteHasta: '2026-12-31' },
            },
          },
        },
        responses: {
          200: json('Descuento actualizado', ref('RespuestaDescuento'), { data: { ...descuentoEjemplo, porcentaje: 8 } }),
          400: error('Campos inválidos, porcentaje por encima del tope o id inválido', {
            'Id inválido': idInvalido,
            'Fechas al revés': validacion([{ campo: 'vigenteHasta', mensaje: 'No puede ser anterior a vigenteDesde' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
          404: descuentoNoEncontrado,
          409: error('Ya existe un descuento con ese nombre', {
            'Nombre repetido': cuerpoError('CONFLICTO', 'Ya existe un descuento con ese nombre'),
          }),
        },
      },
    },

    '/api/descuentos/{id}/estado': {
      patch: {
        tags: ['Descuentos'],
        summary: 'Activar o inactivar un descuento',
        description: 'Requiere `descuentos:gestionar`. Los descuentos no se borran: se inactivan.',
        security: conSesion,
        parameters: [parametroIdDescuento],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: ref('CambioEstado'), example: { activo: false } } },
        },
        responses: {
          200: json('Descuento con su estado nuevo', ref('RespuestaDescuento'), { data: { ...descuentoEjemplo, activo: false } }),
          400: error('activo no es booleano o el id es inválido', {
            'activo inválido': validacion([{ campo: 'activo', mensaje: 'Debe ser true o false' }]),
            'Id inválido': idInvalido,
          }),
          401: noAutenticado,
          403: sinPermiso,
          404: descuentoNoEncontrado,
        },
      },
    },

    // ----- Clientes (T38) -----
    '/api/clientes': {
      get: {
        tags: ['Clientes'],
        summary: 'Listar clientes',
        description:
          'Requiere `clientes:editar`. `buscar` mira el nombre (o la razón social) y el número de documento: es la búsqueda rápida del POS. Se ordenan por nombre.',
        security: conSesion,
        parameters: [
          { name: 'buscar', in: 'query', description: 'Parte del nombre o del número de documento', schema: { type: 'string', maxLength: 100 } },
          { name: 'activo', in: 'query', schema: { type: 'boolean' } },
          { name: 'tipoPersona', in: 'query', schema: { type: 'string', enum: ['natural', 'empresa'] } },
          { name: 'pagina', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limite', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
        ],
        responses: {
          200: json('Lista de clientes', ref('ListaClientes'), {
            data: [clienteEjemplo],
            meta: { total: 1, pagina: 1, limite: 20, totalPaginas: 1 },
          }),
          400: error('Algún parámetro es inválido', {
            'Tipo inválido': validacion([{ campo: 'tipoPersona', mensaje: 'Debe ser natural o empresa' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
        },
      },
      post: {
        tags: ['Clientes'],
        summary: 'Crear un cliente',
        description:
          'Requiere `clientes:editar`. Nace activo. Una empresa usa `NIT` con su `digitoVerificacion`, que el servidor comprueba (módulo 11). El teléfono se guarda solo con dígitos (y el `+` inicial).',
        security: conSesion,
        requestBody: {
          required: true,
          content: { 'application/json': { schema: ref('ClienteEntrada'), example: entradaCliente } },
        },
        responses: {
          201: json('Cliente creado', ref('RespuestaCliente'), { data: clienteEjemplo }),
          400: error('Campos inválidos', {
            'Faltan nombres': validacion([{ campo: 'nombres', mensaje: 'Debe tener entre 2 y 80 caracteres' }]),
            'Dígito de verificación': validacion([{ campo: 'digitoVerificacion', mensaje: 'El dígito de verificación no corresponde al NIT' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
          409: clienteRepetido,
        },
      },
    },

    '/api/clientes/{id}': {
      get: {
        tags: ['Clientes'],
        summary: 'Detalle de un cliente',
        description: 'Requiere `clientes:editar`.',
        security: conSesion,
        parameters: [parametroIdCliente],
        responses: {
          200: json('El cliente', ref('RespuestaCliente'), { data: clienteEjemplo }),
          400: error('El id no es un entero positivo', { 'Id inválido': idInvalido }),
          401: noAutenticado,
          403: sinPermiso,
          404: clienteNoEncontrado,
        },
      },
      put: {
        tags: ['Clientes'],
        summary: 'Editar un cliente',
        description: 'Requiere `clientes:editar`. Reemplaza los mismos campos del POST.',
        security: conSesion,
        parameters: [parametroIdCliente],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: ref('ClienteEntrada'), example: { ...entradaCliente, ciudad: 'Medellín' } } },
        },
        responses: {
          200: json('Cliente actualizado', ref('RespuestaCliente'), { data: { ...clienteEjemplo, ciudad: 'Medellín' } }),
          400: error('Campos inválidos o id inválido', {
            'Id inválido': idInvalido,
            'Teléfono inválido': validacion([{ campo: 'telefono', mensaje: 'Debe tener de 7 a 15 dígitos (puede empezar por +)' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
          404: clienteNoEncontrado,
          409: clienteRepetido,
        },
      },
    },

    '/api/clientes/{id}/estado': {
      patch: {
        tags: ['Clientes'],
        summary: 'Activar o inactivar un cliente',
        description: 'Requiere `clientes:inactivar` (solo administradores). Los clientes no se borran: se inactivan.',
        security: conSesion,
        parameters: [parametroIdCliente],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: ref('CambioEstado'), example: { activo: false } } },
        },
        responses: {
          200: json('Cliente con su estado nuevo', ref('RespuestaCliente'), { data: { ...clienteEjemplo, activo: false } }),
          400: error('activo no es booleano o el id es inválido', {
            'activo inválido': validacion([{ campo: 'activo', mensaje: 'Debe ser true o false' }]),
            'Id inválido': idInvalido,
          }),
          401: noAutenticado,
          403: sinPermiso,
          404: clienteNoEncontrado,
        },
      },
    },

    // ----- Proveedores (T37) -----
    '/api/proveedores': {
      get: {
        tags: ['Proveedores'],
        summary: 'Listar proveedores',
        description:
          'Requiere `proveedores:ver` (administrador y empleado). `buscar` mira el nombre (o la razón social) y el número de documento. Se ordenan por nombre.',
        security: conSesion,
        parameters: [
          { name: 'buscar', in: 'query', description: 'Parte del nombre o del número de documento', schema: { type: 'string', maxLength: 100 } },
          { name: 'activo', in: 'query', schema: { type: 'boolean' } },
          { name: 'tipoPersona', in: 'query', schema: { type: 'string', enum: ['natural', 'empresa'] } },
          { name: 'pagina', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limite', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
        ],
        responses: {
          200: json('Lista de proveedores', ref('ListaProveedores'), {
            data: [proveedorEjemplo],
            meta: { total: 1, pagina: 1, limite: 20, totalPaginas: 1 },
          }),
          400: error('Algún parámetro es inválido', {
            'Tipo inválido': validacion([{ campo: 'tipoPersona', mensaje: 'Debe ser natural o empresa' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
        },
      },
      post: {
        tags: ['Proveedores'],
        summary: 'Crear un proveedor',
        description:
          'Requiere `proveedores:editar` (solo administradores). Nace activo. **El correo es obligatorio**: a él se envía el pedido. Una empresa usa `NIT` con su `digitoVerificacion`, que el servidor comprueba (módulo 11). El teléfono se guarda solo con dígitos (y el `+` inicial) y el correo en minúscula.',
        security: conSesion,
        requestBody: {
          required: true,
          content: { 'application/json': { schema: ref('ProveedorEntrada'), example: entradaProveedor } },
        },
        responses: {
          201: json('Proveedor creado', ref('RespuestaProveedor'), { data: proveedorEjemplo }),
          400: error('Campos inválidos', {
            'Falta el correo': validacion([{ campo: 'correo', mensaje: 'El correo es obligatorio' }]),
            'Dígito de verificación': validacion([{ campo: 'digitoVerificacion', mensaje: 'El dígito de verificación no corresponde al NIT' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
          409: proveedorRepetido,
        },
      },
    },

    '/api/proveedores/{id}': {
      get: {
        tags: ['Proveedores'],
        summary: 'Detalle de un proveedor',
        description: 'Requiere `proveedores:ver` (administrador y empleado).',
        security: conSesion,
        parameters: [parametroIdProveedor],
        responses: {
          200: json('El proveedor', ref('RespuestaProveedor'), { data: proveedorEjemplo }),
          400: error('El id no es un entero positivo', { 'Id inválido': idInvalido }),
          401: noAutenticado,
          403: sinPermiso,
          404: proveedorNoEncontrado,
        },
      },
      put: {
        tags: ['Proveedores'],
        summary: 'Editar un proveedor',
        description: 'Requiere `proveedores:editar` (solo administradores). Reemplaza los mismos campos del POST, y el correo sigue siendo obligatorio.',
        security: conSesion,
        parameters: [parametroIdProveedor],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: ref('ProveedorEntrada'), example: { ...entradaProveedor, ciudad: 'Medellín' } } },
        },
        responses: {
          200: json('Proveedor actualizado', ref('RespuestaProveedor'), { data: { ...proveedorEjemplo, ciudad: 'Medellín' } }),
          400: error('Campos inválidos o id inválido', {
            'Id inválido': idInvalido,
            'Teléfono inválido': validacion([{ campo: 'telefono', mensaje: 'Debe tener de 7 a 15 dígitos (puede empezar por +)' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
          404: proveedorNoEncontrado,
          409: proveedorRepetido,
        },
      },
    },

    '/api/proveedores/{id}/estado': {
      patch: {
        tags: ['Proveedores'],
        summary: 'Activar o inactivar un proveedor',
        description: 'Requiere `proveedores:editar` (solo administradores). Los proveedores no se borran: se inactivan. Un proveedor inactivo no puede usarse en pedidos nuevos.',
        security: conSesion,
        parameters: [parametroIdProveedor],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: ref('CambioEstado'), example: { activo: false } } },
        },
        responses: {
          200: json('Proveedor con su estado nuevo', ref('RespuestaProveedor'), { data: { ...proveedorEjemplo, activo: false } }),
          400: error('activo no es booleano o el id es inválido', {
            'activo inválido': validacion([{ campo: 'activo', mensaje: 'Debe ser true o false' }]),
            'Id inválido': idInvalido,
          }),
          401: noAutenticado,
          403: sinPermiso,
          404: proveedorNoEncontrado,
        },
      },
    },

    // ----- Pedidos (T50) -----
    '/api/pedidos': {
      get: {
        tags: ['Pedidos'],
        summary: 'Listar pedidos',
        description:
          'Requiere `pedidos:editar` (administrador y empleado). Del más reciente al más antiguo. `buscar` mira el número (P-000008). `desde` y `hasta` se cuentan en hora de Colombia. Cada pedido trae sus líneas.',
        security: conSesion,
        parameters: [
          { name: 'estado', in: 'query', schema: { type: 'string', enum: ['borrador', 'enviado', 'recibido_parcial', 'recibido', 'cancelado'] } },
          { name: 'proveedorId', in: 'query', schema: { type: 'integer', minimum: 1 } },
          { name: 'desde', in: 'query', description: 'Fecha de creación mínima, AAAA-MM-DD', schema: { type: 'string', format: 'date' } },
          { name: 'hasta', in: 'query', description: 'Fecha de creación máxima, AAAA-MM-DD', schema: { type: 'string', format: 'date' } },
          { name: 'buscar', in: 'query', description: 'Parte del número del pedido', schema: { type: 'string', maxLength: 50 } },
          { name: 'pagina', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limite', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
        ],
        responses: {
          200: json('Lista de pedidos', ref('ListaPedidos'), {
            data: [pedidoEjemplo],
            meta: { total: 1, pagina: 1, limite: 20, totalPaginas: 1 },
          }),
          400: error('Algún parámetro es inválido', {
            'Estado inválido': validacion([{ campo: 'estado', mensaje: 'Debe ser uno de: borrador, enviado, recibido_parcial, recibido, cancelado' }]),
            'Fecha inválida': validacion([{ campo: 'desde', mensaje: 'Debe ser una fecha con el formato AAAA-MM-DD' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
        },
      },
      post: {
        tags: ['Pedidos'],
        summary: 'Crear un pedido (borrador)',
        description:
          'Requiere `pedidos:editar`. Nace como **borrador**, con número `P-000001`. No suma stock. Para sugerir productos use `GET /api/productos?estado=bajo&proveedorId=<id>`. Máximo 100 productos por pedido y 100.000 unidades por producto.',
        security: conSesion,
        requestBody: {
          required: true,
          content: { 'application/json': { schema: ref('PedidoEntrada'), example: entradaPedido } },
        },
        responses: {
          201: json('Pedido creado', ref('RespuestaPedido'), { data: pedidoEjemplo }),
          400: error('Campos inválidos, proveedor o producto inactivo', {
            'Sin productos': validacion([{ campo: 'items', mensaje: 'Debe incluir al menos un producto' }]),
            'Cantidad inválida': validacion([{ campo: 'items[0].cantidad', mensaje: 'Debe ser un número entero entre 1 y 100000' }]),
            'Producto repetido': validacion([{ campo: 'items[1].productoId', mensaje: 'Este producto está repetido en el pedido' }]),
            'Proveedor inactivo': validacion([{ campo: 'proveedorId', mensaje: 'El proveedor está inactivo' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
          404: error('El proveedor o un producto no existen', {
            'Proveedor inexistente': cuerpoError('NO_ENCONTRADO', 'El proveedor no existe'),
            'Producto inexistente': cuerpoError('NO_ENCONTRADO', 'El producto 999 no existe'),
          }),
        },
      },
    },

    '/api/pedidos/{id}': {
      get: {
        tags: ['Pedidos'],
        summary: 'Detalle de un pedido',
        description:
          'Requiere `pedidos:editar`. Cada línea trae `cantidad` (pedida), `cantidadRecibida` y `pendiente`. Lo recibido **se calcula** con los ingresos que no están anulados. Cuando el pedido está `recibido`, el pendiente se muestra en 0 (se descartó al cerrarlo).',
        security: conSesion,
        parameters: [parametroIdPedido],
        responses: {
          200: json('El pedido', ref('RespuestaPedido'), { data: pedidoEjemplo }),
          400: error('El id no es un entero positivo', { 'Id inválido': idInvalido }),
          401: noAutenticado,
          403: sinPermiso,
          404: pedidoNoEncontrado,
        },
      },
      put: {
        tags: ['Pedidos'],
        summary: 'Editar un borrador',
        description: 'Requiere `pedidos:editar`. Reemplaza `proveedorId`, `notas` e `items`. **Solo un borrador se puede editar.**',
        security: conSesion,
        parameters: [parametroIdPedido],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: ref('PedidoEntrada'), example: { ...entradaPedido, notas: 'Entregar después de las 2 p. m.' } } },
        },
        responses: {
          200: json('Borrador actualizado', ref('RespuestaPedido'), { data: { ...pedidoEjemplo, notas: 'Entregar después de las 2 p. m.' } }),
          400: error('Campos inválidos o id inválido', {
            'Id inválido': idInvalido,
            'Sin productos': validacion([{ campo: 'items', mensaje: 'Debe incluir al menos un producto' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
          404: pedidoNoEncontrado,
          409: transicionPedido('Ya no es un borrador', 'Solo se puede editar un pedido en borrador'),
        },
      },
    },

    '/api/pedidos/{id}/enviar': {
      post: {
        tags: ['Pedidos'],
        summary: 'Enviar el pedido al proveedor',
        description:
          'Requiere `pedidos:enviar` (solo administradores). Sin cuerpo. Pasa de `borrador` a `enviado` y manda el correo al proveedor (número del pedido, datos de la ferretería, productos y cantidades, y notas; **sin precios de compra**). El servidor espera la respuesta del servidor de correo: si falla, el pedido queda `enviado` con `correoEnviado: false` y el error se registra. **Se puede reenviar** llamando de nuevo mientras `correoEnviado` sea `false`.',
        security: conSesion,
        parameters: [parametroIdPedido],
        responses: {
          200: json('Pedido enviado (o correo reenviado)', ref('RespuestaPedido'), { data: pedidoEnviadoEjemplo }),
          400: error('Id inválido o proveedor inactivo', {
            'Id inválido': idInvalido,
            'Proveedor inactivo': validacion([{ campo: 'proveedorId', mensaje: 'El proveedor está inactivo' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
          404: pedidoNoEncontrado,
          409: transicionPedido('Ya se envió', 'El correo de este pedido ya se envió'),
        },
      },
    },

    '/api/pedidos/{id}/cancelar': {
      post: {
        tags: ['Pedidos'],
        summary: 'Cancelar un pedido',
        description: 'Requiere `pedidos:cancelar` (solo administradores). Sin cuerpo. Se puede cancelar un pedido `borrador` o `enviado` (este último, sin ingresos vigentes).',
        security: conSesion,
        parameters: [parametroIdPedido],
        responses: {
          200: json('Pedido cancelado', ref('RespuestaPedido'), { data: { ...pedidoEnviadoEjemplo, estado: 'cancelado' } }),
          400: error('El id no es un entero positivo', { 'Id inválido': idInvalido }),
          401: noAutenticado,
          403: sinPermiso,
          404: pedidoNoEncontrado,
          409: error('El pedido no se puede cancelar', {
            'Estado no permitido': cuerpoError('TRANSICION_INVALIDA', 'Solo se puede cancelar un pedido en borrador o enviado'),
            'Con ingresos': cuerpoError('TRANSICION_INVALIDA', 'No se puede cancelar: el pedido ya tiene ingresos registrados'),
          }),
        },
      },
    },

    '/api/pedidos/{id}/cerrar': {
      post: {
        tags: ['Pedidos'],
        summary: 'Cerrar un pedido con lo recibido',
        description:
          'Requiere `pedidos:cancelar` (solo administradores). Sin cuerpo. Un pedido `recibido_parcial` que no se va a completar pasa a `recibido`, **descartando lo pendiente**.',
        security: conSesion,
        parameters: [parametroIdPedido],
        responses: {
          200: json('Pedido cerrado', ref('RespuestaPedido'), {
            data: {
              ...pedidoEnviadoEjemplo,
              estado: 'recibido',
              lineas: [{ productoId: 15, nombre: 'Martillo de uña 16 oz', cantidad: 20, cantidadRecibida: 12, pendiente: 0 }],
            },
          }),
          400: error('El id no es un entero positivo', { 'Id inválido': idInvalido }),
          401: noAutenticado,
          403: sinPermiso,
          404: pedidoNoEncontrado,
          409: transicionPedido('No es recibido parcial', 'Solo se puede cerrar un pedido recibido parcial'),
        },
      },
    },

    // ----- Ingresos de mercancía (T65) -----
    '/api/ingresos': {
      get: {
        tags: ['Ingresos'],
        summary: 'Listar ingresos de mercancía',
        description:
          'Requiere `ingresos:ver` (administrador y empleado). Del más reciente al más antiguo. Trae el encabezado de cada ingreso, sin las líneas (para eso, `GET /api/ingresos/{id}`). `desde` y `hasta` se cuentan en hora de Colombia.',
        security: conSesion,
        parameters: [
          { name: 'pedidoId', in: 'query', schema: { type: 'integer', minimum: 1 } },
          { name: 'proveedorId', in: 'query', schema: { type: 'integer', minimum: 1 } },
          { name: 'estado', in: 'query', schema: { type: 'string', enum: ['registrado', 'anulado'] } },
          { name: 'desde', in: 'query', description: 'Fecha mínima, AAAA-MM-DD', schema: { type: 'string', format: 'date' } },
          { name: 'hasta', in: 'query', description: 'Fecha máxima, AAAA-MM-DD', schema: { type: 'string', format: 'date' } },
          { name: 'pagina', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limite', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
        ],
        responses: {
          200: json('Lista de ingresos', ref('ListaIngresos'), {
            data: [ingresoEncabezadoEjemplo],
            meta: { total: 1, pagina: 1, limite: 20, totalPaginas: 1 },
          }),
          400: error('Algún parámetro es inválido', {
            'Estado inválido': validacion([{ campo: 'estado', mensaje: 'Debe ser uno de: registrado, anulado' }]),
            'Fecha inválida': validacion([{ campo: 'desde', mensaje: 'Debe ser una fecha con el formato AAAA-MM-DD' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
        },
      },
      post: {
        tags: ['Ingresos'],
        summary: 'Registrar un ingreso de mercancía',
        description:
          'Requiere `ingresos:crear` (administrador y empleado). Recibe mercancía de un pedido **enviado** o **recibido parcial**: en una sola transacción suma al stock **solo lo recibido**, registra los movimientos de entrada con el número del documento (`I-000001`), actualiza el pedido (`recibido_parcial` si falta algo, `recibido` si llegó todo) y registra la actividad. La recepción puede ser total o parcial. Las líneas con cantidad 0 quedan en el documento como constancia de lo que no llegó, pero al menos una debe traer algo. Ninguna cantidad puede superar lo pendiente de ese producto.',
        security: conSesion,
        requestBody: {
          required: true,
          content: { 'application/json': { schema: ref('IngresoEntrada'), example: entradaIngreso } },
        },
        responses: {
          201: json('Ingreso registrado', ref('RespuestaIngreso'), { data: ingresoEjemplo }),
          400: error('Campos inválidos o cantidades que no corresponden', {
            'Sin productos': validacion([{ campo: 'lineas', mensaje: 'Debe incluir al menos un producto' }]),
            'Todo en cero': validacion([{ campo: 'lineas', mensaje: 'Al menos un producto debe tener una cantidad recibida mayor que 0' }]),
            'Más de lo pendiente': validacion([{ campo: 'lineas[0].cantidadRecibida', mensaje: 'Solo quedan 8 por recibir de "Martillo de uña 16 oz"' }]),
            'Producto ajeno al pedido': validacion([{ campo: 'lineas[0].productoId', mensaje: 'Este producto no pertenece al pedido' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
          404: error('El pedido no existe', {
            'Pedido inexistente': cuerpoError('NO_ENCONTRADO', 'El pedido no existe'),
          }),
          409: transicionPedido('Pedido que no recibe mercancía', 'Solo se puede recibir mercancía de un pedido enviado o recibido parcial'),
        },
      },
    },

    '/api/ingresos/{id}': {
      get: {
        tags: ['Ingresos'],
        summary: 'Documento de un ingreso',
        description:
          'Requiere `ingresos:ver`. El documento completo con sus líneas, listo para imprimir en hoja carta. Cada línea guarda una copia del nombre del producto, lo pedido, lo pendiente antes de este ingreso y lo recibido. Es un documento interno, sin validez fiscal.',
        security: conSesion,
        parameters: [parametroIdIngreso],
        responses: {
          200: json('El ingreso', ref('RespuestaIngreso'), { data: ingresoEjemplo }),
          400: error('El id no es un entero positivo', { 'Id inválido': idInvalido }),
          401: noAutenticado,
          403: sinPermiso,
          404: ingresoNoEncontrado,
        },
      },
    },

    '/api/ingresos/{id}/anular': {
      post: {
        tags: ['Ingresos'],
        summary: 'Anular un ingreso',
        description:
          'Requiere `ingresos:anular` (solo administradores), con motivo obligatorio de 5 a 255 caracteres. En una sola transacción: baja del stock lo que había subido, registra los movimientos de salida y la actividad, marca el ingreso como `anulado` y **recalcula el estado del pedido** con los ingresos que queden vigentes: sin ingresos vuelve a `enviado`, con algo pendiente queda `recibido_parcial`, y un pedido cerrado con lo recibido se reabre. Si alguna unidad ya se vendió y el stock quedaría negativo, no cambia nada y responde `409 STOCK_INSUFICIENTE`.',
        security: conSesion,
        parameters: [parametroIdIngreso],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: ref('MotivoAnulacion'), example: { motivo: 'Se registró en el pedido equivocado' } } },
        },
        responses: {
          200: json('Ingreso anulado', ref('RespuestaIngreso'), { data: ingresoAnuladoEjemplo }),
          400: error('Motivo inválido o id inválido', {
            'Id inválido': idInvalido,
            'Motivo corto': validacion([{ campo: 'motivo', mensaje: 'Debe tener entre 5 y 255 caracteres' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
          404: ingresoNoEncontrado,
          409: error('El ingreso ya está anulado o el stock no alcanza para anularlo', {
            'Ya anulado': cuerpoError('TRANSICION_INVALIDA', 'El ingreso ya está anulado'),
            'Stock insuficiente': {
              error: {
                codigo: 'STOCK_INSUFICIENTE',
                mensaje: 'No hay stock suficiente para un producto',
                detalles: [
                  { campo: 'lineas.15', productoId: 15, nombre: 'Martillo de uña 16 oz', disponible: 5, solicitado: 12, mensaje: 'Solo hay 5 unidades' },
                ],
              },
            },
          }),
        },
      },
    },

    '/api/parametros/descuento-maximo': {
      get: {
        tags: ['Descuentos'],
        summary: 'Ver el tope máximo de descuento',
        description: 'Requiere `ventas:crear` o `descuentos:gestionar`. Por defecto, 10 %.',
        security: conSesion,
        responses: {
          200: json('Tope actual', ref('RespuestaTope'), { data: { porcentaje: 10 } }),
          401: noAutenticado,
          403: sinPermiso,
        },
      },
      put: {
        tags: ['Descuentos'],
        summary: 'Cambiar el tope máximo de descuento',
        description:
          'Requiere `descuentos:gestionar`. Bajar el tope no modifica los descuentos ya creados, pero el servidor deja de aceptarlos (y de listarlos para el POS) si lo superan.',
        security: conSesion,
        requestBody: {
          required: true,
          content: { 'application/json': { schema: ref('Tope'), example: { porcentaje: 15 } } },
        },
        responses: {
          200: json('Tope guardado', ref('RespuestaTope'), { data: { porcentaje: 15 } }),
          400: error('El porcentaje no está entre 0 y 100', {
            'Fuera de rango': validacion([{ campo: 'porcentaje', mensaje: 'Debe ser un número de 0 a 100, con máximo 2 decimales' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
        },
      },
    },

    // ----- Ventas (T48) -----
    '/api/ventas': {
      post: {
        tags: ['Ventas'],
        summary: 'Registrar una venta (POS)',
        description: [
          'Requiere `ventas:crear`. Todo en una transacción que bloquea el stock: si algo falla, no se guarda nada.',
          '',
          '- **Los precios, el IVA y los totales no se envían:** los calcula el servidor (§6.1). Base e IVA de cada línea se redondean al peso.',
          '- Cada línea lleva `descuentoId` (un descuento creado que aplique al producto) o `descuentoLibrePct`. Toda la venta: `descuentoVentaId` (alcance `venta`) o `descuentoVentaLibrePct`. El de la venta solo se aplica a las líneas sin descuento propio.',
          '- **Descuento libre:** solo con `ventas:descuento_libre` (administrador). Un empleado recibe 403; si supera el tope, 400.',
          '- Cada producto va en una sola línea. `clienteId` es opcional (sin él, "Consumidor final").',
          '- Con `efectivo`, `recibido` es obligatorio y mayor o igual al total; el servidor calcula el `cambio`. Con tarjeta o transferencia, `referencia` es opcional.',
          '',
          'Descuenta el stock, registra un movimiento `SALIDA` por producto (referencia = número de venta) y la actividad. Numeración `V-000001`.',
        ].join('\n'),
        security: conSesion,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: ref('VentaEntrada'),
              example: {
                items: [
                  { productoId: 15, cantidad: 2, descuentoId: 2 },
                  { productoId: 22, cantidad: 3 },
                  { productoId: 31, cantidad: 1 },
                ],
                descuentoVentaId: 3,
                clienteId: 4,
                medioPago: 'efectivo',
                recibido: 100000,
                referencia: null,
              },
            },
          },
        },
        responses: {
          201: json('Venta registrada, completa', ref('RespuestaVenta'), { data: ventaEjemplo }),
          400: error('Datos inválidos, descuento que no se puede usar, producto inactivo o efectivo insuficiente', {
            'Descuento vencido': validacion([{ campo: 'items[0].descuentoId', mensaje: 'El descuento "Promo martillos" no está vigente' }]),
            'Efectivo insuficiente': validacion([{ campo: 'recibido', mensaje: 'Lo recibido no alcanza: el total es $ 80.352' }]),
          }),
          401: noAutenticado,
          403: error('Sin ventas:crear, o un empleado que envía un descuento libre', {
            'Descuento libre': cuerpoError('SIN_PERMISO', 'No tienes permiso para escribir un descuento libre'),
          }),
          404: error('El producto o el cliente no existen', {
            'Producto inexistente': cuerpoError('NO_ENCONTRADO', 'El producto 999 no existe'),
            'Cliente inexistente': cuerpoError('NO_ENCONTRADO', 'El cliente no existe'),
          }),
          409: error('Algún producto no tiene stock suficiente. No se guardó nada', {
            'Stock insuficiente': {
              error: {
                codigo: 'STOCK_INSUFICIENTE',
                mensaje: 'No hay stock suficiente para un producto',
                detalles: [
                  { campo: 'items.15', productoId: 15, nombre: 'Martillo de uña 16 oz', disponible: 2, solicitado: 5, mensaje: 'Solo hay 2 unidades' },
                ],
              },
            },
          }),
        },
      },
      get: {
        tags: ['Ventas'],
        summary: 'Historial de ventas',
        description:
          'Requiere `ventas:crear`. Del más reciente al más antiguo, sin `lineas`. Sin `ventas:ver_todas` (empleado) solo trae sus ventas y se ignora `vendedorId`. `desde` y `hasta` son días en hora de Colombia; `hasta` incluye todo ese día.',
        security: conSesion,
        parameters: [
          { name: 'desde', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'hasta', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'estado', in: 'query', schema: { type: 'string', enum: ['registrada', 'anulada'] } },
          { name: 'clienteId', in: 'query', schema: { type: 'integer', minimum: 1 } },
          { name: 'buscar', in: 'query', description: 'Parte del número de venta', schema: { type: 'string', maxLength: 20 } },
          { name: 'vendedorId', in: 'query', description: 'Solo administradores', schema: { type: 'integer', minimum: 1 } },
          { name: 'pagina', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limite', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
        ],
        responses: {
          200: json('Ventas', ref('ListaVentas'), {
            data: [ventaResumenEjemplo],
            meta: { total: 1, pagina: 1, limite: 20, totalPaginas: 1 },
          }),
          400: error('Algún parámetro es inválido', {
            'Fechas al revés': validacion([{ campo: 'hasta', mensaje: 'No puede ser anterior a desde' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
        },
      },
    },

    '/api/ventas/{id}': {
      get: {
        tags: ['Ventas'],
        summary: 'Comprobante de una venta',
        description:
          'Requiere `ventas:crear`. La venta completa, con `lineas`, `ivaPorTarifa` y el bloque `negocio` (variables `NEGOCIO_*`), para imprimir la tirilla. Un empleado que pide la venta de otro recibe 404.',
        security: conSesion,
        parameters: [{ ...parametroId, description: 'Id de la venta' }],
        responses: {
          200: json('La venta', ref('RespuestaVenta'), { data: ventaEjemplo }),
          400: error('El id no es un entero positivo', { 'Id inválido': idInvalido }),
          401: noAutenticado,
          403: sinPermiso,
          404: error('La venta no existe (o es de otro vendedor)', {
            'No existe': cuerpoError('NO_ENCONTRADO', 'La venta no existe'),
          }),
        },
      },
    },

    '/api/ventas/{id}/anular': {
      post: {
        tags: ['Ventas'],
        summary: 'Anular una venta',
        description:
          'Requiere `ventas:anular` (solo administradores), con motivo obligatorio de 5 a 255 caracteres. Anula **la venta completa**, en cualquier fecha. En una sola transacción: devuelve al stock las cantidades de cada línea (también las de un producto inactivo, sumándolas al stock actual), registra los movimientos de entrada con el número de la venta y la actividad, y marca la venta como `anulada` con quién, cuándo y por qué. **La venta no se borra**: queda en el historial con la marca ANULADA, también en la tirilla reimpresa, y deja de contar en los totales y en el ranking. Una venta ya anulada no se anula de nuevo.',
        security: conSesion,
        parameters: [{ ...parametroId, description: 'Id de la venta' }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: ref('MotivoAnulacion'), example: { motivo: 'Producto equivocado' } } },
        },
        responses: {
          200: json('Venta anulada', ref('RespuestaVenta'), {
            data: {
              ...ventaEjemplo,
              estado: 'anulada',
              anulacion: { por: { id: 1, nombre: 'Carlos Zapata' }, en: '2026-11-22T11:00:00.000Z', motivo: 'Producto equivocado' },
            },
          }),
          400: error('Motivo inválido o id inválido', {
            'Id inválido': idInvalido,
            'Motivo corto': validacion([{ campo: 'motivo', mensaje: 'Debe tener entre 5 y 255 caracteres' }]),
          }),
          401: noAutenticado,
          403: sinPermiso,
          404: error('La venta no existe', {
            'No existe': cuerpoError('NO_ENCONTRADO', 'La venta no existe'),
          }),
          409: error('La venta ya estaba anulada', {
            'Ya anulada': cuerpoError('TRANSICION_INVALIDA', 'La venta ya está anulada'),
          }),
        },
      },
    },

    // ----- Usuarios -----
    '/api/usuarios': {
      get: {
        tags: ['Usuarios'],
        summary: 'Listar y filtrar usuarios',
        description: 'Requiere `usuarios:gestionar`. La respuesta nunca incluye contraseñas, hashes ni permisos.',
        security: conSesion,
        parameters: [
          {
            name: 'buscar',
            in: 'query',
            description: 'Coincidencia parcial en el nombre o correo',
            schema: { type: 'string', maxLength: 150 },
          },
          {
            name: 'rol',
            in: 'query',
            schema: { type: 'string', enum: ['administrador', 'empleado'] },
          },
          {
            name: 'activo',
            in: 'query',
            schema: { type: 'boolean' },
          },
          {
            name: 'solicitud',
            in: 'query',
            description: 'Filtra las solicitudes de administrador pendientes',
            schema: { type: 'string', enum: ['pendiente'] },
          },
          {
            name: 'pagina',
            in: 'query',
            schema: { type: 'integer', minimum: 1, default: 1 },
          },
          {
            name: 'limite',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
          },
        ],
        responses: {
          200: json('Usuarios que cumplen los filtros', ref('ListaUsuarios'), {
            data: [{
              id: 7,
              nombre: 'Ana Gómez',
              email: 'ana@ejemplo.com',
              rol: 'administrador',
              solicitudAdmin: null,
              activo: true,
              creadoEn: '2026-11-06T15:30:00.000Z',
            }],
            meta: { total: 1, pagina: 1, limite: 20, totalPaginas: 1 },
          }),
          400: error('Algún filtro es inválido', {
            'Rol inválido': validacion([
              { campo: 'rol', mensaje: 'Debe ser uno de: administrador, empleado' },
            ]),
          }),
          401: noAutenticado,
          403: sinPermiso,
        },
      },
    },
    '/api/usuarios/{id}/rol': {
      patch: {
        tags: ['Usuarios'],
        summary: 'Cambiar el rol de un usuario',
        description: 'Requiere `usuarios:gestionar`. El cambio surte efecto en las peticiones siguientes.',
        security: conSesion,
        parameters: [parametroIdUsuario],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: ref('CambiarRolUsuario'),
              example: { rol: 'administrador' },
            },
          },
        },
        responses: {
          200: json('Rol actualizado', { type: 'object', properties: { data: ref('UsuarioGestion') } }, {
            data: {
              id: 8,
              nombre: 'Luis Pérez',
              email: 'luis@ejemplo.com',
              rol: 'administrador',
              solicitudAdmin: null,
              activo: true,
              creadoEn: '2026-11-06T15:30:00.000Z',
            },
          }),
          400: error('El id o el rol es inválido', {
            'Rol inválido': validacion([
              { campo: 'rol', mensaje: 'Debe ser uno de: administrador, empleado' },
            ]),
          }),
          401: noAutenticado,
          403: sinPermiso,
          404: error('El usuario no existe', {
            'No existe': cuerpoError('NO_ENCONTRADO', 'El usuario no existe'),
          }),
          409: error('La operación dejaría el sistema sin un administrador activo o el administrador intenta cambiarse a sí mismo', {
            'Último administrador activo': cuerpoError('CONFLICTO', 'Debe quedar al menos un administrador activo'),
            'Cambio propio': cuerpoError('CONFLICTO', 'No puedes quitarte el rol de administrador'),
          }),
        },
      },
    },
    '/api/usuarios/{id}/estado': {
      patch: {
        tags: ['Usuarios'],
        summary: 'Activar o inactivar una cuenta',
        description: 'Requiere `usuarios:gestionar`. Un usuario inactivo no puede iniciar sesión ni usar la API.',
        security: conSesion,
        parameters: [parametroIdUsuario],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: ref('CambiarEstadoUsuario'),
              example: { activo: false },
            },
          },
        },
        responses: {
          200: json('Estado actualizado', { type: 'object', properties: { data: ref('UsuarioGestion') } }, {
            data: {
              id: 8,
              nombre: 'Luis Pérez',
              email: 'luis@ejemplo.com',
              rol: 'empleado',
              solicitudAdmin: null,
              activo: false,
              creadoEn: '2026-11-06T15:30:00.000Z',
            },
          }),
          400: error('El id o el estado es inválido', {
            'Estado inválido': validacion([
              { campo: 'activo', mensaje: 'Debe ser true o false' },
            ]),
          }),
          401: noAutenticado,
          403: sinPermiso,
          404: error('El usuario no existe', {
            'No existe': cuerpoError('NO_ENCONTRADO', 'El usuario no existe'),
          }),
          409: error('La operación no está permitida', {
            'Inactivar la propia cuenta': cuerpoError('CONFLICTO', 'No puedes inactivar tu propia cuenta'),
            'Último administrador activo': cuerpoError('CONFLICTO', 'Debe quedar al menos un administrador activo'),
          }),
        },
      },
    },
    '/api/usuarios/{id}/solicitud': {
      patch: {
        tags: ['Usuarios'],
        summary: 'Aprobar o rechazar una solicitud de administrador',
        description: 'Requiere `usuarios:gestionar`. Solo se puede resolver una solicitud pendiente.',
        security: conSesion,
        parameters: [parametroIdUsuario],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: ref('ResolverSolicitudAdmin'),
              example: { accion: 'aprobar' },
            },
          },
        },
        responses: {
          200: json('Solicitud resuelta', { type: 'object', properties: { data: ref('UsuarioGestion') } }, {
            data: {
              id: 8,
              nombre: 'Luis Pérez',
              email: 'luis@ejemplo.com',
              rol: 'administrador',
              solicitudAdmin: 'aprobada',
              activo: true,
              creadoEn: '2026-11-06T15:30:00.000Z',
            },
          }),
          400: error('El id o la acción es inválida', {
            'Acción inválida': validacion([
              { campo: 'accion', mensaje: 'Debe ser una de: aprobar, rechazar' },
            ]),
          }),
          401: noAutenticado,
          403: sinPermiso,
          404: error('El usuario no existe', {
            'No existe': cuerpoError('NO_ENCONTRADO', 'El usuario no existe'),
          }),
          409: error('La solicitud ya fue resuelta o la operación no está permitida', {
            'Solicitud no pendiente': cuerpoError(
              'TRANSICION_INVALIDA',
              'La solicitud de administrador ya no está pendiente'
            ),
            'Último administrador activo': cuerpoError('CONFLICTO', 'Debe quedar al menos un administrador activo'),
            'Cambio propio': cuerpoError('CONFLICTO', 'No puedes quitarte el rol de administrador'),
          }),
        },
      },
    },

    // ----- Autenticación -----
    '/api/auth/captcha': {
      get: {
        tags: ['Autenticación'],
        summary: 'Pedir un reto CAPTCHA',
        description:
          'Entrega una suma. La respuesta correcta nunca sale del servidor. Cada reto sirve una sola vez (se borra al verificarlo, acierte o no) y vence a los 5 minutos.',
        responses: {
          200: json('Reto nuevo', { type: 'object', properties: { data: ref('Captcha') } }, {
            data: {
              captchaId: 'b3f1c2e4-9a7d-4c1e-8f2a-1d2e3f4a5b6c',
              pregunta: '7 + 4',
              expiraEnSegundos: 300,
            },
          }),
        },
      },
    },

    '/api/auth/registro': {
      post: {
        tags: ['Autenticación'],
        summary: 'Crear una cuenta',
              description:
          'El registro no inicia sesión: después hay que usar `POST /api/auth/login`. El servidor valida todos los campos (nombre de 2 a 100 caracteres, correo válido y clave de 8 a 72) y después el CAPTCHA. Rol que queda: el primer usuario del sistema es `administrador`, sin importar `esEmpleado`; `esEmpleado: true` crea un `empleado`; `esEmpleado: false` crea un `empleado` con `solicitudAdmin: "pendiente"` y se avisa por correo a los administradores activos.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: ref('RegistroEntrada'),
              example: {
                nombre: 'Ana Gómez',
                email: 'ana@ejemplo.com',
                password: 'Clave1234',
                captchaId: 'b3f1c2e4-9a7d-4c1e-8f2a-1d2e3f4a5b6c',
                captchaRespuesta: 11,
              },
            },
          },
        },
        responses: {
          201: json('Cuenta creada', { type: 'object', properties: { data: ref('Usuario') } }, { data: usuario }),
          400: error('Faltan campos, o el CAPTCHA es incorrecto, ya se usó o venció', {
            'Faltan campos': cuerpoError('VALIDACION', 'Faltan campos obligatorios'),
            'CAPTCHA incorrecto o vencido': captchaInvalido,
          }),
            400: error('Algún campo no es válido, o el CAPTCHA es incorrecto, ya se usó o venció', {
            'Falta esEmpleado': cuerpoError('VALIDACION', 'Indica si eres empleado (esEmpleado: true o false).'),
            'Clave muy corta': cuerpoError('VALIDACION', 'La clave debe tener entre 8 y 72 caracteres.'),
            'CAPTCHA incorrecto o vencido': captchaInvalido,
          }),
        },
      },
    },

    '/api/auth/login': {
      post: {
        tags: ['Autenticación'],
        summary: 'Iniciar sesión',
        description:
          'Se verifica primero el CAPTCHA, luego las credenciales y después el estado activo de la cuenta. Si son correctas, la respuesta trae `Set-Cookie` con `ferro_token` (`HttpOnly`, `SameSite=Strict`, 8 horas) y devuelve el rol y permisos actuales. El token nunca viene en el cuerpo.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: ref('LoginEntrada'),
              example: {
                email: 'ana@ejemplo.com',
                password: 'Clave1234',
                captchaId: 'b3f1c2e4-9a7d-4c1e-8f2a-1d2e3f4a5b6c',
                captchaRespuesta: 11,
              },
            },
          },
        },
        responses: {
          200: {
            description: 'Sesión iniciada',
            headers: {
              'Set-Cookie': {
                description: 'Cookie de sesión',
                schema: { type: 'string', example: 'ferro_token=<jwt>; Max-Age=28800; Path=/; HttpOnly; SameSite=Strict' },
              },
            },
            content: {
              'application/json': {
                schema: { type: 'object', properties: { data: ref('UsuarioSesion') } },
                example: { data: usuarioSesion },
              },
            },
          },
          400: error('Faltan campos, o el CAPTCHA es incorrecto, ya se usó o venció', {
            'Faltan campos': cuerpoError('VALIDACION', 'Correo y contraseña son obligatorios'),
            'CAPTCHA incorrecto o vencido': captchaInvalido,
          }),
          401: error('El correo no existe o la clave no coincide (mismo mensaje en ambos casos)', {
            'Credenciales inválidas': cuerpoError('CREDENCIALES_INVALIDAS', 'Correo o clave incorrectos'),
          }),
          403: cuentaInactiva,
        },
      },
    },

    '/api/auth/recuperar': {
      post: {
        tags: ['Autenticación'],
        summary: 'Pedir un enlace para recuperar la clave',
        description:
          'Si el correo está registrado, se le envía un enlace con un código que vence a los 30 minutos; pedir uno nuevo anula los anteriores. La respuesta es la misma exista o no el correo, para no revelar quién tiene cuenta.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: ref('RecuperarEntrada'),
              example: {
                email: 'ana@ejemplo.com',
                captchaId: 'b3f1c2e4-9a7d-4c1e-8f2a-1d2e3f4a5b6c',
                captchaRespuesta: 11,
              },
            },
          },
        },
        responses: {
          200: json('Solicitud recibida (exista o no el correo)', ref('RespuestaMensaje'), {
            data: { mensaje: 'Si el correo está registrado, te enviamos un enlace para crear una clave nueva.' },
          }),
          400: error('Falta el correo, o el CAPTCHA es incorrecto, ya se usó o venció', {
            'Falta el correo': cuerpoError('VALIDACION', 'El correo es obligatorio'),
            'CAPTCHA incorrecto o vencido': captchaInvalido,
          }),
        },
      },
    },

    '/api/auth/restablecer': {
      post: {
        tags: ['Autenticación'],
        summary: 'Cambiar la clave con el código del correo',
        description: 'El código sirve una sola vez. No inicia sesión: después hay que usar `POST /api/auth/login`.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: ref('RestablecerEntrada'),
              example: { token: '<código que llegó en el enlace del correo>', password: 'ClaveNueva123' },
            },
          },
        },
        responses: {
          200: json('Clave cambiada', ref('RespuestaMensaje'), {
            data: { mensaje: 'Tu clave fue cambiada. Ya puedes iniciar sesión.' },
          }),
          400: error('Faltan campos, la clave no cumple el tamaño, o el código no es válido', {
            'Faltan campos': cuerpoError('VALIDACION', 'Faltan campos obligatorios'),
            'Clave fuera de tamaño': cuerpoError('VALIDACION', 'La clave debe tener entre 8 y 72 caracteres'),
            'Código inválido, usado o vencido': cuerpoError(
              'TOKEN_INVALIDO',
              'El enlace no es válido o ya venció. Pide uno nuevo.'
            ),
          }),
        },
      },
    },

    '/api/auth/logout': {
      post: {
        tags: ['Autenticación'],
        summary: 'Cerrar sesión',
        description: 'Borra la cookie `ferro_token`. Responde 204 aunque no haya sesión.',
        responses: {
          204: { description: 'Sesión cerrada. La respuesta no lleva cuerpo.' },
        },
      },
    },

    '/api/auth/me': {
      get: {
        tags: ['Autenticación'],
        summary: 'Usuario de la sesión actual',
        description:
          'El frontend la usa para saber si hay sesión, porque JavaScript no puede leer la cookie. Devuelve rol y permisos actuales; una cuenta inactiva responde 403.',
        security: conSesion,
        responses: {
          200: json('Usuario con sesión y permisos', { type: 'object', properties: { data: ref('UsuarioSesion') } }, { data: usuarioSesion }),
          401: noAutenticado,
          403: cuentaInactiva,
        },
      },
    },

    '/api/auth/password': {
      patch: {
        tags: ['Autenticación'],
        summary: 'Cambiar la contraseña',
        description:
          'El usuario con sesión cambia su contraseña. Se comprueba la actual con bcrypt antes de guardar la nueva, y se envía un correo de aviso. La sesión sigue abierta (CONTRATO_API.md §11.5).',
        security: conSesion,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['claveActual', 'claveNueva'],
                properties: {
                  claveActual: { type: 'string' },
                  claveNueva: { type: 'string', minLength: 8, maxLength: 72 },
                },
              },
              example: { claveActual: 'Clave1234', claveNueva: 'OtraClave5678' },
            },
          },
        },
        responses: {
          200: json('Contraseña cambiada', { type: 'object', properties: { data: ref('Usuario') } }, { data: usuario }),
          400: error('Falta un campo, la nueva no cumple las reglas o la actual no es correcta', {
            'Clave actual incorrecta': validacion([{ campo: 'claveActual', mensaje: 'La contraseña actual no es correcta.' }]),
            'Clave nueva muy corta': validacion([{ campo: 'claveNueva', mensaje: 'La contraseña nueva debe tener entre 8 y 72 caracteres.' }]),
            'Nueva igual a la actual': validacion([{ campo: 'claveNueva', mensaje: 'La contraseña nueva debe ser distinta de la actual.' }]),
          }),
          401: noAutenticado,
        },
      },
    },

    '/api/tareas/stock-bajo': {
      get: {
        tags: ['Tareas programadas'],
        summary: 'Revisar el stock y enviar la alerta diaria',
        description:
          'Vercel Cron la ejecuta una vez al día. Revisa stock bajo y agotados; solo envía correo cuando ENVIAR_ALERTAS_STOCK=true y hay faltantes, a los administradores activos actuales.',
        security: [{ cronSecreto: [] }],
        responses: {
          200: json(
            'Revisión completada',
            {
              type: 'object',
              properties: {
                data: {
                  type: 'object',
                  properties: {
                    stockBajo: { type: 'integer', minimum: 0 },
                    agotados: { type: 'integer', minimum: 0 },
                    correoEnviado: { type: 'boolean' },
                  },
                },
              },
            },
            { data: { stockBajo: 3, agotados: 1, correoEnviado: true } }
          ),
          401: error('Falta el secreto de Vercel Cron o no coincide', {
            'Cron no autorizado': cuerpoError(
              'NO_AUTENTICADO',
              'Esta ruta solo la puede llamar la tarea programada'
            ),
          }),
          500: error('Falló la consulta o el envío del correo', {
            'Error interno': cuerpoError('ERROR_INTERNO', 'No se pudo revisar el stock bajo'),
          }),
        },
      },
    },

    // ----- Estado -----
    '/api/health': {
      get: {
        tags: ['Estado'],
        summary: 'Estado del servidor',
        description: 'Es la única respuesta que no va dentro de `data`.',
        responses: {
          200: json(
            'El servidor responde',
            { type: 'object', properties: { status: { type: 'string' } } },
            { status: 'ok' }
          ),
        },
      },
    },
  },

  components: {
    securitySchemes: {
      cookieSesion: {
        type: 'apiKey',
        in: 'cookie',
        name: 'ferro_token',
        description: 'JWT en una cookie HttpOnly. Se obtiene con POST /api/auth/login; el navegador la envía sola.',
      },
      cronSecreto: {
        type: 'http',
        scheme: 'bearer',
        description: 'Valor de CRON_SECRET enviado por Vercel Cron.',
      },
    },

    schemas: {
      Descuento: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          nombre: { type: 'string' },
          porcentaje: { type: 'number', example: 10 },
          alcance: { type: 'string', enum: ['venta', 'categoria', 'producto'] },
          categoria: { type: 'object', nullable: true, properties: { id: { type: 'integer' }, nombre: { type: 'string' } } },
          producto: { type: 'object', nullable: true, properties: { id: { type: 'integer' }, nombre: { type: 'string' } } },
          vigenteDesde: { type: 'string', format: 'date', nullable: true },
          vigenteHasta: { type: 'string', format: 'date', nullable: true },
          activo: { type: 'boolean' },
          creadoPor: { type: 'object', nullable: true, properties: { id: { type: 'integer' }, nombre: { type: 'string' } } },
          creadoEn: { type: 'string', format: 'date-time' },
          actualizadoEn: { type: 'string', format: 'date-time' },
        },
      },

      DescuentoEntrada: {
        type: 'object',
        required: ['nombre', 'porcentaje', 'alcance'],
        properties: {
          nombre: { type: 'string', minLength: 2, maxLength: 100, description: 'Único' },
          porcentaje: { type: 'number', exclusiveMinimum: true, minimum: 0, maximum: 100, description: 'Máximo 2 decimales y no mayor al tope' },
          alcance: { type: 'string', enum: ['venta', 'categoria', 'producto'] },
          categoriaId: { type: 'integer', minimum: 1, description: 'Obligatorio con alcance categoria' },
          productoId: { type: 'integer', minimum: 1, description: 'Obligatorio con alcance producto' },
          vigenteDesde: { type: 'string', format: 'date', nullable: true },
          vigenteHasta: { type: 'string', format: 'date', nullable: true, description: 'No anterior a vigenteDesde' },
        },
      },

      RespuestaDescuento: { type: 'object', properties: { data: ref('Descuento') } },

      ListaDescuentos: {
        type: 'object',
        properties: {
          data: { type: 'array', items: ref('Descuento') },
          meta: ref('Meta'),
        },
      },

            Cliente: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          tipoPersona: { type: 'string', enum: ['natural', 'empresa'] },
          tipoDocumento: { type: 'string', enum: ['CC', 'CE', 'NIT', 'PASAPORTE'] },
          numeroDocumento: { type: 'string' },
          digitoVerificacion: { type: 'string', nullable: true },
          nombre: { type: 'string', description: 'Lo calcula el servidor: "nombres apellidos" o la razón social' },
          nombres: { type: 'string', nullable: true },
          apellidos: { type: 'string', nullable: true },
          razonSocial: { type: 'string', nullable: true },
          contacto: { type: 'string', nullable: true },
          telefono: { type: 'string', nullable: true },
          correo: { type: 'string', nullable: true },
          direccion: { type: 'string', nullable: true },
          ciudad: { type: 'string', nullable: true },
          notas: { type: 'string', nullable: true },
          activo: { type: 'boolean' },
          creadoEn: { type: 'string', format: 'date-time' },
          actualizadoEn: { type: 'string', format: 'date-time' },
        },
      },

      ClienteEntrada: {
        type: 'object',
        required: ['tipoPersona', 'tipoDocumento', 'numeroDocumento'],
        properties: {
          tipoPersona: { type: 'string', enum: ['natural', 'empresa'] },
          tipoDocumento: { type: 'string', enum: ['CC', 'CE', 'NIT', 'PASAPORTE'], description: 'Una empresa usa NIT' },
          numeroDocumento: { type: 'string', description: 'CC, CE y NIT: 5 a 15 dígitos. PASAPORTE: 5 a 20 letras o números. Único por tipo de documento' },
          digitoVerificacion: { type: 'string', description: 'Obligatorio con NIT; con otro documento no se envía' },
          nombres: { type: 'string', minLength: 2, maxLength: 80, description: 'Obligatorio en persona natural' },
          apellidos: { type: 'string', minLength: 2, maxLength: 80, description: 'Obligatorio en persona natural' },
          razonSocial: { type: 'string', minLength: 2, maxLength: 150, description: 'Obligatoria en empresa' },
          contacto: { type: 'string', minLength: 2, maxLength: 100, description: 'Opcional, solo empresa' },
          telefono: { type: 'string', description: '7 a 15 dígitos; se aceptan espacios, guiones y un + inicial' },
          correo: { type: 'string', maxLength: 150 },
          direccion: { type: 'string', maxLength: 200 },
          ciudad: { type: 'string', maxLength: 80 },
          notas: { type: 'string', maxLength: 500 },
        },
      },

      RespuestaCliente: { type: 'object', properties: { data: ref('Cliente') } },

      ListaClientes: {
        type: 'object',
        properties: {
          data: { type: 'array', items: ref('Cliente') },
          meta: ref('Meta'),
        },
      },

      IngresoLinea: {
        type: 'object',
        properties: {
          productoId: { type: 'integer' },
          nombre: { type: 'string', description: 'Copia del nombre del producto al recibir' },
          cantidadPedida: { type: 'integer', description: 'Lo que decía el pedido' },
          pendienteAntes: { type: 'integer', description: 'Lo que faltaba por recibir antes de este ingreso' },
          cantidadRecibida: { type: 'integer', description: 'Lo que llegó en este ingreso (puede ser 0)' },
        },
      },

      Ingreso: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          numero: { type: 'string', example: 'I-000005' },
          pedido: { type: 'object', properties: { id: { type: 'integer' }, numero: { type: 'string' } } },
          proveedor: { type: 'object', properties: { id: { type: 'integer' }, nombre: { type: 'string' } } },
          recibidoPor: { type: 'object', properties: { id: { type: 'integer' }, nombre: { type: 'string' } } },
          remision: { type: 'string', nullable: true, description: 'Número de remisión o factura del proveedor' },
          observaciones: { type: 'string', nullable: true },
          estado: { type: 'string', enum: ['registrado', 'anulado'] },
          lineas: { type: 'array', items: ref('IngresoLinea'), description: 'Solo en el detalle y al registrar; el listado no las trae' },
          creadoEn: { type: 'string', format: 'date-time' },
          anulacion: {
            type: 'object',
            nullable: true,
            description: 'null mientras el ingreso está registrado',
            properties: {
              por: { type: 'object', properties: { id: { type: 'integer' }, nombre: { type: 'string' } } },
              en: { type: 'string', format: 'date-time' },
              motivo: { type: 'string' },
            },
          },
        },
      },

      IngresoEntrada: {
        type: 'object',
        required: ['pedidoId', 'lineas'],
        properties: {
          pedidoId: { type: 'integer', minimum: 1, description: 'Un pedido enviado o recibido parcial' },
          remision: { type: 'string', maxLength: 60, description: 'Opcional' },
          observaciones: { type: 'string', maxLength: 500, description: 'Opcional' },
          lineas: {
            type: 'array',
            minItems: 1,
            maxItems: 100,
            items: {
              type: 'object',
              required: ['productoId', 'cantidadRecibida'],
              properties: {
                productoId: { type: 'integer', minimum: 1, description: 'Debe ser un producto del pedido, sin repetir' },
                cantidadRecibida: { type: 'integer', minimum: 0, maximum: 100000, description: 'No puede superar lo pendiente de ese producto' },
              },
            },
          },
        },
      },

      MotivoAnulacion: {
        type: 'object',
        required: ['motivo'],
        properties: { motivo: { type: 'string', minLength: 5, maxLength: 255 } },
      },

      RespuestaIngreso: { type: 'object', properties: { data: ref('Ingreso') } },

      ListaIngresos: {
        type: 'object',
        properties: {
          data: { type: 'array', items: ref('Ingreso') },
          meta: ref('Meta'),
        },
      },

      PedidoLinea: {
        type: 'object',
        properties: {
          productoId: { type: 'integer' },
          nombre: { type: 'string' },
          cantidad: { type: 'integer', description: 'Unidades pedidas' },
          cantidadRecibida: { type: 'integer', description: 'Se calcula con los ingresos que no están anulados' },
          pendiente: { type: 'integer', description: 'Lo que falta por recibir. En un pedido `recibido` es 0 (se descartó al cerrarlo)' },
        },
      },

      Pedido: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          numero: { type: 'string', example: 'P-000008' },
          proveedor: {
            type: 'object',
            properties: { id: { type: 'integer' }, nombre: { type: 'string' }, correo: { type: 'string' } },
          },
          estado: { type: 'string', enum: ['borrador', 'enviado', 'recibido_parcial', 'recibido', 'cancelado'] },
          notas: { type: 'string', nullable: true },
          lineas: { type: 'array', items: ref('PedidoLinea') },
          correoEnviado: { type: 'boolean', nullable: true, description: 'null mientras es borrador; false si el correo falló (se puede reenviar)' },
          creadoPor: { type: 'object', properties: { id: { type: 'integer' }, nombre: { type: 'string' } } },
          enviadoEn: { type: 'string', format: 'date-time', nullable: true },
          creadoEn: { type: 'string', format: 'date-time' },
          actualizadoEn: { type: 'string', format: 'date-time' },
        },
      },

      PedidoEntrada: {
        type: 'object',
        required: ['proveedorId', 'items'],
        properties: {
          proveedorId: { type: 'integer', minimum: 1, description: 'Un proveedor activo' },
          notas: { type: 'string', maxLength: 500, nullable: true },
          items: {
            type: 'array',
            minItems: 1,
            maxItems: 100,
            description: 'Un producto activo por línea, sin repetir',
            items: {
              type: 'object',
              required: ['productoId', 'cantidad'],
              properties: {
                productoId: { type: 'integer', minimum: 1 },
                cantidad: { type: 'integer', minimum: 1, maximum: 100000 },
              },
            },
          },
        },
      },

      RespuestaPedido: { type: 'object', properties: { data: ref('Pedido') } },

      ListaPedidos: {
        type: 'object',
        properties: {
          data: { type: 'array', items: ref('Pedido') },
          meta: ref('Meta'),
        },
      },

      Proveedor: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          tipoPersona: { type: 'string', enum: ['natural', 'empresa'] },
          tipoDocumento: { type: 'string', enum: ['CC', 'CE', 'NIT', 'PASAPORTE'] },
          numeroDocumento: { type: 'string' },
          digitoVerificacion: { type: 'string', nullable: true },
          nombre: { type: 'string', description: 'Lo calcula el servidor: "nombres apellidos" o la razón social' },
          nombres: { type: 'string', nullable: true },
          apellidos: { type: 'string', nullable: true },
          razonSocial: { type: 'string', nullable: true },
          contacto: { type: 'string', nullable: true },
          telefono: { type: 'string', nullable: true },
          correo: { type: 'string', description: 'Siempre presente: a él se envía el pedido' },
          direccion: { type: 'string', nullable: true },
          ciudad: { type: 'string', nullable: true },
          notas: { type: 'string', nullable: true },
          activo: { type: 'boolean' },
          creadoEn: { type: 'string', format: 'date-time' },
          actualizadoEn: { type: 'string', format: 'date-time' },
        },
      },

      ProveedorEntrada: {
        type: 'object',
        required: ['tipoPersona', 'tipoDocumento', 'numeroDocumento', 'correo'],
        properties: {
          tipoPersona: { type: 'string', enum: ['natural', 'empresa'] },
          tipoDocumento: { type: 'string', enum: ['CC', 'CE', 'NIT', 'PASAPORTE'], description: 'Una empresa usa NIT' },
          numeroDocumento: { type: 'string', description: 'CC, CE y NIT: 5 a 15 dígitos. PASAPORTE: 5 a 20 letras o números. Único por tipo de documento' },
          digitoVerificacion: { type: 'string', description: 'Obligatorio con NIT; con otro documento no se envía' },
          nombres: { type: 'string', minLength: 2, maxLength: 80, description: 'Obligatorio en persona natural' },
          apellidos: { type: 'string', minLength: 2, maxLength: 80, description: 'Obligatorio en persona natural' },
          razonSocial: { type: 'string', minLength: 2, maxLength: 150, description: 'Obligatoria en empresa' },
          contacto: { type: 'string', minLength: 2, maxLength: 100, description: 'Opcional, solo empresa' },
          telefono: { type: 'string', description: '7 a 15 dígitos; se aceptan espacios, guiones y un + inicial' },
          correo: { type: 'string', maxLength: 150, description: 'Obligatorio en proveedores (a diferencia de los clientes)' },
          direccion: { type: 'string', maxLength: 200 },
          ciudad: { type: 'string', maxLength: 80 },
          notas: { type: 'string', maxLength: 500 },
        },
      },

      RespuestaProveedor: { type: 'object', properties: { data: ref('Proveedor') } },

      ListaProveedores: {
        type: 'object',
        properties: {
          data: { type: 'array', items: ref('Proveedor') },
          meta: ref('Meta'),
        },
      },

      CambioEstado: {
        type: 'object',
        required: ['activo'],
        properties: { activo: { type: 'boolean' } },
      },

      Tope: {
        type: 'object',
        required: ['porcentaje'],
        properties: { porcentaje: { type: 'number', minimum: 0, maximum: 100 } },
      },

      RespuestaTope: { type: 'object', properties: { data: ref('Tope') } },

      Meta: {
        type: 'object',
        properties: {
          total: { type: 'integer' },
          pagina: { type: 'integer' },
          limite: { type: 'integer' },
          totalPaginas: { type: 'integer' },
        },
      },

      VentaEntrada: {
        type: 'object',
        required: ['items', 'medioPago'],
        properties: {
          items: {
            type: 'array',
            minItems: 1,
            maxItems: 100,
            items: {
              type: 'object',
              required: ['productoId', 'cantidad'],
              properties: {
                productoId: { type: 'integer', minimum: 1, description: 'Cada producto en una sola línea' },
                cantidad: { type: 'integer', minimum: 1 },
                descuentoId: { type: 'integer', minimum: 1, description: 'Descuento creado que aplique al producto' },
                descuentoLibrePct: { type: 'number', description: 'Solo administradores, hasta el tope' },
              },
            },
          },
          descuentoVentaId: { type: 'integer', minimum: 1, description: 'Descuento de alcance venta' },
          descuentoVentaLibrePct: { type: 'number', description: 'Solo administradores, hasta el tope' },
          clienteId: { type: 'integer', minimum: 1, nullable: true },
          medioPago: { type: 'string', enum: ['efectivo', 'tarjeta', 'transferencia'] },
          recibido: { type: 'integer', minimum: 0, description: 'Obligatorio con efectivo; pesos enteros' },
          referencia: { type: 'string', maxLength: 60, nullable: true, description: 'Opcional con tarjeta o transferencia' },
        },
      },

      LineaVenta: {
        type: 'object',
        properties: {
          productoId: { type: 'integer' },
          nombre: { type: 'string', description: 'Copia del nombre al vender' },
          precioUnitario: { type: 'number', description: 'Copia del precio sin IVA al vender' },
          tarifaIva: { type: 'integer', enum: [0, 5, 19] },
          cantidad: { type: 'integer' },
          descuentoId: { type: 'integer', nullable: true, description: 'null si no hubo descuento o fue libre' },
          descuentoNombre: { type: 'string', nullable: true },
          descuentoPct: { type: 'number' },
          descuentoValor: { type: 'integer' },
          base: { type: 'integer' },
          iva: { type: 'integer' },
          total: { type: 'integer' },
        },
      },

      Venta: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          numero: { type: 'string', example: 'V-000031' },
          estado: { type: 'string', enum: ['registrada', 'anulada'] },
          vendedor: { type: 'object', properties: { id: { type: 'integer' }, nombre: { type: 'string' } } },
          cliente: {
            type: 'object',
            nullable: true,
            description: 'null = Consumidor final',
            properties: {
              id: { type: 'integer' },
              nombre: { type: 'string' },
              tipoDocumento: { type: 'string' },
              numeroDocumento: { type: 'string' },
            },
          },
          lineas: { type: 'array', items: ref('LineaVenta'), description: 'Solo en el detalle' },
          subtotal: { type: 'integer' },
          descuento: { type: 'integer' },
          base: { type: 'integer' },
          iva: { type: 'integer' },
          ivaPorTarifa: {
            type: 'array',
            description: 'Solo en el detalle',
            items: { type: 'object', properties: { tarifa: { type: 'integer' }, base: { type: 'integer' }, iva: { type: 'integer' } } },
          },
          total: { type: 'integer' },
          medioPago: { type: 'string', enum: ['efectivo', 'tarjeta', 'transferencia'] },
          recibido: { type: 'integer', nullable: true },
          cambio: { type: 'integer', nullable: true },
          referencia: { type: 'string', nullable: true },
          creadoEn: { type: 'string', format: 'date-time' },
          anulacion: { type: 'object', nullable: true },
          negocio: {
            type: 'object',
            description: 'Solo en el detalle',
            properties: {
              nombre: { type: 'string' },
              nit: { type: 'string' },
              direccion: { type: 'string' },
              telefono: { type: 'string' },
              mensaje: { type: 'string' },
            },
          },
        },
      },

      RespuestaVenta: { type: 'object', properties: { data: ref('Venta') } },

      ListaVentas: {
        type: 'object',
        properties: {
          data: { type: 'array', items: ref('Venta') },
          meta: ref('Meta'),
        },
      },

      // T60: GET /api/dashboard/ventas
      ReporteVentas: {
        type: 'object',
        properties: {
          periodo: {
            type: 'object',
            properties: {
              desde: { type: 'string', format: 'date' },
              hasta: { type: 'string', format: 'date' },
            },
          },
          totalVentas: { type: 'integer', description: 'Pesos. Solo ventas registradas' },
          numeroVentas: { type: 'integer', description: 'Ventas registradas' },
          ticketPromedio: { type: 'integer', description: 'totalVentas / numeroVentas, redondeado; 0 sin ventas' },
          ventasAnuladas: { type: 'integer' },
          ranking: {
            type: 'array',
            maxItems: 5,
            items: {
              type: 'object',
              properties: {
                posicion: { type: 'integer', minimum: 1 },
                usuarioId: { type: 'integer' },
                nombre: { type: 'string' },
                numeroVentas: { type: 'integer' },
                total: { type: 'integer', description: 'Pesos' },
              },
            },
          },
        },
      },

      Categoria: {
        type: 'object',
        properties: {
          id: { type: 'integer', example: 1 },
          nombre: { type: 'string', example: 'Herramientas manuales' },
        },
      },

      Actividad: {
        type: 'object',
        required: ['id', 'tipo', 'descripcion', 'usuario', 'creadoEn'],
        properties: {
          id: { type: 'integer' },
          tipo: {
            type: 'string',
            enum: [
              'producto_creado',
              'producto_editado',
              'producto_inactivado',
              'stock_ajustado',
              'venta_registrada',
              'venta_anulada',
              'pedido_creado',
              'pedido_enviado',
              'pedido_cancelado',
              'pedido_cerrado',
              'ingreso_registrado',
              'ingreso_anulado',
              'usuario_rol_cambiado',
              'usuario_estado_cambiado',
              'solicitud_admin',
            ],
          },
          descripcion: { type: 'string' },
          usuario: {
            type: 'object',
            nullable: true,
            properties: {
              id: { type: 'integer' },
              nombre: { type: 'string' },
            },
          },
          creadoEn: { type: 'string', format: 'date-time' },
        },
      },

      UsuarioGestion: {
        type: 'object',
        description: 'Usuario para la pantalla de Gestión. Nunca incluye contraseña, hash ni permisos.',
        properties: {
          id: { type: 'integer' },
          nombre: { type: 'string' },
          email: { type: 'string', format: 'email' },
          rol: { type: 'string', enum: ['administrador', 'empleado'] },
          solicitudAdmin: { type: 'string', enum: ['pendiente', 'aprobada', 'rechazada'], nullable: true },
          activo: { type: 'boolean' },
          creadoEn: { type: 'string', format: 'date-time' },
        },
      },

      ListaUsuarios: {
        type: 'object',
        properties: {
          data: { type: 'array', items: ref('UsuarioGestion') },
          meta: {
            type: 'object',
            properties: {
              total: { type: 'integer' },
              pagina: { type: 'integer' },
              limite: { type: 'integer' },
              totalPaginas: { type: 'integer' },
            },
          },
        },
      },

      CambiarRolUsuario: {
        type: 'object',
        required: ['rol'],
        properties: {
          rol: { type: 'string', enum: ['administrador', 'empleado'] },
        },
      },

      CambiarEstadoUsuario: {
        type: 'object',
        required: ['activo'],
        properties: {
          activo: { type: 'boolean' },
        },
      },

      ResolverSolicitudAdmin: {
        type: 'object',
        required: ['accion'],
        properties: {
          accion: { type: 'string', enum: ['aprobar', 'rechazar'] },
        },
      },

      Producto: {
        type: 'object',
        properties: {
          id: { type: 'integer', example: 1 },
          nombre: { type: 'string', example: 'Martillo de uña 16 oz' },
          categoria: {
            allOf: [ref('Categoria')],
            nullable: true,
            description: 'Puede ser null si la categoría fue eliminada de la base de datos',
          },
          precio: { type: 'number', description: 'Sin IVA. Número, no texto. Hasta 2 decimales', example: 28500 },
          tarifaIva: { type: 'integer', enum: [0, 5, 19], description: 'Tarifa de IVA en porcentaje', example: 19 },
          stock: { type: 'integer', minimum: 0, example: 12 },
          estado: {
            type: 'string',
            enum: ['disponible', 'bajo', 'agotado'],
            description: 'Calculado con el stock: 0 agotado, 1 a 5 bajo, 6 o más disponible',
          },
          proveedor: {
            type: 'object',
            nullable: true,
            description: 'Proveedor habitual, o null si no tiene',
            properties: { id: { type: 'integer' }, nombre: { type: 'string' } },
          },
          activo: { type: 'boolean', description: 'Los inactivos no salen en los listados ni en el POS' },
          imagenUrl: {
            type: 'string',
            nullable: true,
            description: 'Dirección de la imagen, o null si el producto no tiene',
            example: '/productos/Martillo.png',
          },
          creadoEn: { type: 'string', format: 'date-time' },
          actualizadoEn: { type: 'string', format: 'date-time' },
        },
      },

      ProductoEntrada: {
        type: 'object',
        required: ['nombre', 'categoriaId', 'precio', 'stock'],
        properties: {
          nombre: {
            type: 'string',
            minLength: 2,
            maxLength: 120,
            description: 'Se quitan los espacios sobrantes. Único sin distinguir mayúsculas',
          },
          categoriaId: { type: 'integer', minimum: 1, description: 'Debe existir en categorias' },
          precio: { type: 'number', minimum: 0, description: 'Sin IVA. Máximo 2 decimales' },
          tarifaIva: { type: 'integer', enum: [0, 5, 19], description: 'Opcional. Por defecto 19 al crear' },
          stock: { type: 'integer', minimum: 0 },
          proveedorId: {
            type: 'integer',
            minimum: 1,
            nullable: true,
            description: 'Opcional. Debe ser un proveedor activo',
          },
        },
      },

      ProductoEditar: {
        allOf: [
          ref('ProductoEntrada'),
          {
            type: 'object',
            properties: {
              activo: { type: 'boolean', description: 'Opcional. Cambiarlo requiere productos:eliminar' },
              imagenUrl: {
                type: 'string',
                nullable: true,
                maxLength: 2048,
                description: 'Opcional. Una URL http o https la reemplaza; null la quita; sin el campo se conserva',
              },
            },
          },
        ],
      },

      ProductoEditarConArchivo: {
        type: 'object',
        required: ['nombre', 'categoriaId', 'precio', 'stock', 'imagen'],
        properties: {
          nombre: { type: 'string', minLength: 2, maxLength: 120 },
          categoriaId: { type: 'integer', minimum: 1 },
          precio: { type: 'number', minimum: 0 },
          tarifaIva: { type: 'integer', enum: [0, 5, 19] },
          stock: { type: 'integer', minimum: 0 },
          proveedorId: { type: 'string', description: 'Id del proveedor; vacío o "null" lo quita' },
          activo: { type: 'boolean' },
          imagen: { type: 'string', format: 'binary', description: 'JPEG, PNG o WebP de máximo 4 MB' },
        },
      },

      ProductoCrear: {
        allOf: [
          ref('ProductoEntrada'),
          {
            type: 'object',
            properties: {
              imagenUrl: {
                type: 'string',
                nullable: true,
                maxLength: 2048,
                description: 'Opcional. Debe comenzar con http o https. Vacío o null = sin imagen',
              },
            },
          },
        ],
      },

      ProductoCrearConArchivo: {
        type: 'object',
        required: ['nombre', 'categoriaId', 'precio', 'stock'],
        properties: {
          nombre: { type: 'string', minLength: 2, maxLength: 120 },
          categoriaId: { type: 'integer', minimum: 1 },
          precio: { type: 'number', minimum: 0 },
          tarifaIva: { type: 'integer', enum: [0, 5, 19] },
          stock: { type: 'integer', minimum: 0 },
          proveedorId: { type: 'integer', minimum: 1 },
          imagen: {
            type: 'string',
            format: 'binary',
            description: 'JPEG, PNG o WebP de máximo 4 MB',
          },
        },
      },

      RecuperarEntrada: {
        type: 'object',
        required: ['email', 'captchaId', 'captchaRespuesta'],
        properties: {
          email: { type: 'string', format: 'email' },
          captchaId: { type: 'string', format: 'uuid', description: 'El de GET /api/auth/captcha' },
          captchaRespuesta: { type: 'integer', description: 'Resultado de la suma, como número' },
        },
      },

      RestablecerEntrada: {
        type: 'object',
        required: ['token', 'password'],
        properties: {
          token: { type: 'string', description: 'El código del enlace que llegó por correo' },
          password: { type: 'string', format: 'password', minLength: 8, maxLength: 72 },
        },
      },

      RespuestaMensaje: {
        type: 'object',
        properties: {
          data: { type: 'object', properties: { mensaje: { type: 'string' } } },
        },
      },

      AjusteStock: {
        type: 'object',
        required: ['cantidad'],
        properties: {
          cantidad: { type: 'integer', description: 'Distinto de 0. Positivo suma, negativo resta' },
        },
      },

      RespuestaProducto: {
        type: 'object',
        properties: { data: ref('Producto') },
      },

      ListaProductos: {
        type: 'object',
        properties: {
          data: { type: 'array', items: ref('Producto') },
          meta: {
            type: 'object',
            properties: {
              total: { type: 'integer', description: 'Productos que cumplen los filtros' },
              pagina: { type: 'integer' },
              limite: { type: 'integer' },
              totalPaginas: { type: 'integer' },
            },
          },
        },
      },

      Captcha: {
        type: 'object',
        properties: {
          captchaId: { type: 'string', format: 'uuid' },
          pregunta: { type: 'string', example: '7 + 4' },
          expiraEnSegundos: { type: 'integer', example: 300 },
        },
      },

     RegistroEntrada: {
        type: 'object',
        required: ['nombre', 'email', 'password', 'esEmpleado', 'captchaId', 'captchaRespuesta'],
        properties: {
          nombre: { type: 'string', minLength: 2, maxLength: 100 },
          email: { type: 'string', format: 'email', maxLength: 150, description: 'Se guarda en minúsculas' },
          password: { type: 'string', format: 'password', minLength: 8, maxLength: 72 },
          esEmpleado: {
            type: 'boolean',
            description: '`true`: queda como Empleado. `false`: queda como Empleado con una solicitud de Administrador pendiente. El primer usuario del sistema es Administrador en ambos casos.',
          },
          captchaId: { type: 'string', format: 'uuid', description: 'El de GET /api/auth/captcha' },
          captchaRespuesta: { type: 'integer', description: 'Resultado de la suma, como número' },
        },
      },

      LoginEntrada: {
        type: 'object',
        required: ['email', 'password', 'captchaId', 'captchaRespuesta'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string', format: 'password' },
          captchaId: { type: 'string', format: 'uuid', description: 'El de GET /api/auth/captcha' },
          captchaRespuesta: { type: 'integer', description: 'Resultado de la suma, como número' },
        },
      },

      Usuario: {
        type: 'object',
        description: 'Nunca incluye la contraseña ni su hash',
        properties: {
          id: { type: 'integer' },
          nombre: { type: 'string' },
          email: { type: 'string', format: 'email' },
          creadoEn: { type: 'string', format: 'date-time' },
        },
      },

      UsuarioSesion: {
        type: 'object',
        description: 'Lo que devuelven el login y GET /api/auth/me. Nunca incluye la contraseña ni su hash.',
        properties: {
          id: { type: 'integer' },
          nombre: { type: 'string' },
          email: { type: 'string', format: 'email' },
          rol: { type: 'string', enum: ['administrador', 'empleado'] },
          permisos: { type: 'array', items: { type: 'string' } },
          solicitudAdmin: { type: 'string', enum: ['pendiente', 'aprobada', 'rechazada'], nullable: true },
          activo: { type: 'boolean' },
          creadoEn: { type: 'string', format: 'date-time' },
        },
      },

      Error: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            required: ['codigo', 'mensaje'],
            properties: {
              codigo: {
                type: 'string',
                description: 'Constante con la que el frontend decide qué hacer',
                enum: [
                  'VALIDACION',
                  'CAPTCHA_INVALIDO',
                  'TOKEN_INVALIDO',
                  'NO_AUTENTICADO',
                  'CUENTA_INACTIVA',
                  'SIN_PERMISO',
                  'CREDENCIALES_INVALIDAS',
                  'NO_ENCONTRADO',
                  'CONFLICTO',
                  'STOCK_INSUFICIENTE',
                  'TRANSICION_INVALIDA',
                  'ERROR_INTERNO',
                ],
              },
              mensaje: { type: 'string', description: 'Texto en español que se puede mostrar al usuario' },
              detalles: {
                type: 'array',
                description: 'Una entrada por campo cuando la validación identifica errores específicos',
                items: {
                  type: 'object',
                  properties: { campo: { type: 'string' }, mensaje: { type: 'string' } },
                },
              },
            },
          },
        },
      },
    },
  },
};
