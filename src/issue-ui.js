import { formatRecordDate } from './audit.js';
import { getUsernameFromForum } from './forum-identity.js';
import { BOLETIM_MACRO_URL } from './issue-config.js';
import { createIssueOperations, ISSUE_STEPS, submitIssue, todayInBrasilia } from './issue-report.js';

export function setupIssueDialog() {
  const dialog = document.querySelector('#audit-issue-dialog');
  const form = dialog.querySelector('#audit-issue-form');
  const inputs = form.querySelector('fieldset');
  const button = form.querySelector('button[type="submit"]');
  const close = dialog.querySelector('button[formmethod="dialog"]');
  const message = dialog.querySelector('#audit-issue-status');
  const responsible = dialog.querySelector('#audit-issue-fiscal');
  const states = Object.fromEntries(ISSUE_STEPS.map((step) => [step, dialog.querySelector(`[data-issue-step="${step}"]`)]));
  const drafts = new Map();
  const operations = createIssueOperations();
  let activeDraft;
  let busy = false;
  let username = null;
  let pendingSession;
  const loginMessage = 'Abra o CFO Fiscal no fórum e entre na sua conta para registrar e notificar.';

  function update() {
    const { progress, report } = activeDraft;
    const complete = ISSUE_STEPS.every((step) => ['confirmed', 'submitted'].includes(progress[step]?.status));
    const uncertain = ISSUE_STEPS.some((step) => progress[step]?.status === 'uncertain');
    const labels = { confirmed: 'Registrado', submitted: 'Solicitação enviada — confira a caixa de saída', sending: 'Enviando…', rejected: 'Recusado', uncertain: 'Resultado incerto — confira antes de repetir' };
    for (const step of ISSUE_STEPS) {
      const status = progress[step]?.status;
      states[step].textContent = labels[status] || 'Pendente';
    }
    inputs.disabled = busy || Boolean(report);
    close.disabled = busy;
    button.disabled = busy || !username || Boolean(report && report.nickname !== username) || !BOLETIM_MACRO_URL || complete || uncertain;
    button.textContent = busy ? 'Enviando…' : complete ? 'Envios concluídos' : report ? 'Continuar envio' : 'Registrar e notificar';
    dialog.setAttribute('aria-busy', String(busy));
  }

  dialog.addEventListener('cancel', (event) => { if (busy) event.preventDefault(); });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled || !activeDraft) return;
    const draft = activeDraft;
    const fields = draft.report || Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
    if (!draft.report) draft.fields = fields;
    busy = true;
    update();
    message.textContent = 'Verificando a sessão do fórum…';
    try {
      const verifiedUsername = await getUsernameFromForum();
      if (!verifiedUsername || verifiedUsername !== username) {
        username = null;
        responsible.textContent = 'Sessão alterada';
        throw new Error(verifiedUsername ? 'A conta do fórum mudou. Reabra o formulário antes de enviar.' : loginMessage);
      }
      const report = { ...fields, nickname: verifiedUsername, cargo: 'Professor', data: draft.report?.data || todayInBrasilia() };
      message.textContent = '';
      await submitIssue(report, draft.progress, operations, () => {
        if (ISSUE_STEPS.some((step) => ['confirmed', 'submitted', 'uncertain'].includes(draft.progress[step]?.status))) {
          draft.report = report;
        }
        update();
      });
      const failure = ISSUE_STEPS.map((step) => draft.progress[step]).find((item) => ['rejected', 'uncertain'].includes(item?.status));
      message.textContent = failure ? failure.message : 'Boletim e advertência registrados. Confira a notificação na caixa de saída do fórum.';
      draft.message = message.textContent;
    } catch (error) {
      message.textContent = error.message;
    } finally {
      busy = false;
      update();
    }
  });

  return function openIssue(record) {
    const key = record.documentId || record;
    if (!drafts.has(key)) drafts.set(key, { progress: {} });
    activeDraft = drafts.get(key);
    username = null;
    form.reset();
    const date = new Date(`${todayInBrasilia()}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + 30);
    form.elements.infrator.value = record.professor || '';
    form.elements.dataFinal.value = date.toISOString().slice(0, 10);
    if (activeDraft.report || activeDraft.fields) {
      for (const [name, value] of Object.entries(activeDraft.report || activeDraft.fields)) {
        if (form.elements.namedItem(name)) form.elements.namedItem(name).value = value;
      }
    }
    dialog.querySelector('#audit-issue-reference').textContent = `${record.class || 'Matéria não informada'} · ${formatRecordDate(record)} · Aluno: ${record.student || 'Não informado'}`;
    message.textContent = activeDraft.message || (BOLETIM_MACRO_URL ? '' : 'URL do macro do boletim ainda não configurada.');
    responsible.textContent = 'Identificando…';
    update();
    dialog.showModal();
    const current = activeDraft;
    const session = getUsernameFromForum();
    pendingSession = session;
    void session.then((nickname) => {
      if (!dialog.open || pendingSession !== session) return;
      username = nickname;
      responsible.textContent = current.report?.nickname || nickname || 'Não identificado';
      if (!nickname) message.textContent = loginMessage;
      else if (current.report && current.report.nickname !== nickname) message.textContent = 'Use a mesma conta do fórum para continuar este envio.';
      update();
    });
  };
}
