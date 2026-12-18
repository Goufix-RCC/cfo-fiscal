// Fluxo da referência send-private-message.js da skill forumeiros.
export class PrivateMessageNotSent extends Error {}

export async function sendPrivateMessage(
  { recipients = [], usergroup = '', subject, message },
  { request = fetch, readHtml = (html) => new DOMParser().parseFromString(html, 'text/html') } = {},
) {
  const normalizedRecipients = [...new Set(recipients.map((recipient) => recipient.trim()).filter(Boolean))];
  if (Boolean(normalizedRecipients.length) === Boolean(usergroup) || !subject?.trim() || !message?.trim()) {
    throw new PrivateMessageNotSent('Informe destinatários ou grupo, assunto e mensagem.');
  }

  const timestamp = () => Math.floor(Date.now() / 1000).toString();
  let authTokens;
  try {
    const response = await request('/privmsg', {
      method: 'POST', credentials: 'include', cache: 'no-store',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ folder: '', mode: 'post', new_pm_time: timestamp() }),
    });
    if (!response.ok) throw new Error();
    authTokens = [...readHtml(await response.text()).querySelectorAll('input[name="auth[]"]')]
      .map((input) => input.value).filter((value) => value.trim());
  } catch {
    throw new PrivateMessageNotSent('Não foi possível abrir o formulário de MP.');
  }
  if (!authTokens.length) throw new PrivateMessageNotSent('Tokens de envio ausentes. Verifique a sessão e as permissões.');

  const fields = new FormData();
  normalizedRecipients.forEach((recipient) => fields.append('username[]', recipient));
  if (usergroup) fields.append('usergroup', usergroup);
  authTokens.forEach((token) => fields.append('auth[]', token));
  fields.append('subject', subject.trim());
  fields.append('message', message);
  for (const [name, value] of Object.entries({ folder: '', mode: 'post', new_pm_time: timestamp(), lt: '', post: 'Enviar', disable_html: 'on' })) {
    fields.append(name, value);
  }

  try {
    const response = await request('/privmsg', { method: 'POST', credentials: 'include', body: fields });
    if (!response.ok) throw new Error();
    // Heurística defensiva: não confirma a entrega da MP.
    if (readHtml(await response.text()).querySelector('input[type="password"], textarea[name="message"], .error, .error-msg, .errormsg')) {
      throw new Error();
    }
  } catch {
    throw new Error('O fórum não confirmou o envio. Confira a caixa de saída antes de repetir.');
  }
  return { status: 'submitted' };
}
