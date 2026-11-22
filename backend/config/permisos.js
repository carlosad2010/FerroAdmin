const PERMISOS_ADMINISTRADOR = Object.freeze([
  'dashboard:ver',
  'ventas:ver_todas',
  'ventas:crear',
  'ventas:descuento_libre',
  'ventas:anular',
  'productos:ver',
  'productos:editar',
  'stock:ajustar',
  'productos:precio',
  'productos:eliminar',
  'pedidos:editar',
  'pedidos:enviar',
  'pedidos:cancelar',
  'ingresos:ver',
  'ingresos:crear',
  'ingresos:anular',
  'proveedores:ver',
  'proveedores:editar',
  'clientes:editar',
  'clientes:inactivar',
  'usuarios:gestionar',
  'descuentos:gestionar',
]);

const PERMISOS_EMPLEADO = Object.freeze([
  'dashboard:ver',
  'ventas:crear',
  'productos:ver',
  'productos:editar',
  'stock:ajustar',
  'pedidos:editar',
  'ingresos:ver',
  'ingresos:crear',
  'proveedores:ver',
  'clientes:editar',
]);

export const permisosPorRol = Object.freeze({
  administrador: PERMISOS_ADMINISTRADOR,
  empleado: PERMISOS_EMPLEADO,
});

export const obtenerPermisos = (rol) =>
  Object.hasOwn(permisosPorRol, rol) ? [...permisosPorRol[rol]] : [];
