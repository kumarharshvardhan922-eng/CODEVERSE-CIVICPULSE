(async function () {
  const user = await window.CivicAuth.initPage({ requireAuth: true });
  if (!user) return;

  const { el, clearNode, showAlert } = window.CivicUI;
  const { apiFetch, getApiBaseUrl } = window.CivicApi;
  const alertBox = document.getElementById('stakeholder-alert');
  const summaryBox = document.getElementById('analytics-summary');
  const chartBox = document.getElementById('category-chart');
  const csvBtn = document.getElementById('download-csv-btn');

  function renderSvgBarChart(items) {
    clearNode(chartBox);
    if (!items || items.length === 0) {
      chartBox.appendChild(el('p', { className: 'muted', text: 'No category data available for approved wards.' }));
      return;
    }

    const ns = 'http://www.w3.org/2000/svg';
    const maxCount = Math.max(...items.map((i) => i.count), 1);
    const width = 560;
    const barHeight = 28;
    const gap = 12;
    const height = items.length * (barHeight + gap) + 20;

    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('width', '100%');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Issues by category bar chart');

    const defs = document.createElementNS(ns, 'defs');
    const grad = document.createElementNS(ns, 'linearGradient');
    grad.setAttribute('id', 'sunset-bar-grad');
    grad.setAttribute('x1', '0%');
    grad.setAttribute('y1', '0%');
    grad.setAttribute('x2', '100%');
    grad.setAttribute('y2', '0%');
    const stop1 = document.createElementNS(ns, 'stop');
    stop1.setAttribute('offset', '0%');
    stop1.setAttribute('stop-color', '#F57C00');
    const stop2 = document.createElementNS(ns, 'stop');
    stop2.setAttribute('offset', '100%');
    stop2.setAttribute('stop-color', '#FFC107');
    grad.appendChild(stop1);
    grad.appendChild(stop2);
    defs.appendChild(grad);
    svg.appendChild(defs);

    items.forEach((item, idx) => {
      const y = idx * (barHeight + gap) + 10;
      const barWidth = Math.max(8, Math.round((item.count / maxCount) * 320));

      const label = document.createElementNS(ns, 'text');
      label.setAttribute('x', '0');
      label.setAttribute('y', String(y + 19));
      label.setAttribute('font-size', '13');
      label.setAttribute('fill', '#FFEBD4');
      label.textContent = item.category;

      const rect = document.createElementNS(ns, 'rect');
      rect.setAttribute('x', '130');
      rect.setAttribute('y', String(y));
      rect.setAttribute('width', String(barWidth));
      rect.setAttribute('height', String(barHeight));
      rect.setAttribute('rx', '6');
      rect.setAttribute('fill', 'url(#sunset-bar-grad)');

      const countText = document.createElementNS(ns, 'text');
      countText.setAttribute('x', String(142 + barWidth));
      countText.setAttribute('y', String(y + 19));
      countText.setAttribute('font-size', '13');
      countText.setAttribute('font-weight', '700');
      countText.setAttribute('fill', '#FCFCFA');
      countText.textContent = String(item.count);

      svg.appendChild(label);
      svg.appendChild(rect);
      svg.appendChild(countText);
    });

    chartBox.appendChild(el('h2', { text: 'Reports by Category' }));
    chartBox.appendChild(svg);
  }

  csvBtn.addEventListener('click', () => {
    window.open(`${getApiBaseUrl()}/stakeholder/analytics?format=csv`, '_blank', 'noopener');
  });

  try {
    const res = await apiFetch('/stakeholder/analytics');
    const data = res?.data;
    clearNode(summaryBox);
    summaryBox.appendChild(
      el('div', { className: 'card' }, [
        el('h3', { text: 'Open vs Resolved' }),
        el('p', {
          text: `Open: ${data.openVsResolved?.open ?? 0} · Resolved: ${data.openVsResolved?.resolved ?? 0}`,
        }),
      ])
    );
    summaryBox.appendChild(
      el('div', { className: 'card' }, [
        el('h3', { text: 'Average Resolution Time' }),
        el('p', {
          text:
            data.averageResolutionHours !== null
              ? `${data.averageResolutionHours} hours`
              : 'No resolved reports yet',
        }),
      ])
    );

    renderSvgBarChart(data.trendsByCategory || []);
  } catch (err) {
    showAlert(alertBox, err.message, 'error');
  }
})();
