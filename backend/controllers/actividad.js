import { listarActividad as listarActividadService } from '../services/actividad.js';

const LIMITE_PREDETERMINADO = 5;
const LIMITE_MAXIMO = 50;

const errorLimite = () => ({
  error: {
    codigo: 'VALIDACION',
    mensaje: 'Hay campos con errores',
    detalles: [
      { campo: 'limite', mensaje: 'Debe ser un número entero entre 1 y 50' },
    ],
  },
});

const leerLimite = (valor) => {
  if (valor === undefined) return LIMITE_PREDETERMINADO;
  if (typeof valor !== 'string' || !/^[1-9]\d*$/.test(valor)) return null;

  const limite = Number(valor);
  return Number.isSafeInteger(limite) && limite <= LIMITE_MAXIMO ? limite : null;
};

export const listarActividad = async (req, res, next) => {
  const limite = leerLimite(req.query.limite);
  if (limite === null) return res.status(400).json(errorLimite());

  try {
    const data = await listarActividadService(limite);
    return res.status(200).json({ data });
  } catch (error) {
    return next(error);
  }
};
