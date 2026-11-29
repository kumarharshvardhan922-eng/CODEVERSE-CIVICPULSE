(async function () {
  await window.CivicAuth.initPage({ requireAuth: false });
  const { el, clearNode, showAlert } = window.CivicUI;
  const { apiFetch } = window.CivicApi;

  const areaSelect = document.getElementById('scorecard-area');
  const alertBox = document.getElementById('scorecard-alert');
  const metricsBox = document.getElementById('scorecard-metrics');
  const tableBox = document.getElementById('scorecard-table');

  async function loadScorecard(areaId) {
    if (!areaId) return;
    clearNode(alertBox);
    try {
      const res = await apiFetch(`/scorecard?areaId=${encodeURIComponent(areaId)}`, {
        redirectOn401: false,
      });
      const d = res.data;

      clearNode(metricsBox);
      const cards = [
        ['Total Reports', String(d.totalReports)],
        [
          'Median Time to Acknowledgement',
          d.medianTimeToAckHours !== null ? `${d.medianTimeToAckHours} hrs` : 'N/A',
        ],
        [
          'Median Time to Resolution',
          d.medianTimeToResolutionHours !== null
            ? `${d.medianTimeToResolutionHours} hrs`
            : 'N/A',
        ],
        ['Reopen Rate', `${(d.reopenRate * 100).toFixed(1)}%`],
        ['Never Acknowledged Share', `${(d.neverAcknowledgedShare * 100).toFixed(1)}%`],
        ['Citizen Confirmed Share', `${(d.citizenConfirmedShare * 100).toFixed(1)}%`],
      ];

      for (const [label, value] of cards) {
        metricsBox.appendChild(
          el('div', { className: 'card' }, [
            el('div', { className: 'muted', text: label }),
            el('div', { style: 'font-size: 1.35rem; font-weight: 800;', text: value }),
          ])
        );
      }

      clearNode(tableBox);
      const table = el('table');
      table.appendChild(
        el('thead', {}, [
          el('tr', {}, [el('th', { text: 'Status' }), el('th', { text: 'Count' })]),
        ])
      );
      const tbody = el('tbody');
      for (const [status, count] of Object.entries(d.countsByStatus || {})) {
        tbody.appendChild(
          el('tr', {}, [el('td', { text: status }), el('td', { text: String(count) })])
        );
      }
      table.appendChild(tbody);
      tableBox.appendChild(table);
    } catch (err) {
      showAlert(alertBox, err.message, 'error');
    }
  }

  try {
    const areasRes = await apiFetch('/areas', { redirectOn401: false });
    const areas = areasRes?.data || [];
    for (const a of areas) {
      areaSelect.appendChild(
        el('option', {
          value: a.id,
          text: `Ward ${a.wardNumber}: ${a.name} (${a.city})`,
        })
      );
    }
    if (areas.length > 0) {
      await loadScorecard(areas[0].id);
    }
  } catch (err) {
    showAlert(alertBox, err.message, 'error');
  }

  areaSelect.addEventListener('change', () => {
    loadScorecard(areaSelect.value);
  });
})();
