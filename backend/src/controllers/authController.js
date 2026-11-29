const authService = require('../services/authService');
const { ACCESS_COOKIE_NAME } = require('../middleware/auth');
const { CSRF_COOKIE_NAME, generateCsrfToken } = require('../middleware/csrf');

function getCookieSettings() {
  const isProduction = process.env.NODE_ENV === 'production';
  const sameSite = isProduction ? 'none' : 'lax';
  return {
    access: {
      httpOnly: true,
      secure: isProduction,
      sameSite,
      path: '/',
      maxAge: 60 * 60 * 1000,
    },
    csrf: {
      httpOnly: false,
      secure: isProduction,
      sameSite,
      path: '/',
      maxAge: 60 * 60 * 1000,
    },
  };
}

function setSessionCookies(res, accessToken) {
  const csrfToken = generateCsrfToken();
  const settings = getCookieSettings();
  res.cookie(ACCESS_COOKIE_NAME, accessToken, settings.access);
  res.cookie(CSRF_COOKIE_NAME, csrfToken, settings.csrf);
  return csrfToken;
}

async function signup(req, res, next) {
  try {
    const result = await authService.signup(req.validated.body, req.ip);
    const csrfToken = setSessionCookies(res, result.accessToken);
    return res.status(201).json({
      data: {
        user: result.user,
        csrfToken,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function login(req, res, next) {
  try {
    const result = await authService.login(req.validated.body, req.ip);
    const csrfToken = setSessionCookies(res, result.accessToken);
    return res.status(200).json({
      data: {
        user: result.user,
        csrfToken,
      },
    });
  } catch (err) {
    return next(err);
  }
}

function logout(req, res) {
  const isProduction = process.env.NODE_ENV === 'production';
  const clearOpts = {
    path: '/',
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
  };
  res.clearCookie(ACCESS_COOKIE_NAME, { ...clearOpts, httpOnly: true });
  res.clearCookie(CSRF_COOKIE_NAME, { ...clearOpts, httpOnly: false });
  return res.status(200).json({ data: { loggedOut: true } });
}

async function me(req, res, next) {
  try {
    const user = await authService.getCurrentUser(req.user.id);
    let csrfToken = req.cookies && req.cookies[CSRF_COOKIE_NAME];
    if (!csrfToken) {
      csrfToken = generateCsrfToken();
      res.cookie(CSRF_COOKIE_NAME, csrfToken, getCookieSettings().csrf);
    }
    return res.status(200).json({
      data: {
        user,
        csrfToken,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function requestRole(req, res, next) {
  try {
    const created = await authService.requestRole(
      req.user.id,
      req.validated.body,
      req.ip
    );
    return res.status(201).json({ data: created });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  signup,
  login,
  logout,
  me,
  requestRole,
};
