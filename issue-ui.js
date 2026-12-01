import { formatRecordDate } from './audit.js';
import { getUsernameFromForum, resolvePageIdentity } from './forum-identity.js';
import { BOLETIM_MACRO_URL } from './issue-config.js';
import { createIssueOperations, ISSUE_STEPS, submitIssue, todayInBrasilia } from './issue-report.js';

export function setupIssueDialog() {
  const dialog = document.querySelector('#audit-issue-dialog');
  const form = dialog.querySelector('#audit-issue-form');
  const inputs = form.querySelector('fieldset');
  const button = form.querySelector('button[type="submit"]');
  const close = dialog.querySelector('button[formmethod="dialog"]');
  const message = dialog.querySelector('#audit-issue-status');
  const states = Object.fromEntries(ISSUE_STEPS.map((step) => [step, dialog.querySelector(`[data-issue-step="${step}"]`)]));
  const drafts = new Map();
  const operations = createIssueOperations();
  let activeDraft;
  let busy = false;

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
    button.disabled = busy || !BOLETIM_MACRO_URL || complete || uncertain;
    button.textContent = busy ? 'Enviando…' : complete ? 'Envios concluídos' : report ? 'Continuar envio' : 'Registrar e notificar';
    dialog.setAttribute('aria-busy', String(busy));
  }

  dialog.addEventListener('cancel', (event) => { if (busy) event.preventDefault(); });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled || !activeDraft) return;
    const draft = activeDraft;
    const fields = draft.report || Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
    busy = true;
    update();
    message.textContent = 'Verificando a sessão do fórum…';
    try {
      const forumUsername = await getUsernameFromForum();
      if (!forumUsername) throw new Error('Abra o CFO Fiscal no fórum e entre na sua conta para registrar e notificar.');
      const { username: nickname } = await resolvePageIdentity(window.location.search, () => forumUsername);
      if (draft.report && draft.forumUsername !== forumUsername) throw new Error('Use a mesma conta do fórum para continuar este envio.');
      const report = { ...fields, nickname: draft.report?.nickname || nickname, cargo: 'Professor', data: draft.report?.data || todayInBrasilia() };
      message.textContent = '';
      await submitIssue(report, draft.progress, operations, () => {
        if (ISSUE_STEPS.some((step) => ['confirmed', 'submitted', 'uncertain'].includes(draft.progress[step]?.status))) {
          draft.report = report;
          draft.forumUsername = forumUsername;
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
    form.reset();
    const date = new Date(`${todayInBrasilia()}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + 30);
    form.elements.infrator.value = record.professor || '';
    form.elements.dataFinal.value = date.toISOString().slice(0, 10);
    if (activeDraft.report) {
      for (const [name, value] of Object.entries(activeDraft.report)) {
        if (form.elements.namedItem(name)) form.elements.namedItem(name).value = value;
      }
    }
    dialog.querySelector('#audit-issue-reference').textContent = `${record.class || 'Matéria não informada'} · ${formatRecordDate(record)} · Aluno: ${record.student || 'Não informado'}`;
    message.textContent = activeDraft.message || (BOLETIM_MACRO_URL ? '' : 'URL do macro do boletim ainda não configurada.');
    const current = activeDraft;
    const responsible = dialog.querySelector('#audit-issue-fiscal');
    responsible.textContent = current.report?.nickname || 'Identificando…';
    resolvePageIdentity(window.location.search).then(({ username: nickname }) => {
      if (activeDraft === current) responsible.textContent = current.report?.nickname || nickname || 'Não identificado';
    });
    update();
    dialog.showModal();
  };
}
