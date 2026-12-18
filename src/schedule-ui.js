import { escapeHtml, normalizeKey } from '../../../cfo-conselho/src/utils/text.js';
import { canRegister, loadSchedule, registerSchedule } from './schedule.js';
import { belongsToUser, resolvePageIdentity } from './forum-identity.js';

const tableNames = { classes: 'Aulas', evaluations: 'Avaliações' };
const formatDate = (date) => date ? date.split('-').reverse().join('/') : '—';
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const statusStyle = { realizado: 'approved', justificado: 'activity', 'não realizado': 'failed', 'nao realizado': 'failed' };

export function setupSchedule(openAudit) {
  const tables = document.querySelector('#schedule-tables');
  const message = document.querySelector('#schedule-status');
  const refresh = document.querySelector('#refresh-schedule');
  const dialog = document.querySelector('#schedule-dialog');
  const form = document.querySelector('#schedule-form');
  const title = document.querySelector('#schedule-dialog-title');
  const order = document.querySelector('#schedule-dialog-order');
  const evaluationField = document.querySelector('#evaluation-status-field');
  const evaluationStatus = document.querySelector('#evaluation-status');
  const reasonField = document.querySelector('#justification-field');
  const reasonInput = document.querySelector('#justification');
  const formStatus = document.querySelector('#schedule-form-status');
  const cancel = document.querySelector('#cancel-schedule-dialog');
  const submit = document.querySelector('#submit-schedule-dialog');
  const confirmed = new Map();
  let entries = {};
  let activeForm;
  let sending = false;
  let username;
  const identity = resolvePageIdentity(window.location.search).then((resolved) => {
    username = resolved.username;
  });

  const keyOf = (row) => `${row.kind}:${row.id}:${row.date}:${normalizeKey(row.nickname)}`;
  const describe = (row) => `${row.id} · ${row.nickname} · ${formatDate(row.date)}`;

  function render() {
    const currentDate = today();
    tables.innerHTML = Object.entries(tableNames).map(([kind, name]) => {
      const rows = entries[kind];
      return `<section class="class-card schedule-card">
        <header><h2 id="schedule-heading-${kind}">${name}</h2></header>
        ${!rows?.length ? `<p class="empty-state">${rows ? 'Nenhuma ordem encontrada.' : 'Não foi possível carregar esta escala.'}</p>` : `
          <div class="schedule-table-scroll" role="region" aria-labelledby="schedule-heading-${kind}" tabindex="0">
            <table aria-labelledby="schedule-heading-${kind}">
              <thead><tr><th scope="col">Ordem</th><th scope="col">Fiscalizador</th><th scope="col">Data</th><th scope="col">Prazo</th><th scope="col">Status</th><th scope="col">Ações</th></tr></thead>
              <tbody>${rows.map((row, index) => {
                const own = belongsToUser(row, username);
                const openable = kind === 'classes' ? Boolean(row.date) : canRegister(row);
                const rowClasses = [row.date === currentDate ? 'schedule-today' : '', own ? 'schedule-own' : ''].filter(Boolean).join(' ');
                return `<tr data-kind="${kind}" data-row="${index}" class="${rowClasses}"${openable ? ' data-openable' : ''}>
                  <th scope="row">${escapeHtml(row.id)}</th><td>${escapeHtml(row.nickname || '—')}${own ? '<span class="schedule-own-badge">Sua ordem</span>' : ''}</td>
                  <td>${formatDate(row.date)}</td><td>${formatDate(row.deadline)}</td>
                  <td><span class="lesson-status ${statusStyle[normalizeKey(row.status)] || 'schedule-pending'}">${escapeHtml(row.status || 'Pendente')}</span></td>
                  <td><div class="schedule-actions">
                    ${openable ? `<button type="button" class="history-button" data-action="open">${kind === 'classes' ? 'Fiscalizar' : 'Registrar fiscalização'}</button>` : ''}
                    ${kind === 'classes' && canRegister(row) ? '<button type="button" class="history-button" data-action="justify">Justificar</button>' : ''}
                  </div></td>
                </tr>`;
              }).join('')}</tbody>
            </table>
          </div>`}
      </section>`;
    }).join('');
  }

  async function reload() {
    refresh.disabled = true;
    tables.setAttribute('aria-busy', 'true');
    message.textContent = 'Carregando a escala…';
    try {
      const kinds = Object.keys(tableNames);
      const responses = await Promise.allSettled(kinds.map((kind) => loadSchedule(kind)));
      await identity;
      entries = Object.fromEntries(responses.map((response, index) => [kinds[index], response.status === 'fulfilled'
        ? response.value.map((row) => ({ ...row, status: confirmed.get(keyOf(row)) || row.status })) : entries[kinds[index]] ?? null]));
      render();
      message.textContent = responses.some((response) => response.status === 'rejected') ? 'Parte da escala não pôde ser atualizada. Tente novamente.' : '';
    } finally {
      refresh.disabled = false;
      tables.removeAttribute('aria-busy');
    }
  }

  function markRegistered(row, status) {
    row.status = status;
    const key = keyOf(row);
    confirmed.set(key, status);
    const current = entries[row.kind]?.find((entry) => keyOf(entry) === key);
    if (current) current.status = status;
    render();
    message.textContent = `${row.id}: ${status === 'Realizado' ? 'conclusão registrada' : 'justificativa registrada'}.`;
  }

  function updateForm() {
    const justifying = activeForm.justify || evaluationStatus.value === 'Justificado';
    reasonField.hidden = !justifying;
    reasonInput.disabled = !justifying || sending;
    submit.textContent = justifying ? 'Confirmar justificativa' : 'Registrar conclusão';
  }

  function openForm(row, justify) {
    if (!canRegister(row)) return;
    form.reset();
    activeForm = { row, justify };
    title.textContent = justify ? 'Justificar fiscalização' : 'Registrar fiscalização de avaliações';
    order.textContent = describe(row);
    evaluationField.hidden = justify;
    formStatus.textContent = '';
    updateForm();
    dialog.showModal();
    (justify ? reasonInput : evaluationStatus).focus();
  }

  tables.addEventListener('click', (event) => {
    const rowElement = event.target.closest('[data-row]');
    if (!rowElement || sending) return;
    const row = entries[rowElement.dataset.kind][Number(rowElement.dataset.row)];
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action === 'justify') openForm(row, true);
    else if (rowElement.hasAttribute('data-openable')) {
      if (row.kind === 'classes') openAudit(row);
      else openForm(row, false);
    }
  });

  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (event) => { if (sending) event.preventDefault(); });
  evaluationStatus.addEventListener('change', updateForm);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending || !activeForm) return;
    const { row, justify } = activeForm;
    const status = justify ? 'Justificado' : evaluationStatus.value;
    const reason = reasonInput.value;
    sending = true;
    [cancel, submit, reasonInput, evaluationStatus].forEach((control) => { control.disabled = true; });
    formStatus.textContent = 'Registrando…';
    try {
      await registerSchedule(row, status, reason);
      dialog.close();
      markRegistered(row, status);
      tables.querySelector(`[data-kind="${row.kind}"][data-row="${entries[row.kind].findIndex((entry) => keyOf(entry) === keyOf(row))}"]`)
        ?.closest('.schedule-table-scroll')?.focus();
    } catch (error) {
      formStatus.textContent = error.message || 'Não foi possível registrar. Tente novamente.';
    } finally {
      sending = false;
      [cancel, submit, evaluationStatus].forEach((control) => { control.disabled = false; });
      updateForm();
    }
  });
  refresh.addEventListener('click', reload);
  reload();
  return { markRegistered };
}
