import { waitUntil } from '@vercel/functions';
import { verificarCaptcha } from '../services/captcha.js';
import { segundosDeBloqueo, registrarFallo, limpiarFallos } from '../services/intentosLogin.js';
import { enviarCorreoBienvenida, enviarSolicitudAdministrador } from '../services/correo.js';
import {
  registrarUsuario as registrarUsuarioService,
  loginUsuario as loginUsuarioService,
  listarCorreosAdministradores
} from '../services/auth.js';

export const registrarUsuario = async (req, res) => {
  try {
    const { nombre, email, password, esEmpleado, captchaId, captchaRespuesta } = req.body;

    // Validación en el servidor (contrato §5.2 y §5.3)
    const mensajeValidacion = (() => {
      if (typeof nombre !== 'string' || nombre.trim().length < 2 || nombre.trim().length > 100) {
        return 'El nombre debe tener entre 2 y 100 caracteres.';
      }
      if (typeof email !== 'string' || email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        return 'Escribe un correo válido.';
      }
      if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
        return 'La clave debe tener entre 8 y 72 caracteres.';
      }
      if (typeof esEmpleado !== 'boolean') {
        return 'Indica si eres empleado (esEmpleado: true o false).';
      }
      return null;
    })();

    if (mensajeValidacion) {
      return res.status(400).json({
        error: { codigo: 'VALIDACION', mensaje: mensajeValidacion }
      });
    }

    // El CAPTCHA se verifica antes de crear la cuenta
    if (!(await verificarCaptcha(captchaId, captchaRespuesta))) {
      return res.status(400).json({
        error: {
          codigo: 'CAPTCHA_INVALIDO',
          mensaje: 'La verificación es incorrecta o venció. Resuelve el nuevo reto.'
        }
      });
    }

    const nuevoUsuario = await registrarUsuarioService({ nombre, email, password, esEmpleado });

    // El correo no debe hacer fallar el registro.
    // waitUntil (Vercel): mantiene viva la función hasta que el correo salga.
    waitUntil(
      enviarCorreoBienvenida({ nombre, email })
        .catch((error) => console.error('No se pudo enviar el correo de bienvenida:', error.code, error.message || error))
    );

    // Si pidió ser Administrador, se avisa a los administradores activos.
    if (nuevoUsuario.solicitudAdmin === 'pendiente') {
      waitUntil(
        listarCorreosAdministradores()
          .then((para) =>
            para.length
              ? enviarSolicitudAdministrador({ para, nombre: nombre.trim(), email: email.trim() })
              : null
          )
          .catch((error) => console.error('No se pudo avisar a los administradores:', error.code, error.message || error))
      );
    }

    return res.status(201).json({ data: nuevoUsuario });

  } catch (error) {
    // Correo duplicado: lo detecta el servicio (codigo CONFLICTO) o,
    // si dos registros llegan a la vez, el índice único de PostgreSQL (23505)
    if (error.codigo === 'CONFLICTO' || error.code === '23505') {
      return res.status(409).json({
        error: {
          codigo: 'CONFLICTO',
          mensaje: 'El correo electrónico ya se encuentra registrado'
        }
      });
    }

    console.error('Error en registro:', error);
    return res.status(500).json({
      error: {
        codigo: 'ERROR_INTERNO',
        mensaje: 'Error interno al registrar el usuario'
      }
    });
  }
};

// En Vercel la IP real llega en x-forwarded-for (la primera de la lista); en local, req.ip.
const obtenerIp = (req) =>
  String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip;

export const loginUsuario = async (req, res) => {
  try {
    const { email, password, captchaId, captchaRespuesta } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        error: {
          codigo: 'VALIDACION',
          mensaje: 'Correo y contraseña son obligatorios'
        }
      });
    }

    // Limite de intentos (T64): si ya fallo demasiado, no se gasta ni el CAPTCHA.
    const ip = obtenerIp(req);
    const espera = await segundosDeBloqueo(email, ip);
    if (espera > 0) {
      res.set('Retry-After', String(espera));
      return res.status(429).json({
        error: {
          codigo: 'DEMASIADOS_INTENTOS',
          mensaje: `Demasiados intentos fallidos. Intenta de nuevo en ${Math.ceil(espera / 60)} minuto(s).`
        }
      });
    }

    // El CAPTCHA se verifica antes de revisar las credenciales
    if (!(await verificarCaptcha(captchaId, captchaRespuesta))) {
      return res.status(400).json({
        error: {
          codigo: 'CAPTCHA_INVALIDO',
          mensaje: 'La verificación es incorrecta o venció. Resuelve el nuevo reto.'
        }
      });
    }

    const resultado = await loginUsuarioService({ email, password });

    if (!resultado) {
      // Contrato §3.3: mismo mensaje genérico por seguridad
      return res.status(401).json({
        error: {
          codigo: 'CREDENCIALES_INVALIDAS',
          mensaje: 'Correo o clave incorrectos'
        }
      });
    }

    const { usuario, token } = resultado;
    await limpiarFallos(email, ip);

    // Configurar la cookie HttpOnly según el contrato (§4.1)
    const isProduction = process.env.NODE_ENV === 'production';
    res.cookie('ferro_token', token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: isProduction,
      path: '/',
      maxAge: 8 * 60 * 60 * 1000 // 8 horas en milisegundos
    });

    return res.status(200).json({
      data: usuario
    });

  } catch (error) {
    // El servicio lanza este código si el correo no existe o la clave no coincide
    if (error.codigo === 'CREDENCIALES_INVALIDAS') {
      await registrarFallo(req.body.email, obtenerIp(req))
        .catch((e) => console.error('No se pudo registrar el intento fallido:', e.message));
      return res.status(401).json({
        error: {
          codigo: 'CREDENCIALES_INVALIDAS',
          mensaje: 'Correo o clave incorrectos'
        }
      });
    }

    if (error.codigo === 'CUENTA_INACTIVA') {
      return res.status(403).json({
        error: {
          codigo: 'CUENTA_INACTIVA',
          mensaje: 'La cuenta está inactiva',
        },
      });
    }

    console.error('Error en login:', error);
    return res.status(500).json({
      error: {
        codigo: 'ERROR_INTERNO',
        mensaje: 'Error interno al iniciar sesión'
      }
    });
  }
};

export const logoutUsuario = (req, res) => {
  // Borrar cookie limpiando su tiempo de vida (§5.3)
  res.cookie('ferro_token', '', {
    httpOnly: true,
    path: '/',
    maxAge: 0
  });
  return res.sendStatus(204);
};

export const obtenerMe = (req, res) =>
  res.status(200).json({ data: req.usuario });