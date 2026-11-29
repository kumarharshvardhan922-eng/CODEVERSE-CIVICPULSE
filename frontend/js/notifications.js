(async function () {
  const user = await window.CivicAuth.initPage({ requireAuth: true });
  if (!user) return;

  const { el, clearNode, formatDate, showAlert } = window.CivicUI;
  const { apiFetch } = window.CivicApi;
  const alertBox = document.getElementById('notif-alert');
  const listBox = document.getElementById('notifications-list');

  async function loadNotifications() {
    clearNode(listBox);
    try {
      const res = await apiFetch('/notifications?limit=30');
      const items = res?.data || [];
      if (items.length === 0) {
        listBox.appendChild(el('p', { className: 'muted', text: 'No notifications yet.' }));
        return;
      }

      for (const n of items) {
        const card = el('div', { className: 'card' }, [
          el('div', { className: 'meta-row' }, [
            el('span', { className: 'badge badge-status', text: n.type }),
            el('span', { className: 'muted', text: formatDate(n.createdAt) }),
            n.isRead
              ? el('span', { className: 'muted', text: 'Read' })
              : el('span', { className: 'badge badge-warning', text: 'Unread' }),
          ]),
          el('strong', { text: n.title }),
          el('p', { text: n.message }),
        ]);

        const row = el('div', { className: 'meta-row' });
        if (n.reportId) {
          row.appendChild(
            el('a', {
              href: `./issue.html?id=${encodeURIComponent(n.reportId)}`,
              className: 'btn btn-secondary btn-sm',
              text: 'Open Issue',
            })
          );
        }
        if (!n.isRead) {
          row.appendChild(
            el('button', {
              type: 'button',
              className: 'btn btn-sm',
              text: 'Mark Read',
              onClick: async () => {
                await apiFetch(`/notifications/${n.id}/read`, { method: 'POST' });
                await window.CivicAuth.refreshUnreadNotifications(user);
                await loadNotifications();
              },
            })
          );
        }
        card.appendChild(row);
        listBox.appendChild(card);
      }
    } catch (err) {
      showAlert(alertBox, err.message, 'error');
    }
  }

  await loadNotifications();
})();
