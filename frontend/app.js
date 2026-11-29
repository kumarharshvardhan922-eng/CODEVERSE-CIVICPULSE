(async function () {
  const { el, clearNode, credibilityBadge, statusBadge, formatDate, showAlert } = window.CivicUI;
  const { apiFetch } = window.CivicApi;
  const t = window.CivicI18n.t;

  const state = {
    areaId: '',
    category: '',
    sort: 'latest',
    page: 1,
    limit: 10,
  };

  const areaSelect = document.getElementById('filter-area');
  const catSelect = document.getElementById('filter-category');
  const sortSelect = document.getElementById('filter-sort');
  const feedList = document.getElementById('feed-list');
  const feedAlert = document.getElementById('feed-alert');
  const prevBtn = document.getElementById('prev-page-btn');
  const nextBtn = document.getElementById('next-page-btn');
  const pageIndicator = document.getElementById('page-indicator');

  async function loadAreas() {
    try {
      const res = await apiFetch('/areas', { redirectOn401: false });
      const areas = res?.data || [];
      for (const a of areas) {
        areaSelect.appendChild(
          el('option', {
            value: a.id,
            text: `Ward ${a.wardNumber}: ${a.name} (${a.city})`,
          })
        );
      }
    } catch (_err) {
      // Non-fatal; feed still loads all areas
    }
  }

  function isPopularUnreviewed(report) {
    const cred = report.credibility?.state || 'UNREVIEWED';
    const supports = report.engagement?.supportCount || 0;
    return cred === 'UNREVIEWED' && (supports >= 5 || report.antiBrigading?.burstFlagged);
  }

  function renderReportCard(report) {
    const badges = [
      statusBadge(report.status),
      credibilityBadge(report.credibility?.state),
      el('span', { className: 'badge badge-unreviewed', text: report.category }),
    ];

    if (isPopularUnreviewed(report)) {
      badges.push(
        el('span', {
          className: 'badge badge-warning',
          'data-i18n': 'feed.popularUnreviewed',
          text: t('feed.popularUnreviewed'),
        })
      );
    }

    const areaText = report.area
      ? `Ward ${report.area.wardNumber} — ${report.area.name}`
      : 'Ward';
    const reporterText = report.createdBy?.displayName
      ? `Reported by ${report.createdBy.displayName}`
      : 'Community report';

    const countsRow = el('div', { className: 'meta-row muted' }, [
      el('span', { text: `${t('feed.supports')}: ${report.engagement?.supportCount ?? 0}` }),
      el('span', { text: `· ${t('feed.comments')}: ${report.engagement?.commentCount ?? 0}` }),
      el('span', { text: `· ${t('feed.shares')}: ${report.engagement?.shareCount ?? 0}` }),
      el('span', { text: `· ${areaText}` }),
      el('span', { text: `· ${reporterText}` }),
      el('span', { text: `· ${formatDate(report.createdAt)}` }),
    ]);

    return el('article', { className: 'card' }, [
      el('div', { className: 'meta-row' }, badges),
      el('h2', {}, [
        el('a', {
          href: `./pages/issue.html?id=${encodeURIComponent(report.id)}`,
          text: report.title,
        }),
      ]),
      el('p', { text: report.description }),
      countsRow,
      el('div', {}, [
        el('a', {
          href: `./pages/issue.html?id=${encodeURIComponent(report.id)}`,
          className: 'btn btn-secondary btn-sm',
          text: t('feed.viewIssue'),
        }),
      ]),
    ]);
  }

  async function loadFeed() {
    clearNode(feedAlert);
    clearNode(feedList);
    feedList.appendChild(el('div', { className: 'card muted', text: t('feed.loading') }));

    const params = new URLSearchParams({
      sort: state.sort,
      page: String(state.page),
      limit: String(state.limit),
    });
    if (state.areaId) params.set('areaId', state.areaId);
    if (state.category) params.set('category', state.category);

    try {
      const res = await apiFetch(`/reports?${params.toString()}`, {
        redirectOn401: false,
      });
      const items = res?.data || [];
      const pagination = res?.pagination || { page: 1, totalPages: 1, hasNextPage: false };

      clearNode(feedList);
      if (items.length === 0) {
        feedList.appendChild(el('div', { className: 'card muted', text: t('feed.empty') }));
      } else {
        for (const item of items) {
          feedList.appendChild(renderReportCard(item));
        }
      }

      pageIndicator.textContent = `Page ${pagination.page || state.page} / ${pagination.totalPages || 1}`;
      prevBtn.disabled = state.page <= 1;
      nextBtn.disabled = !pagination.hasNextPage;
    } catch (err) {
      clearNode(feedList);
      showAlert(feedAlert, err.message || t('feed.error'), 'error');
    }
  }

  areaSelect.addEventListener('change', () => {
    state.areaId = areaSelect.value;
    state.page = 1;
    loadFeed();
  });

  catSelect.addEventListener('change', () => {
    state.category = catSelect.value;
    state.page = 1;
    loadFeed();
  });

  sortSelect.addEventListener('change', () => {
    state.sort = sortSelect.value;
    state.page = 1;
    loadFeed();
  });

  prevBtn.addEventListener('click', () => {
    if (state.page > 1) {
      state.page -= 1;
      loadFeed();
    }
  });

  nextBtn.addEventListener('click', () => {
    state.page += 1;
    loadFeed();
  });

  document.addEventListener('civicpulse:langchange', () => {
    loadFeed();
  });

  await window.CivicAuth.initPage({ requireAuth: false });
  await loadAreas();
  await loadFeed();
})();
