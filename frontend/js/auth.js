(function () {
  let cachedUser = null;

  function pageHref(name) {
    const inPages = window.location.pathname.includes('/pages/');
    if (name === 'index') {
      return inPages ? '../index.html' : './index.html';
    }
    return inPages ? `./${name}.html` : `./pages/${name}.html`;
  }

  async function loadCurrentUser() {
    try {
      const res = await window.CivicApi.apiFetch('/auth/me', {
        redirectOn401: false,
      });
      cachedUser = res?.data?.user || null;
    } catch (_err) {
      cachedUser = null;
    }
    return cachedUser;
  }

  function renderNavbar(user) {
    const header = document.getElementById('site-navbar');
    if (!header) return;
    const { el, clearNode } = window.CivicUI;
    const t = window.CivicI18n.t;

    clearNode(header);
    const links = el('nav', { className: 'nav-links', 'aria-label': 'Main navigation' });

    links.appendChild(el('a', { href: pageHref('index'), 'data-i18n': 'nav.feed', text: t('nav.feed') }));
    links.appendChild(el('a', { href: pageHref('scorecard'), 'data-i18n': 'nav.scorecard', text: t('nav.scorecard') }));

    if (user) {
      links.appendChild(
        el('a', {
          href: pageHref('report-new'),
          'data-i18n': 'nav.reportNew',
          text: t('nav.reportNew'),
        })
      );
      links.appendChild(
        el('a', {
          href: pageHref('profile'),
          'data-i18n': 'nav.profile',
          text: t('nav.profile'),
        })
      );

      // Cosmetic role-aware navigation only; the server enforces every access rule.
      if (user.role === 'authority' && user.authorityLevel !== 'admin') {
        links.appendChild(
          el('a', {
            href: pageHref('authority'),
            'data-i18n': 'nav.authority',
            text: t('nav.authority'),
          })
        );
      }
      if (user.role === 'stakeholder') {
        links.appendChild(
          el('a', {
            href: pageHref('stakeholder'),
            'data-i18n': 'nav.stakeholder',
            text: t('nav.stakeholder'),
          })
        );
      }
      if (user.role === 'authority' && user.authorityLevel === 'admin') {
        links.appendChild(
          el('a', {
            href: pageHref('admin'),
            'data-i18n': 'nav.admin',
            text: t('nav.admin'),
          })
        );
      }

      const bellLink = el(
        'a',
        { href: pageHref('notifications'), id: 'nav-notifications-link' },
        [
          el('span', { 'data-i18n': 'nav.notifications', text: t('nav.notifications') }),
          el('span', {
            id: 'nav-unread-count',
            className: 'bell-badge hidden',
            text: '0',
          }),
        ]
      );
      links.appendChild(bellLink);

      links.appendChild(
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          'data-i18n': 'nav.logout',
          text: t('nav.logout'),
          onClick: async () => {
            try {
              await window.CivicApi.apiFetch('/auth/logout', {
                method: 'POST',
                redirectOn401: false,
              });
            } finally {
              window.CivicApi.clearCsrfToken();
              cachedUser = null;
              window.location.href = pageHref('index');
            }
          },
        })
      );
    } else {
      links.appendChild(
        el('a', { href: pageHref('login'), 'data-i18n': 'nav.login', text: t('nav.login') })
      );
      links.appendChild(
        el('a', {
          href: pageHref('signup'),
          className: 'btn btn-sm',
          'data-i18n': 'nav.signup',
          text: t('nav.signup'),
        })
      );
    }

    const langBtn = el('button', {
      type: 'button',
      id: 'lang-toggle-btn',
      className: 'btn btn-secondary btn-sm',
      text: window.CivicI18n.getLang() === 'hi' ? 'EN' : 'हिन्दी',
      onClick: async () => {
        const next = window.CivicI18n.getLang() === 'hi' ? 'en' : 'hi';
        await window.CivicI18n.loadLanguage(next);
        renderNavbar(cachedUser);
        document.dispatchEvent(new CustomEvent('civicpulse:langchange'));
      },
    });
    links.appendChild(langBtn);

    const inner = el('div', { className: 'navbar-inner' }, [
      el('a', { href: pageHref('index'), className: 'brand' }, [
        el('span', { className: 'brand-dot', 'aria-hidden': 'true' }),
        el('span', { 'data-i18n': 'appName', text: t('appName') }),
      ]),
      links,
    ]);
    header.appendChild(inner);
  }

  async function refreshUnreadNotifications(user) {
    if (!user) return;
    const badge = document.getElementById('nav-unread-count');
    if (!badge) return;
    try {
      const res = await window.CivicApi.apiFetch('/notifications?unreadOnly=true&limit=1', {
        redirectOn401: false,
      });
      const unread = res?.meta?.unreadCount ?? 0;
      if (unread > 0) {
        badge.textContent = String(unread);
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }
    } catch (_err) {
      // Notifications endpoint is introduced in Phase 8; ignore cleanly if unavailable.
    }
  }

  async function initPage({ requireAuth = false } = {}) {
    await window.CivicI18n.loadLanguage(window.CivicI18n.getLang());
    const user = await loadCurrentUser();
    if (requireAuth && !user) {
      window.location.href = pageHref('login');
      return null;
    }
    renderNavbar(user);
    await refreshUnreadNotifications(user);
    return user;
  }

  window.CivicAuth = {
    initPage,
    getUser: () => cachedUser,
    pageHref,
    refreshUnreadNotifications,
  };
})();
