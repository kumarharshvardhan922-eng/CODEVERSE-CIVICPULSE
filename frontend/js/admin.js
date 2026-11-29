(async function () {
  const user = await window.CivicAuth.initPage({ requireAuth: true });
  if (!user) return;

  const { el, clearNode, showAlert } = window.CivicUI;
  const { apiFetch } = window.CivicApi;
  const alertBox = document.getElementById('admin-alert');
  const reqBox = document.getElementById('role-requests-list');
  const usersBox = document.getElementById('admin-users-list');

  async function loadRoleRequests() {
    clearNode(reqBox);
    try {
      const res = await apiFetch('/admin/role-requests');
      const items = res?.data || [];
      if (items.length === 0) {
        reqBox.appendChild(el('p', { className: 'muted', text: 'No role requests found.' }));
        return;
      }
      for (const r of items) {
        const card = el('div', { className: 'card' }, [
          el('strong', { text: `${r.user?.name || r.userId} -> ${r.requestedRole}` }),
          el('span', { className: 'badge badge-status', style: 'margin-left: 0.5rem;', text: r.status }),
          el('p', { className: 'muted', text: r.evidenceNote || '' }),
        ]);
        if (r.status === 'pending') {
          card.appendChild(
            el('div', { className: 'meta-row' }, [
              el('button', {
                type: 'button',
                className: 'btn btn-sm',
                text: 'Approve',
                onClick: async () => {
                  await apiFetch(`/admin/role-requests/${r.id}/approve`, {
                    method: 'POST',
                    body: {},
                  });
                  showAlert(alertBox, 'Role request approved.', 'success');
                  await Promise.all([loadRoleRequests(), loadUsers()]);
                },
              }),
              el('button', {
                type: 'button',
                className: 'btn btn-danger btn-sm',
                text: 'Reject',
                onClick: async () => {
                  await apiFetch(`/admin/role-requests/${r.id}/reject`, {
                    method: 'POST',
                    body: { reviewNote: 'Insufficient verification note' },
                  });
                  showAlert(alertBox, 'Role request rejected.', 'info');
                  await loadRoleRequests();
                },
              }),
            ])
          );
        }
        reqBox.appendChild(card);
      }
    } catch (err) {
      showAlert(alertBox, err.message, 'error');
    }
  }

  async function loadUsers() {
    clearNode(usersBox);
    try {
      const res = await apiFetch('/admin/users');
      const users = res?.data || [];
      const table = el('table');
      table.appendChild(
        el('thead', {}, [
          el('tr', {}, [
            el('th', { text: 'Name' }),
            el('th', { text: 'Email' }),
            el('th', { text: 'Role' }),
            el('th', { text: 'Status' }),
            el('th', { text: 'Action' }),
          ]),
        ])
      );
      const tbody = el('tbody');
      for (const u of users) {
        const nextStatus = u.approvalStatus === 'suspended' ? 'approved' : 'suspended';
        const btnLabel = u.approvalStatus === 'suspended' ? 'Reinstate' : 'Suspend';
        tbody.appendChild(
          el('tr', {}, [
            el('td', { text: u.name }),
            el('td', { text: u.email }),
            el('td', { text: `${u.role}${u.authorityLevel ? ` (${u.authorityLevel})` : ''}` }),
            el('td', { text: u.approvalStatus }),
            el('td', {}, [
              el('button', {
                type: 'button',
                className: 'btn btn-secondary btn-sm',
                text: btnLabel,
                onClick: async () => {
                  await apiFetch(`/admin/users/${u.id}`, {
                    method: 'PATCH',
                    body: { approvalStatus: nextStatus },
                  });
                  await loadUsers();
                },
              }),
            ]),
          ])
        );
      }
      table.appendChild(tbody);
      usersBox.appendChild(table);
    } catch (err) {
      showAlert(alertBox, err.message, 'error');
    }
  }

  await Promise.all([loadRoleRequests(), loadUsers()]);
})();
