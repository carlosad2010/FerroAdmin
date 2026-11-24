import { obtenerResumen } from '../services/dashboard.js';

export const resumenDashboard = async (req, res, next) => {
  try {
    const data = await obtenerResumen();
    return res.status(200).json({ data });
  } catch (error) {
    return next(error);
  }
};