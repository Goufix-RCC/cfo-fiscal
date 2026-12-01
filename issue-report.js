import { BOLETIM_MACRO_URL } from './issue-config.js';

const WARNING_URL = 'https://script.google.com/macros/s/AKfycbwT0O04n2h8bLC5BuzLN4h82_gmP1xLZypbyx6wTLxff5g0F1QhkWRpXDSEwwwaPxJkLQ/exec';
export const ISSUE_STEPS = ['boletim', 'advertencia', 'notificacao'];
const WARNING_TYPES = ['Advertência Verbal', 'Advertência Interna'];
const INFRACTIONS = ['Abandono de Dever/Negligência', 'Aplicação Errônea', 'Erros de Postagem'];

export function todayInBrasilia() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

export function validateReport(report) {
  if (!['nickname', 'infrator', 'descricao', 'comprovacao', 'data', 'dataFinal'].every((field) => report[field]?.trim())) {
    throw new Error('Preencha os campos obrigatórios da ocorrência.');
  }
  if (/[\/\r\n]/.test(report.infrator)) throw new Error('Informe apenas um membro advertido.');
  if (!WARNING_TYPES.includes(report.punicao) || !INFRACTIONS.includes(report.infracao) || !['Sim', 'Não'].includes(report.reincidencia)) {
    throw new Error('Confira a infração, a advertência e a reincidência.');
  }
  if (report.dataFinal < report.data) throw new Error('A data final não pode ser anterior à data do boletim.');
  if (!URL.canParse(report.comprovacao) || !['https:', 'http:'].includes(new URL(report.comprovacao).protocol) || /[\[\]]/.test(report.comprovacao)) {
    throw new Error('Informe um link HTTP ou HTTPS válido para a comprovação.');
  }
}

class RejectedOperation extends Error {}

async function acceptMacro(response, parse) {
  if (!response.ok) throw new Error('O servidor não confirmou a gravação.');
  const result = await parse(response);
  if (result?.success === false) throw new RejectedOperation(result.message || result.error || 'O servidor recusou a gravação.');
  if (result?.success !== true) throw new Error('O servidor não confirmou a gravação.');
  return 'confirmed';
}

export function createIssueOperations({ request = fetch, boletimUrl = BOLETIM_MACRO_URL, readHtml = (html) => new DOMParser().parseFromString(html, 'text/html') } = {}) {
  return {
    async boletim({ dataFinal, ...report }) {
      if (!boletimUrl) throw new RejectedOperation('URL do macro do boletim ainda não configurada.');
      const response = await request(boletimUrl, { method: 'POST', body: JSON.stringify(report) });
      return acceptMacro(response, (reply) => reply.json());
    },
    async advertencia(report) {
      const url = new URL(WARNING_URL);
      url.search = new URLSearchParams({ action: 'addWarning', callback: 'cfoWarning', responsible: report.nickname,
        position: report.cargo, warned: report.infrator, type: report.punicao, reason: report.descricao, finalDate: report.dataFinal });
      const response = await request(url, { cache: 'no-store' });
      return acceptMacro(response, async (reply) => {
        const text = (await reply.text()).trim();
        return JSON.parse(/^cfoWarning\(([\s\S]*)\);?$/.exec(text)?.[1] ?? text);
      });
    },
    async notificacao(report) {
      const timestamp = () => Math.floor(Date.now() / 1000).toString();
      let tokens;
      try {
        const response = await request('/privmsg', {
          method: 'POST', credentials: 'include', cache: 'no-store',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ folder: '', mode: 'post', new_pm_time: timestamp() }),
        });
        if (!response.ok) throw new Error();
        tokens = [...readHtml(await response.text()).querySelectorAll('input[name="auth[]"]')]
          .map((input) => input.value).filter(Boolean);
      } catch {
        throw new RejectedOperation('Não foi possível abrir o formulário de mensagem do fórum.');
      }
      if (!tokens.length) throw new RejectedOperation('Sessão do fórum indisponível para enviar a mensagem.');

      const literal = (text) => text.replaceAll('[', '［').replaceAll(']', '］');
      const fields = new FormData();
      fields.append('username[]', report.infrator);
      tokens.forEach((token) => fields.append('auth[]', token));
      fields.append('subject', `[CFO] ${report.punicao}`);
      fields.append('message', `Saudações, [b]${literal(report.infrator)}[/b]!\n\nO Centro de Formação de Oficiais notifica o recebimento de [b]${report.punicao}[/b].\n\n[b]Infração:[/b] ${report.infracao}\n[b]Motivo:[/b] ${literal(report.descricao)}\n[b]Comprovação:[/b] [url=${report.comprovacao}]Consultar registro[/url]\n\nEm caso de dúvidas, contate a liderança do CFO.`);
      for (const [name, value] of Object.entries({ folder: '', mode: 'post', new_pm_time: timestamp(), lt: '', post: 'Enviar', disable_html: 'on' })) {
        fields.append(name, value);
      }
      const submitted = await request('/privmsg', { method: 'POST', credentials: 'include', body: fields });
      if (!submitted.ok || readHtml(await submitted.text()).querySelector('input[type="password"], textarea[name="message"], .error, .error-msg, .errormsg')) {
        throw new Error('O fórum não confirmou o envio. Confira a caixa de saída.');
      }
      return 'submitted';
    },
  };
}

export async function submitIssue(report, progress, operations, updated = () => {}) {
  validateReport(report);
  for (const step of ISSUE_STEPS) {
    if (['confirmed', 'submitted'].includes(progress[step]?.status)) continue;
    if (progress[step]?.status === 'uncertain') return;
    progress[step] = { status: 'sending' };
    updated();
    try {
      progress[step] = { status: await operations[step](report) };
      updated();
    } catch (error) {
      progress[step] = { status: error instanceof RejectedOperation ? 'rejected' : 'uncertain', message: error.message };
      updated();
      return;
    }
  }
}
