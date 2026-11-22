import jwt from 'jsonwebtoken';
import { obtenerUsuario } from '../services/auth.js';

const responderNoAutenticado = (res) =>
  res.status(401).json({
    error: {
      codigo: 'NO_AUTENTICADO',
      mensaje: 'No se encontró una sesión activa',
    },
  });

const responderCuentaInactiva = (res) =>
  res.status(403).json({
    error: {
      codigo: 'CUENTA_INACTIVA',
      mensaje: 'La cuenta está inactiva',
    },
  });

const idDesdeToken = (sub) => {
  if (typeof sub === 'number') {
    return Number.isSafeInteger(sub) && sub > 0 ? sub : null;
  }
  if (typeof sub !== 'string' || !/^[1-9]\d*$/.test(sub)) return null;
  const id = Number(sub);
  return Number.isSafeInteger(id) ? id : null;
};

export const verificarToken = async (req, res, next) => {
  const token = req.cookies?.ferro_token;

  if (!token) return responderNoAutenticado(res);

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    return res.status(401).json({
      error: {
        codigo: 'NO_AUTENTICADO',
        mensaje: 'Token inválido o expirado',
      },
    });
  }

  const id = idDesdeToken(decoded && typeof decoded === 'object' ? decoded.sub : null);
  if (id === null) return responderNoAutenticado(res);

  let usuario;
  try {
    usuario = await obtenerUsuario(id);
  } catch (error) {
    return next(error);
  }

  if (!usuario) return responderNoAutenticado(res);
  if (!usuario.activo) return responderCuentaInactiva(res);

  req.usuario = usuario;
  return next();
};

export const requierePermiso = (...permisosRequeridos) => {
  if (permisosRequeridos.length === 0) {
    throw new TypeError('requierePermiso necesita al menos un permiso');
  }

  return (req, res, next) => {
    const permisosUsuario = req.usuario?.permisos;
    if (
      Array.isArray(permisosUsuario) &&
      permisosRequeridos.some((permiso) => permisosUsuario.includes(permiso))
    ) {
      return next();
    }

    return res.status(403).json({
      error: {
        codigo: 'SIN_PERMISO',
        mensaje: 'No tienes permiso para realizar esta acción',
      },
    });
  };
};