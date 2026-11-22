-- T28: modelo v2 para bases existentes, local y Supabase.
-- Reejecutable: no elimina datos ni modifica tablas recreandolas.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS es_empleado BOOLEAN,
    ADD COLUMN IF NOT EXISTS solicitud_admin VARCHAR(12),
    ADD COLUMN IF NOT EXISTS activo BOOLEAN NOT NULL DEFAULT true;

-- Las cuentas antiguas se convierten una sola vez: el id mas bajo queda admin.
-- En ejecuciones posteriores se conservan los roles que ya administre T29.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM usuarios
        WHERE rol IS NULL
           OR btrim(rol) NOT IN ('administrador', 'empleado')
    ) THEN
        UPDATE usuarios
        SET rol = CASE
            WHEN id = (SELECT min(id) FROM usuarios) THEN 'administrador'
            ELSE 'empleado'
        END;
    ELSE
        UPDATE usuarios
        SET rol = lower(btrim(rol))
        WHERE rol <> lower(btrim(rol));
    END IF;
END $$;

UPDATE usuarios
SET es_empleado = (rol = 'empleado')
WHERE es_empleado IS NULL;

ALTER TABLE usuarios
    ALTER COLUMN rol SET DEFAULT 'empleado',
    ALTER COLUMN rol SET NOT NULL,
    ALTER COLUMN es_empleado SET DEFAULT true,
    ALTER COLUMN es_empleado SET NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'usuarios'::regclass
          AND conname = 'usuarios_rol_check'
    ) THEN
        ALTER TABLE usuarios
            ADD CONSTRAINT usuarios_rol_check
            CHECK (rol IN ('administrador', 'empleado'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'usuarios'::regclass
          AND conname = 'usuarios_solicitud_admin_check'
    ) THEN
        ALTER TABLE usuarios
            ADD CONSTRAINT usuarios_solicitud_admin_check
            CHECK (solicitud_admin IN ('pendiente', 'aprobada', 'rechazada'));
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS clientes (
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

CREATE TABLE IF NOT EXISTS proveedores (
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

ALTER TABLE productos
    ADD COLUMN IF NOT EXISTS tarifa_iva SMALLINT NOT NULL DEFAULT 19,
    ADD COLUMN IF NOT EXISTS proveedor_id INT,
    ADD COLUMN IF NOT EXISTS activo BOOLEAN NOT NULL DEFAULT true;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'productos'::regclass
          AND conname = 'productos_tarifa_iva_check'
    ) THEN
        ALTER TABLE productos
            ADD CONSTRAINT productos_tarifa_iva_check
            CHECK (tarifa_iva IN (0, 5, 19));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'productos'::regclass
          AND conname = 'productos_proveedor_id_fkey'
    ) THEN
        ALTER TABLE productos
            ADD CONSTRAINT productos_proveedor_id_fkey
            FOREIGN KEY (proveedor_id) REFERENCES proveedores(id) ON DELETE RESTRICT;
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_productos_nombre_lower
    ON productos (lower(nombre));
CREATE INDEX IF NOT EXISTS idx_productos_nombre_trgm
    ON productos USING gin (nombre gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_productos_proveedor_id
    ON productos (proveedor_id);

ALTER TABLE movimientos_inventario
    ADD COLUMN IF NOT EXISTS referencia VARCHAR(20);

-- Los movimientos son historial: borrar un producto no debe borrarlos en cascada.
DO $$
DECLARE
    accion_borrado TEXT;
BEGIN
    SELECT confdeltype::TEXT
    INTO accion_borrado
    FROM pg_constraint
    WHERE conrelid = 'movimientos_inventario'::regclass
      AND conname = 'movimientos_inventario_producto_id_fkey';

    IF accion_borrado = 'c' THEN
        ALTER TABLE movimientos_inventario
            DROP CONSTRAINT movimientos_inventario_producto_id_fkey;
        accion_borrado := NULL;
    END IF;

    IF accion_borrado IS NULL THEN
        ALTER TABLE movimientos_inventario
            ADD CONSTRAINT movimientos_inventario_producto_id_fkey
            FOREIGN KEY (producto_id) REFERENCES productos(id) ON DELETE RESTRICT;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS parametros (
    clave TEXT PRIMARY KEY,
    valor TEXT NOT NULL,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO parametros (clave, valor)
VALUES ('descuento_maximo_pct', '10')
ON CONFLICT (clave) DO NOTHING;

CREATE TABLE IF NOT EXISTS descuentos (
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

CREATE SEQUENCE IF NOT EXISTS ventas_numero_seq START WITH 1;
CREATE TABLE IF NOT EXISTS ventas (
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

CREATE TABLE IF NOT EXISTS ventas_detalle (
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

CREATE SEQUENCE IF NOT EXISTS pedidos_numero_seq START WITH 1;
CREATE TABLE IF NOT EXISTS pedidos (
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

CREATE TABLE IF NOT EXISTS pedidos_detalle (
    id SERIAL PRIMARY KEY,
    pedido_id INT NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
    producto_id INT NOT NULL REFERENCES productos(id) ON DELETE RESTRICT,
    cantidad INT NOT NULL CHECK (cantidad >= 1),
    CONSTRAINT pedidos_detalle_producto_unique UNIQUE (pedido_id, producto_id)
);

CREATE SEQUENCE IF NOT EXISTS ingresos_numero_seq START WITH 1;
CREATE TABLE IF NOT EXISTS ingresos (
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

CREATE TABLE IF NOT EXISTS ingresos_detalle (
    id SERIAL PRIMARY KEY,
    ingreso_id INT NOT NULL REFERENCES ingresos(id) ON DELETE CASCADE,
    producto_id INT NOT NULL REFERENCES productos(id) ON DELETE RESTRICT,
    nombre VARCHAR(120) NOT NULL,
    cantidad_pedida INT NOT NULL CHECK (cantidad_pedida >= 1),
    pendiente_antes INT NOT NULL CHECK (pendiente_antes >= 0),
    cantidad_recibida INT NOT NULL CHECK (cantidad_recibida >= 0),
    CONSTRAINT ingresos_detalle_producto_unique UNIQUE (ingreso_id, producto_id)
);

CREATE TABLE IF NOT EXISTS actividad (
    id SERIAL PRIMARY KEY,
    usuario_id INT REFERENCES usuarios(id) ON DELETE RESTRICT,
    tipo VARCHAR(50) NOT NULL,
    descripcion TEXT NOT NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ventas_creado_en ON ventas (creado_en);
CREATE INDEX IF NOT EXISTS idx_ventas_usuario_id ON ventas (usuario_id);
CREATE INDEX IF NOT EXISTS idx_pedidos_estado ON pedidos (estado);
CREATE INDEX IF NOT EXISTS idx_ingresos_pedido_id ON ingresos (pedido_id);
CREATE INDEX IF NOT EXISTS idx_ingresos_creado_en ON ingresos (creado_en);
CREATE INDEX IF NOT EXISTS idx_descuentos_activo ON descuentos (activo);
CREATE INDEX IF NOT EXISTS idx_actividad_creado_en ON actividad (creado_en DESC);

COMMIT;
