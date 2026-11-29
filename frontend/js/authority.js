(async function () {
  const user = await window.CivicAuth.initPage({ requireAuth: true });
  if (!user) return;

  const { el, clearNode, statusBadge, credibilityBadge, showAlert } = window.CivicUI;
  const { apiFetch } = window.CivicApi;
  const alertBox = document.getElementById('authority-alert');
  const queueBox = document.getElementById('authority-queue');
  const modSection = document.getElementById('moderator-section');
  const modQueueBox = document.getElementById('moderator-queue');

  async function loadQueue() {
    clearNode(queueBox);
    queueBox.appendChild(el('p', { className: 'muted', text: 'Loading authority queue...' }));
    try {
      const res = await apiFetch('/authority/queue');
      const items = res?.data || [];
      clearNode(queueBox);
      if (items.length === 0) {
        queueBox.appendChild(el('p', { className: 'muted', text: 'No open issues in your assigned scope.' }));
        return;
      }

      for (const rep of items) {
        const card = el('article', { className: 'card' });
        const badges = el('div', { className: 'meta-row' }, [
          statusBadge(rep.status),
          credibilityBadge(rep.credibility?.state),
          el('span', { className: 'badge badge-unreviewed', text: rep.category }),
          rep.sla?.needsAcknowledgement
            ? el('span', { className: 'badge badge-warning', text: 'Needs Acknowledgement' })
            : null,
        ]);

        const slaText = `Age: ${rep.sla?.ageHours ?? 0}h · Severity: ${rep.sla?.severity ?? 2} · Escalations: ${(rep.sla?.escalationsSent || []).join(', ') || 'None'}`;
        card.appendChild(badges);
        card.appendChild(el('h2', {}, [
          el('a', { href: `./issue.html?id=${encodeURIComponent(rep.id)}`, text: rep.title }),
        ]));
        card.appendChild(el('p', { text: rep.description }));
        card.appendChild(el('p', { className: 'muted', text: slaText }));

        const actions = el('div', { className: 'meta-row' });
        if (['REPORTED', 'VALIDATED', 'REOPENED'].includes(rep.status)) {
          actions.appendChild(
            el('button', {
              type: 'button',
              className: 'btn btn-sm',
              text: 'Acknowledge',
              onClick: async () => {
                try {
                  await apiFetch(`/reports/${rep.id}/acknowledge`, {
                    method: 'POST',
                    body: { reason: 'Acknowledged by ward authority' },
                  });
                  showAlert(alertBox, 'Issue acknowledged.', 'success');
                  await loadQueue();
                } catch (err) {
                  showAlert(alertBox, err.message, 'error');
                }
              },
            })
          );
        }

        if (['ACKNOWLEDGED', 'DISPUTED', 'REOPENED'].includes(rep.status)) {
          actions.appendChild(
            el('button', {
              type: 'button',
              className: 'btn btn-secondary btn-sm',
              text: 'Mark In Progress',
              onClick: async () => {
                try {
                  await apiFetch(`/reports/${rep.id}/official-update`, {
                    method: 'POST',
                    body: { status: 'IN_PROGRESS', note: 'Work crew assigned and started.' },
                  });
                  showAlert(alertBox, 'Updated to IN_PROGRESS.', 'success');
                  await loadQueue();
                } catch (err) {
                  showAlert(alertBox, err.message, 'error');
                }
              },
            })
          );
        }

        if (rep.status === 'IN_PROGRESS') {
          const afterInput = el('input', {
            type: 'file',
            accept: 'image/jpeg,image/png,image/webp',
            'aria-label': 'After evidence photo',
          });
          const noteInput = el('input', {
            type: 'text',
            placeholder: 'Completion note (min 10 chars)',
            'aria-label': 'Completion note',
          });
          const proposeBtn = el('button', {
            type: 'button',
            className: 'btn btn-sm',
            text: 'Upload After-Evidence & Propose Closure',
            onClick: async () => {
              try {
                const file = afterInput.files[0];
                if (file) {
                  const fd = new FormData();
                  fd.append('evidenceType', 'AFTER');
                  fd.append('file', file);
                  await apiFetch(`/reports/${rep.id}/evidence`, { method: 'POST', body: fd });
                }
                await apiFetch(`/reports/${rep.id}/resolve`, {
                  method: 'POST',
                  body: {
                    completionNote:
                      noteInput.value.trim() || 'Repair work completed and verified on site.',
                  },
                });
                showAlert(alertBox, 'Closure proposed for citizen confirmation.', 'success');
                await loadQueue();
              } catch (err) {
                showAlert(alertBox, err.message, 'error');
              }
            },
          });
          card.appendChild(actions);
          card.appendChild(
            el('div', { className: 'grid-2', style: 'margin-top: 0.6rem;' }, [
              afterInput,
              noteInput,
              proposeBtn,
            ])
          );
        } else {
          card.appendChild(actions);
        }

        queueBox.appendChild(card);
      }
    } catch (err) {
      clearNode(queueBox);
      showAlert(alertBox, err.message, 'error');
    }
  }

  async function loadModeratorQueue() {
    if (user.authorityLevel !== 'moderator') return;
    modSection.classList.remove('hidden');
    clearNode(modQueueBox);
    try {
      const res = await apiFetch('/moderation/queue');
      const flagged = res?.data?.flaggedItems || [];
      const stale = res?.data?.stalePendingConfirmations || [];

      if (flagged.length === 0 && stale.length === 0) {
        modQueueBox.appendChild(el('p', { className: 'muted', text: 'Moderation queue is clear.' }));
        return;
      }

      for (const f of flagged) {
        const row = el('div', { className: 'card' }, [
          el('strong', { text: `${f.reportTitle || f.reportId} ` }),
          el('span', { className: 'badge badge-disputed', text: f.reason }),
          el('p', { className: 'muted', text: f.details || '' }),
          el('div', { className: 'meta-row' }, [
            el('button', {
              type: 'button',
              className: 'btn btn-secondary btn-sm',
              text: 'Dismiss Flag',
              onClick: async () => {
                await apiFetch(`/moderation/${f.reportId}/decision`, {
                  method: 'POST',
                  body: { decision: 'dismiss', reason: 'Dismissed after review' },
                });
                await loadModeratorQueue();
              },
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-warn btn-sm',
              text: 'Set Under Review',
              onClick: async () => {
                await apiFetch(`/moderation/${f.reportId}/decision`, {
                  method: 'POST',
                  body: { decision: 'set_under_review', reason: 'Escalated for investigation' },
                });
                await loadModeratorQueue();
              },
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-danger btn-sm',
              text: 'Remove Content',
              onClick: async () => {
                await apiFetch(`/moderation/${f.reportId}/decision`, {
                  method: 'POST',
                  body: { decision: 'remove_content', reason: 'Policy violation confirmed' },
                });
                await loadModeratorQueue();
              },
            }),
          ]),
        ]);
        modQueueBox.appendChild(row);
      }

      for (const s of stale) {
        modQueueBox.appendChild(
          el('div', { className: 'card' }, [
            el('span', { className: 'badge badge-warning', text: '14d Stale Pending Confirmation' }),
            el('span', { text: ` ${s.title}` }),
          ])
        );
      }
    } catch (err) {
      showAlert(alertBox, err.message, 'error');
    }
  }

  await loadQueue();
  await loadModeratorQueue();
})();
