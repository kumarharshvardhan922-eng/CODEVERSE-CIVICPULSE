(function () {
  /**
   * Safe DOM element builder. Assigns text strictly via textContent so
   * untrusted strings (e.g. <script> in comments) are never parsed as HTML.
   */
  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'className') {
        node.className = value;
      } else if (key === 'text') {
        node.textContent = String(value);
      } else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else {
        node.setAttribute(key, String(value));
      }
    }
    const list = Array.isArray(children) ? children : [children];
    for (const child of list) {
      if (child === null || child === undefined) continue;
      if (typeof child === 'string' || typeof child === 'number') {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    }
    return node;
  }

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString();
  }

  function credibilityBadge(state) {
    const normalized = state || 'UNREVIEWED';
    const clsMap = {
      UNREVIEWED: 'badge badge-unreviewed',
      SUPPORTED: 'badge badge-supported',
      DISPUTED: 'badge badge-disputed',
    };
    const label = window.CivicI18n
      ? window.CivicI18n.t(`credibility.${normalized}`)
      : normalized;
    return el('span', {
      className: clsMap[normalized] || 'badge badge-unreviewed',
      text: label === `credibility.${normalized}` ? normalized : label,
    });
  }

  function statusBadge(status) {
    return el('span', {
      className: 'badge badge-status',
      text: status || 'REPORTED',
    });
  }

  function showAlert(container, message, type = 'info') {
    clearNode(container);
    if (!message) return;
    container.appendChild(
      el('div', { className: `alert alert-${type}`, role: 'alert', text: message })
    );
  }

  window.CivicUI = {
    el,
    clearNode,
    formatDate,
    credibilityBadge,
    statusBadge,
    showAlert,
  };
})();
