CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
-- pg_trgm: indice para busquedas parciales (ILIKE '%texto%') por nombre.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Este archivo es solo para una base nueva: elimina las tablas existentes.
DROP TABLE IF EXISTS ingresos_detalle CASCADE;
DROP TABLE IF EXISTS ingresos CASCADE;
DROP TABLE IF EXISTS pedidos_detalle CASCADE;
DROP TABLE IF EXISTS pedidos CASCADE;
DROP TABLE IF EXISTS ventas_detalle CASCADE;
DROP TABLE IF EXISTS ventas CASCADE;
DROP TABLE IF EXISTS descuentos CASCADE;
DROP TABLE IF EXISTS parametros CASCADE;
DROP TABLE IF EXISTS actividad CASCADE;
DROP TABLE IF EXISTS tokens_recuperacion CASCADE;
DROP TABLE IF EXISTS captchas CASCADE;
DROP TABLE IF EXISTS intentos_login CASCADE;
DROP TABLE IF EXISTS movimientos_inventario CASCADE;
DROP TABLE IF EXISTS productos CASCADE;
DROP TABLE IF EXISTS categorias CASCADE;
DROP TABLE IF EXISTS clientes CASCADE;
DROP TABLE IF EXISTS proveedores CASCADE;
DROP TABLE IF EXISTS usuarios CASCADE;

DROP SEQUENCE IF EXISTS ingresos_numero_seq;
DROP SEQUENCE IF EXISTS pedidos_numero_seq;
DROP SEQUENCE IF EXISTS ventas_numero_seq;

CREATE TABLE usuarios (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    email VARCHAR(150) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    rol VARCHAR(50) NOT NULL DEFAULT 'empleado'
        CONSTRAINT usuarios_rol_check CHECK (rol IN ('administrador', 'empleado')),
    es_empleado BOOLEAN NOT NULL DEFAULT true,
    solicitud_admin VARCHAR(12)
        CONSTRAINT usuarios_solicitud_admin_check
        CHECK (solicitud_admin IN ('pendiente', 'aprobada', 'rechazada')),
    activo BOOLEAN NOT NULL DEFAULT true,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE categorias (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(60) UNIQUE NOT NULL
);

CREATE TABLE clientes (
    id SERIAL PRIMARY KEY,
    tipo_persona VARCHAR(10) NOT NULL
        CONSTRAINT clientes_tipo_persona_check
        CHECK (tipo_persona IN ('natural', 'empresa')),
    tipo_documento VARCHAR(12) NOT NULL
        CONSTRAINT clientes_tipo_documento_check
        CHECK (tipo_documento IN ('CC', 'CE', 'NIT', 'PASAPORTE')),
    numero_documento VARCHAR(20) NOT NULL,
    digito_verificacion VARCHAR(1),
    nombres VARCHAR(80),
    apellidos VARCHAR(80),
    razon_social VARCHAR(150),
    contacto VARCHAR(100),
    telefono VARCHAR(16),
    correo VARCHAR(150),
    direccion VARCHAR(200),
    ciudad VARCHAR(80),
    notas VARCHAR(500),
    activo BOOLEAN NOT NULL DEFAULT true,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT clientes_documento_unique UNIQUE (tipo_documento, numero_documento),
    CONSTRAINT clientes_digito_verificacion_check
        CHECK (digito_verificacion IS NULL OR digito_verificacion ~ '^[0-9]$'),
    CONSTRAINT clientes_nit_digito_check
        CHECK (tipo_documento <> 'NIT' OR digito_verificacion IS NOT NULL)
);

CREATE TABLE proveedores (
    id SERIAL PRIMARY KEY,
    tipo_persona VARCHAR(10) NOT NULL
        CONSTRAINT proveedores_tipo_persona_check
        CHECK (tipo_persona IN ('natural', 'empresa')),
    tipo_documento VARCHAR(12) NOT NULL
        CONSTRAINT proveedores_tipo_documento_check
        CHECK (tipo_documento IN ('CC', 'CE', 'NIT', 'PASAPORTE')),
    numero_documento VARCHAR(20) NOT NULL,
    digito_verificacion VARCHAR(1),
    nombres VARCHAR(80),
    apellidos VARCHAR(80),
    razon_social VARCHAR(150),
    contacto VARCHAR(100),
    telefono VARCHAR(16),
    correo VARCHAR(150) NOT NULL,
    direccion VARCHAR(200),
    ciudad VARCHAR(80),
    notas VARCHAR(500),
    activo BOOLEAN NOT NULL DEFAULT true,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT proveedores_documento_unique UNIQUE (tipo_documento, numero_documento),
    CONSTRAINT proveedores_digito_verificacion_check
        CHECK (digito_verificacion IS NULL OR digito_verificacion ~ '^[0-9]$'),
    CONSTRAINT proveedores_nit_digito_check
        CHECK (tipo_documento <> 'NIT' OR digito_verificacion IS NOT NULL)
);

CREATE TABLE productos (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(120) NOT NULL,
    descripcion TEXT,
    imagen_url TEXT,
    categoria_id INT REFERENCES categorias(id) ON DELETE SET NULL,
    precio NUMERIC(12, 2) NOT NULL CHECK (precio >= 0),
    stock INT NOT NULL DEFAULT 0 CHECK (stock >= 0),
    tarifa_iva SMALLINT NOT NULL DEFAULT 19
        CONSTRAINT productos_tarifa_iva_check CHECK (tarifa_iva IN (0, 5, 19)),
    proveedor_id INT REFERENCES proveedores(id) ON DELETE RESTRICT,
    activo BOOLEAN NOT NULL DEFAULT true,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_productos_nombre_lower ON productos (lower(nombre));
CREATE INDEX idx_productos_nombre_trgm ON productos USING gin (nombre gin_trgm_ops);
CREATE INDEX idx_productos_proveedor_id ON productos (proveedor_id);

CREATE TABLE movimientos_inventario (
    id SERIAL PRIMARY KEY,
    producto_id INT REFERENCES productos(id) ON DELETE RESTRICT,
    usuario_id INT REFERENCES usuarios(id) ON DELETE SET NULL,
    tipo_movimiento VARCHAR(20)
        CONSTRAINT movimientos_inventario_tipo_movimiento_check
        CHECK (tipo_movimiento IN ('ENTRADA', 'SALIDA', 'AJUSTE')),
    cantidad INT NOT NULL,
    motivo VARCHAR(255),
    referencia VARCHAR(20),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Codigos para recuperar la clave. Se guarda el hash, nunca el codigo.
CREATE TABLE tokens_recuperacion (
    id SERIAL PRIMARY KEY,
    usuario_id INT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    vence_en TIMESTAMPTZ NOT NULL,
    usado BOOLEAN NOT NULL DEFAULT false,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Retos de CAPTCHA de un solo uso, almacenados para que funcionen en Vercel.
CREATE TABLE captchas (
    id UUID PRIMARY KEY,
    respuesta INT NOT NULL,
    vence TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_captchas_vence ON captchas (vence);

-- T64: limite de intentos de login
CREATE TABLE intentos_login (
    id BIGSERIAL PRIMARY KEY,
    clave TEXT NOT NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_intentos_login_clave ON intentos_login (clave, creado_en);

CREATE TABLE parametros (
    clave TEXT PRIMARY KEY,
    valor TEXT NOT NULL,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO parametros (clave, valor) VALUES ('descuento_maximo_pct', '10');

CREATE TABLE descuentos (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL UNIQUE,
    porcentaje NUMERIC(5, 2) NOT NULL CHECK (porcentaje > 0 AND porcentaje <= 100),
    alcance VARCHAR(12) NOT NULL
        CHECK (alcance IN ('venta', 'categoria', 'producto')),
    categoria_id INT REFERENCES categorias(id) ON DELETE RESTRICT,
    producto_id INT REFERENCES productos(id) ON DELETE RESTRICT,
    vigente_desde DATE,
    vigente_hasta DATE,
    activo BOOLEAN NOT NULL DEFAULT true,
    creado_por INT REFERENCES usuarios(id) ON DELETE RESTRICT,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT descuentos_alcance_referencia_check CHECK (
        (alcance = 'venta' AND categoria_id IS NULL AND producto_id IS NULL)
        OR (alcance = 'categoria' AND categoria_id IS NOT NULL AND producto_id IS NULL)
        OR (alcance = 'producto' AND categoria_id IS NULL AND producto_id IS NOT NULL)
    ),
    CONSTRAINT descuentos_vigencia_check
        CHECK (vigente_hasta IS NULL OR vigente_desde IS NULL OR vigente_hasta >= vigente_desde)
);

CREATE SEQUENCE ventas_numero_seq START WITH 1;
CREATE TABLE ventas (
    id SERIAL PRIMARY KEY,
    numero VARCHAR(8) NOT NULL UNIQUE
        DEFAULT ('V-' || lpad(nextval('ventas_numero_seq')::TEXT, 6, '0')),
    usuario_id INT NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
    cliente_id INT REFERENCES clientes(id) ON DELETE RESTRICT,
    subtotal BIGINT NOT NULL CHECK (subtotal >= 0),
    descuento BIGINT NOT NULL CHECK (descuento >= 0),
    base BIGINT NOT NULL CHECK (base >= 0),
    iva BIGINT NOT NULL CHECK (iva >= 0),
    total BIGINT NOT NULL CHECK (total >= 0),
    medio_pago VARCHAR(15) NOT NULL
        CHECK (medio_pago IN ('efectivo', 'tarjeta', 'transferencia')),
    recibido BIGINT,
    cambio BIGINT,
    referencia VARCHAR(60),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    estado VARCHAR(12) NOT NULL DEFAULT 'registrada'
        CHECK (estado IN ('registrada', 'anulada')),
    anulada_por INT REFERENCES usuarios(id) ON DELETE RESTRICT,
    anulada_en TIMESTAMPTZ,
    motivo_anulacion VARCHAR(255)
);

CREATE TABLE ventas_detalle (
    id SERIAL PRIMARY KEY,
    venta_id INT NOT NULL REFERENCES ventas(id) ON DELETE CASCADE,
    producto_id INT NOT NULL REFERENCES productos(id) ON DELETE RESTRICT,
    nombre VARCHAR(120) NOT NULL,
    precio_unitario NUMERIC(12, 2) NOT NULL CHECK (precio_unitario >= 0),
    tarifa_iva SMALLINT NOT NULL CHECK (tarifa_iva IN (0, 5, 19)),
    cantidad INT NOT NULL CHECK (cantidad >= 1),
    descuento_id INT REFERENCES descuentos(id) ON DELETE SET NULL,
    descuento_nombre VARCHAR(100),
    descuento_pct NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (descuento_pct >= 0),
    descuento_valor BIGINT NOT NULL DEFAULT 0 CHECK (descuento_valor >= 0),
    base BIGINT NOT NULL CHECK (base >= 0),
    iva BIGINT NOT NULL CHECK (iva >= 0),
    total BIGINT NOT NULL CHECK (total >= 0)
);

CREATE SEQUENCE pedidos_numero_seq START WITH 1;
CREATE TABLE pedidos (
    id SERIAL PRIMARY KEY,
    numero VARCHAR(8) NOT NULL UNIQUE
        DEFAULT ('P-' || lpad(nextval('pedidos_numero_seq')::TEXT, 6, '0')),
    proveedor_id INT NOT NULL REFERENCES proveedores(id) ON DELETE RESTRICT,
    usuario_id INT NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
    estado VARCHAR(20) NOT NULL DEFAULT 'borrador'
        CHECK (estado IN ('borrador', 'enviado', 'recibido_parcial', 'recibido', 'cancelado')),
    notas TEXT,
    correo_enviado BOOLEAN,
    enviado_en TIMESTAMPTZ,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE pedidos_detalle (
    id SERIAL PRIMARY KEY,
    pedido_id INT NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
    producto_id INT NOT NULL REFERENCES productos(id) ON DELETE RESTRICT,
    cantidad INT NOT NULL CHECK (cantidad >= 1),
    CONSTRAINT pedidos_detalle_producto_unique UNIQUE (pedido_id, producto_id)
);

CREATE SEQUENCE ingresos_numero_seq START WITH 1;
CREATE TABLE ingresos (
    id SERIAL PRIMARY KEY,
    numero VARCHAR(8) NOT NULL UNIQUE
        DEFAULT ('I-' || lpad(nextval('ingresos_numero_seq')::TEXT, 6, '0')),
    pedido_id INT NOT NULL REFERENCES pedidos(id) ON DELETE RESTRICT,
    proveedor_id INT NOT NULL REFERENCES proveedores(id) ON DELETE RESTRICT,
    usuario_id INT NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
    remision VARCHAR(60),
    observaciones VARCHAR(500),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    estado VARCHAR(12) NOT NULL DEFAULT 'registrado'
        CHECK (estado IN ('registrado', 'anulado')),
    anulado_por INT REFERENCES usuarios(id) ON DELETE RESTRICT,
    anulado_en TIMESTAMPTZ,
    motivo_anulacion VARCHAR(255)
);

CREATE TABLE ingresos_detalle (
    id SERIAL PRIMARY KEY,
    ingreso_id INT NOT NULL REFERENCES ingresos(id) ON DELETE CASCADE,
    producto_id INT NOT NULL REFERENCES productos(id) ON DELETE RESTRICT,
    nombre VARCHAR(120) NOT NULL,
    cantidad_pedida INT NOT NULL CHECK (cantidad_pedida >= 1),
    pendiente_antes INT NOT NULL CHECK (pendiente_antes >= 0),
    cantidad_recibida INT NOT NULL CHECK (cantidad_recibida >= 0),
    CONSTRAINT ingresos_detalle_producto_unique UNIQUE (ingreso_id, producto_id)
);

CREATE TABLE actividad (
    id SERIAL PRIMARY KEY,
    usuario_id INT REFERENCES usuarios(id) ON DELETE RESTRICT,
    tipo VARCHAR(50) NOT NULL,
    descripcion TEXT NOT NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_ventas_creado_en ON ventas (creado_en);
CREATE INDEX idx_ventas_usuario_id ON ventas (usuario_id);
CREATE INDEX idx_pedidos_estado ON pedidos (estado);
CREATE INDEX idx_ingresos_pedido_id ON ingresos (pedido_id);
CREATE INDEX idx_ingresos_creado_en ON ingresos (creado_en);
CREATE INDEX idx_descuentos_activo ON descuentos (activo);
CREATE INDEX idx_actividad_creado_en ON actividad (creado_en DESC);
