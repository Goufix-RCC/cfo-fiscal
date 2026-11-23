import { AUDITED_HISTORY_MARKER, buildChecklist, buildHistory, dayBounds, formatRecordDate, getStudentKey, MODULES } from './audit.js';
import { parseGratifications } from './parsers/gratifications.js';
import { escapeHtml } from './utils/text.js';
import { canRegister, isChecklistComplete, registerSchedule } from './schedule.js';
import { setupSchedule } from './schedule-ui.js';

const form = document.querySelector('#search-form');
const dateInput = document.querySelector('#date-input');
const gratificationsInput = document.querySelector('#gratifications-input');
const gratificationsNotice = document.querySelector('#gratifications-notice');
const gratificationsStatus = document.querySelector('#gratifications-status');
const resultStatus = document.querySelector('#result-status');
const results = document.querySelector('#results');
const themeToggle = document.querySelector('#theme-toggle');
const historyDialog = document.querySelector('#history-dialog');
const historyContent = document.querySelector('#history-content');
const historyStatus = document.querySelector('#history-status');
const historyButtons = [...historyDialog.querySelectorAll('[data-history-view]')];
const issueDialog = document.querySelector('#audit-issue-dialog');
const issueReference = document.querySelector('#audit-issue-reference');
const scheduleView = document.querySelector('#schedule-view');
const auditView = document.querySelector('#audit-view');
const auditOrder = document.querySelector('#audit-order');
const backToSchedule = document.querySelector('#back-to-schedule');
const completionPanel = document.querySelector('#completion-panel');
const completionStatus = document.querySelector('#completion-status');
const completionButton = document.querySelector('#register-completion');
let dayResults;
let openHistory;
let historyView = 'subjects';
let selectedOrder;
let auditLoaded = false;
let submittingCompletion = false;

const brandImage = new Image();
brandImage.addEventListener('load', () => { document.querySelector('.brand-mark').src = brandImage.src; }, { once: true });
brandImage.src = 'https://i.imgur.com/7Q1KoaM.png';

const stateLabel = { review: 'Atenção', manual: 'Conferência manual' };

function applyTheme(isDark) {
  document.body.classList.toggle('theme-dark', isDark);
  themeToggle.setAttribute('aria-pressed', String(isDark));
  themeToggle.setAttribute('aria-label', isDark ? 'Ativar tema claro' : 'Ativar tema escuro');
  themeToggle.querySelector('span').textContent = isDark ? '☀' : '☾';
}

function setStatus(message, error = false) {
  resultStatus.textContent = message;
  resultStatus.classList.toggle('error', error);
}

function renderMessage(message) {
  const paragraph = document.createElement('p');
  paragraph.className = 'empty-state';
  paragraph.textContent = message;
  results.replaceChildren(paragraph);
}

function renderChecklistSection(index, title, items) {
  if (!items.length) return '';
  return `
    <h4 class="fiscal-section-title">${title}</h4>
    <ul class="class-list">
      ${items.map(([key, label, item]) => `
        <li class="fiscal-item">
          <label><input type="checkbox" aria-describedby="class-${index}-${key}"${item.state === 'confirmed' ? ' checked' : ''} /> ${label}</label>
          ${item.state === 'confirmed' ? '' : `<span class="fiscal-tag ${item.state}">${stateLabel[item.state]}</span>`}
          <p id="class-${index}-${key}">${escapeHtml(item.detail)}</p>
          ${item.link ? `<a href="${item.link}" target="_blank" rel="noopener noreferrer">Abrir Central de Atividades</a>` : ''}
        </li>`).join('')}
    </ul>`;
}

function renderRecords(records, histories, gratifications) {
  dayResults = { records, histories, fullHistories: new Map() };
  results.innerHTML = records.map((record, index) => {
    const checklist = buildChecklist(record, histories.get(getStudentKey(record)), gratifications)
      .filter(([, , item]) => item.state !== 'na');
    const pending = checklist.filter(([, , item]) => item.state !== 'confirmed');
    const confirmed = checklist.filter(([, , item]) => item.state === 'confirmed');
    return `
      <article class="class-card" aria-labelledby="class-${index}">
        <header>
          <h3 id="class-${index}">${escapeHtml(record.class || 'Matéria não informada')}</h3>
          <span class="class-count fiscal-count" aria-live="polite">${confirmed.length}/${checklist.length} conferidos</span>
        </header>
        <div class="fiscal-meta">
          <time>${escapeHtml(formatRecordDate(record))}</time>
          <p>Aluno: <strong>${escapeHtml(record.student || 'Não informado')}</strong> · Professor: <strong>${escapeHtml(record.professor || 'Não informado')}</strong></p>
          <p>${escapeHtml(record.type || 'Tipo não informado')} · ${escapeHtml(record.status || 'Resultado não informado')}</p>
          <div class="fiscal-meta-actions">
            <button type="button" class="history-button" data-history-index="${index}" aria-haspopup="dialog">Ver histórico do aluno</button>
            <button type="button" class="history-button audit-issue-button" data-issue-index="${index}" aria-haspopup="dialog">Encontrei um erro</button>
          </div>
        </div>
        ${renderChecklistSection(index, 'Para conferir', pending)}
        ${renderChecklistSection(index, 'Confirmados na base', confirmed)}
      </article>`;
  }).join('');
}

function renderHistoryEntry(item, showSubject) {
  const { record, title, result, activity, notes, marker } = item;
  const isAudited = marker === AUDITED_HISTORY_MARKER;
  const isDisputed = marker === 'Aplicação a conferir';
  const emphasis = isAudited ? ' history-audited' : isDisputed ? ' history-disputed' : '';
  return `<li class="${result}${emphasis}"${isAudited ? ' aria-current="true"' : ''}>
    ${isAudited ? `<span class="history-marker history-marker-badge">${escapeHtml(marker)}</span>` : ''}
    <div class="lesson-meta">
      <time>${escapeHtml(formatRecordDate(record))}</time>
      <span class="lesson-badges">
        <strong class="lesson-type ${activity ? 'activity' : 'class'}">${escapeHtml(record.type || (activity ? 'Atividade' : 'Tipo não informado'))}</strong>
        <strong class="lesson-status ${result}">${escapeHtml(record.status || 'Resultado não informado')}</strong>
      </span>
    </div>
    ${showSubject ? `<strong>${escapeHtml(title)}</strong>` : ''}
    <span>Professor: <strong>${escapeHtml(record.professor || 'Não informado')}</strong></span>
    ${marker && !emphasis ? `<span class="history-marker">${escapeHtml(marker)}</span>` : ''}
    ${notes ? `<p class="history-notes">${escapeHtml(notes)}</p>` : ''}
    ${isDisputed ? `<p class="history-disputed-note"><strong>${escapeHtml(marker)}</strong> Confira se esta aula foi reaplicada por engano ou se marcou um novo ciclo.</p>` : ''}
  </li>`;
}

function renderHistory(items) {
  if (historyView === 'timeline') {
    historyContent.innerHTML = `<ol class="class-list history-timeline">${items.map((item) => renderHistoryEntry(item, true)).join('')}</ol>`;
    return;
  }

  const groups = new Map(MODULES.map((name) => [name, []]));
  for (const item of items) {
    if (!groups.has(item.title)) groups.set(item.title, []);
    groups.get(item.title).push(item);
  }
  historyContent.innerHTML = `<div class="classes-grid">${[...groups].map(([title, entries]) => `
    <section class="class-card">
      <header><h3>${escapeHtml(title)}</h3><span class="class-count">${entries.length}</span></header>
      ${entries.length ? `<ul class="class-list">${entries.map((item) => renderHistoryEntry(item, false)).join('')}</ul>` : '<p class="empty-state">Nenhum registro.</p>'}
    </section>`).join('')}</div>`;
}

results.addEventListener('click', async (event) => {
  const issueButton = event.target.closest('[data-issue-index]');
  if (issueButton) {
    const record = dayResults.records[Number(issueButton.dataset.issueIndex)];
    issueReference.textContent = `${record.class || 'Matéria não informada'} · ${formatRecordDate(record)} · Aluno: ${record.student || 'Não informado'} · Professor: ${record.professor || 'Não informado'}`;
    issueDialog.showModal();
    return;
  }

  const button = event.target.closest('[data-history-index]');
  if (!button) return;
  const { records, histories, fullHistories } = dayResults;
  const record = records[Number(button.dataset.historyIndex)];
  const studentKey = getStudentKey(record);
  const auditHistory = histories.get(studentKey);
  const session = { items: buildHistory(record, auditHistory, auditHistory) };
  openHistory = session;

  document.querySelector('#history-title').textContent = record.student || 'Aluno não identificado';
  document.querySelector('#history-reference').textContent = `${record.class || 'Matéria não informada'} · ${formatRecordDate(record)}`;
  historyStatus.textContent = studentKey ? 'Carregando o histórico completo…' : 'Sem nick para consultar outros registros.';
  renderHistory(session.items);
  historyDialog.scrollTop = 0;
  historyDialog.showModal();
  if (!studentKey) return;

  if (!fullHistories.has(studentKey)) {
    fullHistories.set(studentKey, import('./firebase.js').then(({ loadStudentHistory }) => loadStudentHistory(studentKey)));
  }
  try {
    const records = await fullHistories.get(studentKey);
    if (openHistory !== session || !historyDialog.open) return;
    session.items = buildHistory(record, records, auditHistory);
    historyStatus.textContent = `${session.items.length} ${session.items.length === 1 ? 'registro' : 'registros'} · mais recentes primeiro`;
    renderHistory(session.items);
  } catch (error) {
    fullHistories.delete(studentKey);
    if (openHistory !== session || !historyDialog.open) return;
    console.error('Erro ao consultar histórico completo', error);
    historyStatus.textContent = 'Não foi possível carregar o histórico completo. Exibindo os registros disponíveis nesta consulta.';
  }
});

for (const button of historyButtons) {
  button.addEventListener('click', () => {
    historyView = button.dataset.historyView;
    historyButtons.forEach((control) => control.setAttribute('aria-pressed', String(control === button)));
    renderHistory(openHistory.items);
  });
}

results.addEventListener('change', (event) => {
  if (!event.target.matches('input[type="checkbox"]')) return;
  const card = event.target.closest('article');
  if (card) {
    const total = card.querySelectorAll('input[type="checkbox"]:not(:disabled)').length;
    const checked = card.querySelectorAll('input[type="checkbox"]:checked:not(:disabled)').length;
    card.querySelector('.class-count').textContent = `${checked}/${total} conferidos`;
  }
  updateCompletion();
});

function mayCompleteOrder() {
  return auditLoaded && !submittingCompletion && canRegister(selectedOrder) && dateInput.value === selectedOrder.date &&
    isChecklistComplete(results.querySelectorAll('input[type="checkbox"]'));
}

function updateCompletion() {
  completionButton.disabled = !mayCompleteOrder();
}

function openAudit(order) {
  selectedOrder = order;
  auditLoaded = false;
  gratificationsNotice.hidden = false;
  dateInput.value = order?.date || '';
  dateInput.readOnly = Boolean(order);
  auditOrder.textContent = order ? `Ordem ${order.id} · ${order.nickname || 'Fiscalizador não informado'} · ${order.date.split('-').reverse().join('/')}` : '';
  completionPanel.hidden = !order || !canRegister(order);
  completionStatus.textContent = 'Marque todos os itens aplicáveis para registrar a conclusão.';
  updateCompletion();
  setStatus('Aguardando pesquisa');
  renderMessage('Selecione a data e clique em Fiscalizar.');
  scheduleView.hidden = true;
  auditView.hidden = false;
  window.scrollTo(0, 0);
  if (order) form.requestSubmit();
  else dateInput.focus();
}

function returnToSchedule() {
  auditView.hidden = true;
  scheduleView.hidden = false;
  selectedOrder = undefined;
  auditLoaded = false;
  updateCompletion();
  window.scrollTo(0, 0);
  document.querySelector('#schedule-view h1').focus();
}

const schedule = setupSchedule(openAudit);
document.querySelector('#open-standalone').addEventListener('click', () => openAudit());
backToSchedule.addEventListener('click', returnToSchedule);

completionButton.addEventListener('click', async () => {
  if (!mayCompleteOrder()) return;
  const order = selectedOrder;
  submittingCompletion = true;
  backToSchedule.disabled = true;
  form.querySelector('button').disabled = true;
  updateCompletion();
  completionStatus.textContent = 'Registrando conclusão…';
  try {
    await registerSchedule(order, 'Realizado');
    schedule.markRegistered(order, 'Realizado');
    returnToSchedule();
  } catch (error) {
    completionStatus.textContent = error.message || 'Não foi possível registrar a conclusão. Tente novamente.';
  } finally {
    submittingCompletion = false;
    backToSchedule.disabled = false;
    form.querySelector('button').disabled = false;
    updateCompletion();
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submitButton = form.querySelector('button');
  if (submitButton.disabled) return;

  const selectedDate = dateInput.value;
  let bounds;
  try {
    bounds = dayBounds(selectedDate);
  } catch (error) {
    setStatus(error.message, true);
    return;
  }

  const parsed = parseGratifications(gratificationsInput.value);
  const gratifications = new Map(parsed.map((entry) => [entry.nickKey, entry]));
  gratificationsNotice.hidden = gratifications.size > 0;
  gratificationsStatus.textContent = gratifications.size
    ? `Nicks carregados: ${gratifications.size}.`
    : gratificationsInput.value.trim() ? 'Nenhuma linha válida na listagem.' : 'Sem listagem: confira os nicks manualmente.';

  const controls = form.querySelectorAll('input, textarea, button');
  controls.forEach((control) => { control.disabled = true; });
  backToSchedule.disabled = true;
  auditLoaded = false;
  completionStatus.textContent = 'Marque todos os itens aplicáveis para registrar a conclusão.';
  updateCompletion();
  setStatus('Consultando aulas');
  renderMessage('Buscando registros no Firestore…');
  results.setAttribute('aria-busy', 'true');

  try {
    const { loadDay, loadHistories } = await import('./firebase.js');
    const records = await loadDay(bounds);
    const dateLabel = selectedDate.split('-').reverse().join('/');
    if (!records.length) {
      setStatus(`${dateLabel} · 0 registros`);
      renderMessage('Nenhuma aula ou atividade encontrada nessa data.');
      if (canRegister(selectedOrder)) {
        const emptyConfirmation = document.createElement('label');
        emptyConfirmation.className = 'schedule-empty-confirmation';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        emptyConfirmation.append(checkbox, ' Confirmei que não há aulas ou atividades a fiscalizar nesta data.');
        results.append(emptyConfirmation);
      }
      auditLoaded = true;
      return;
    }

    setStatus('Consultando histórico');
    renderMessage('Verificando o histórico dos alunos…');
    const histories = await loadHistories(records, bounds.end, getStudentKey);
    renderRecords(records, histories, gratifications);
    auditLoaded = true;
    setStatus(`${dateLabel} · ${records.length} ${records.length === 1 ? 'registro' : 'registros'}`);
  } catch (error) {
    console.error('Erro ao consultar aulas no Firestore', error);
    setStatus('Erro na consulta', true);
    renderMessage('Não foi possível consultar as aulas. Tente novamente.');
  } finally {
    results.removeAttribute('aria-busy');
    controls.forEach((control) => { control.disabled = false; });
    backToSchedule.disabled = false;
    updateCompletion();
  }
});

const theme = localStorage.getItem('cfo-theme');
applyTheme(theme ? theme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches);
themeToggle.addEventListener('click', () => {
  const isDark = !document.body.classList.contains('theme-dark');
  applyTheme(isDark);
  localStorage.setItem('cfo-theme', isDark ? 'dark' : 'light');
});
