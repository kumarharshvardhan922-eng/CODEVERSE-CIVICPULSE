(function () {
  let inMemoryCsrfToken = null;

  function getApiBaseUrl() {
    const cfg = window.CIVICPULSE_CONFIG;
    if (!cfg || !cfg.API_BASE_URL) {
      throw new Error('CIVICPULSE_CONFIG.API_BASE_URL is not configured');
    }
    return cfg.API_BASE_URL.replace(/\/+$/, '');
  }

  function getBackendOrigin() {
    return getApiBaseUrl().replace(/\/api\/v1$/, '');
  }

  function resolveMediaUrl(relativePath) {
    if (!relativePath) return '';
    if (/^https?:\/\//i.test(relativePath)) return relativePath;
    return `${getBackendOrigin()}${relativePath}`;
  }

  function readCookie(name) {
    const match = document.cookie
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith(`${name}=`));
    return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
  }

  function setCsrfToken(token) {
    if (token) {
      inMemoryCsrfToken = token;
    }
  }

  function clearCsrfToken() {
    inMemoryCsrfToken = null;
  }

  function getLoginPath() {
    return window.location.pathname.includes('/pages/')
      ? './login.html'
      : './pages/login.html';
  }

  async function apiFetch(path, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const isStateChanging = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
    const redirectOn401 = options.redirectOn401 !== false;
    const isFormData = options.body instanceof FormData;

    const headers = Object.assign({}, options.headers || {});
    if (!isFormData && options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    if (isStateChanging) {
      const token = inMemoryCsrfToken || readCookie('cp_csrf');
      if (token) {
        headers['X-CSRF-Token'] = token;
      }
    }

    let response;
    try {
      response = await fetch(`${getApiBaseUrl()}${path}`, {
        method,
        credentials: 'include',
        headers,
        body:
          isFormData || typeof options.body === 'string' || !options.body
            ? options.body
            : JSON.stringify(options.body),
      });
    } catch (_networkErr) {
      const err = new Error('Network error: unable to reach the CivicPulse server.');
      err.status = 0;
      err.code = 'NETWORK_ERROR';
      throw err;
    }

    const contentType = response.headers.get('content-type') || '';
    const payload = contentType.includes('application/json')
      ? await response.json()
      : null;

    if (payload && payload.data && payload.data.csrfToken) {
      setCsrfToken(payload.data.csrfToken);
    }

    if (!response.ok) {
      if (response.status === 401 && redirectOn401) {
        window.location.href = getLoginPath();
      }
      let message =
        (payload && payload.error && payload.error.message) ||
        `Request failed (${response.status})`;
      if (response.status === 403 && !payload?.error?.message) {
        message = 'You do not have permission to perform this action.';
      } else if (response.status === 429) {
        message = payload?.error?.message || 'Too many requests. Please slow down.';
      }
      const err = new Error(message);
      err.status = response.status;
      err.code = payload?.error?.code || 'HTTP_ERROR';
      err.details = payload?.error?.details || null;
      throw err;
    }

    return payload;
  }

  window.CivicApi = {
    apiFetch,
    setCsrfToken,
    clearCsrfToken,
    resolveMediaUrl,
    getApiBaseUrl,
  };
})();
