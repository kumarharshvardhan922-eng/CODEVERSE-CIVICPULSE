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

  /**
   * Lightweight vanilla scroll-reveal observer + bouncy click micro-interaction.
   * Safe fallback: if IntersectionObserver is unavailable, elements remain visible.
   */
  function initMotionEffects() {
    document.addEventListener('pointerdown', (e) => {
      const btn = e.target.closest && e.target.closest('.btn');
      if (!btn || btn.disabled) return;
      btn.classList.add('is-bouncing');
      window.setTimeout(() => btn.classList.remove('is-bouncing'), 160);
    });

    if (typeof window.IntersectionObserver !== 'function') return;

    const prefersReduced =
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const io = new window.IntersectionObserver(
      (entries) => {
        let batchIdx = 0;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const target = entry.target;
          target.style.transitionDelay = `${Math.min(batchIdx * 45, 180)}ms`;
          target.classList.add('reveal-visible');
          target.classList.remove('reveal-ready');
          io.unobserve(target);
          batchIdx += 1;
        }
      },
      { threshold: 0.06, rootMargin: '0px 0px -20px 0px' }
    );

    const observeNode = (node) => {
      if (!(node instanceof window.HTMLElement)) return;
      if (node.dataset.revealObserved) return;
      node.dataset.revealObserved = '1';
      const rect = node.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.95) {
        node.classList.add('reveal-visible');
      } else {
        node.classList.add('reveal-ready');
        io.observe(node);
      }
    };

    const scanAll = (root = document) => {
      root.querySelectorAll('.card, .evidence-card').forEach(observeNode);
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => scanAll());
    } else {
      scanAll();
    }

    if (typeof window.MutationObserver === 'function' && document.body) {
      const mo = new window.MutationObserver((mutations) => {
        for (const m of mutations) {
          for (const added of m.addedNodes) {
            if (!(added instanceof window.HTMLElement)) continue;
            if (added.matches('.card, .evidence-card')) observeNode(added);
            scanAll(added);
          }
        }
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }
  }

  initMotionEffects();

  window.CivicUI = {
    el,
    clearNode,
    formatDate,
    credibilityBadge,
    statusBadge,
    showAlert,
  };
})();
