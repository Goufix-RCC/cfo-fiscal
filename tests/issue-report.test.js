import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createIssueOperations, submitIssue } from '../src/issue-report.js';
import { sendPrivateMessage } from '../src/forum-private-message.js';

const report = {
  nickname: 'Fiscal', infrator: 'ProfessorTeste', cargo: 'Professor', data: '2026-11-23', dataFinal: '2026-12-23',
  infracao: 'Aplicação Errônea', descricao: 'Descrição da ocorrência', comprovacao: 'https://example.com/print',
  punicao: 'Advertência Verbal', reincidencia: 'Não',
};

test('registra boletim, advertência e MP em ordem com os dados do mesmo formulário', async () => {
  const calls = [];
  const boletimUrl = 'https://example.com/exec';
  const operations = createIssueOperations({
    boletimUrl,
    readHtml: () => ({ querySelectorAll: () => [{ value: 'primeiro' }, { value: 'segundo' }], querySelector: () => null }),
    request: async (url, options) => {
      calls.push([url, options]);
      if (url === boletimUrl) return Response.json({ success: true });
      if (url instanceof URL) return new Response('cfoWarning({"success":true});');
      return new Response('<html></html>');
    },
  });
  const progress = {};
  await submitIssue(report, progress, operations);
  assert.equal(calls.length, 4);
  const { dataFinal, ...expectedBoletim } = report;
  assert.deepEqual(JSON.parse(calls[0][1].body), expectedBoletim);
  assert.deepEqual(Object.fromEntries(calls[1][0].searchParams), {
    action: 'addWarning', callback: 'cfoWarning', responsible: 'Fiscal', position: 'Professor', warned: 'ProfessorTeste',
    reason: report.descricao, finalDate: dataFinal, type: report.punicao,
  });
  assert.deepEqual(calls.slice(2).map(([url]) => url), ['/privmsg', '/privmsg']);
  assert.deepEqual(calls[3][1].body.getAll('auth[]'), ['primeiro', 'segundo']);
  assert.equal(calls[3][1].body.get('username[]'), report.infrator);
  assert.match(calls[3][1].body.get('message'), /https:\/\/example\.com\/print/);
  assert.equal(progress.notificacao.status, 'submitted');
});

test('envia BBCode ao grupo com os tokens na ordem original, sem descartar repetidos', async () => {
  const calls = [];
  const message = '[b]Olá, {USERNAME}![/b]\n';
  const result = await sendPrivateMessage({ usergroup: '33', subject: 'Teste', message }, {
    readHtml: (html) => html === 'formulário'
      ? { querySelectorAll: () => ['primeiro', 'segundo', 'primeiro'].map((value) => ({ value })) }
      : { querySelector: () => null },
    request: async (url, options) => {
      calls.push({ url, ...options });
      return new Response(calls.length === 1 ? 'formulário' : 'resultado');
    },
  });
  assert.deepEqual(result, { status: 'submitted' });
  const [opening, sending] = calls;
  assert.deepEqual(calls.map(({ url, method, credentials }) => [url, method, credentials]), [
    ['/privmsg', 'POST', 'include'], ['/privmsg', 'POST', 'include'],
  ]);
  assert.equal(opening.headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.equal(opening.body.get('mode'), 'post');
  assert.equal(sending.headers, undefined);
  assert.deepEqual(sending.body.getAll('auth[]'), ['primeiro', 'segundo', 'primeiro']);
  assert.equal(sending.body.get('usergroup'), '33');
  assert.equal(sending.body.has('username[]'), false);
  assert.equal(sending.body.get('subject'), 'Teste');
  assert.equal(sending.body.get('disable_html'), 'on');
  assert.equal(sending.body.get('message'), message);
});

test('não envia MP sem tokens ou com erro na abertura e não repete o POST final em falha de rede', async () => {
  for (const scenario of ['sem tokens', 'erro HTTP', 'erro de rede no envio']) {
    const failedSend = scenario === 'erro de rede no envio';
    let calls = 0;
    await assert.rejects(sendPrivateMessage({ recipients: ['ProfessorTeste'], subject: 'Teste', message: 'Olá' }, {
      readHtml: () => ({ querySelectorAll: () => failedSend ? [{ value: 'token' }] : [] }),
      request: async () => {
        calls++;
        if (calls > 1) throw new TypeError('Falha de rede');
        return new Response('', { status: scenario === 'erro HTTP' ? 403 : 200 });
      },
    }), failedSend ? /caixa de saída/ : /Tokens de envio ausentes|abrir o formulário/);
    assert.equal(calls, failedSend ? 2 : 1, scenario);
  }
});

test('retoma após recusa sem duplicar o boletim e para diante de resposta incerta', async () => {
  let boletins = 0;
  let advertencias = 0;
  const operations = createIssueOperations({ boletimUrl: 'https://example.com/exec', request: async (url) => {
    if (typeof url === 'string') {
      assert.notEqual(url, '/privmsg');
      boletins++;
      return Response.json({ success: true });
    }
    advertencias++;
    return advertencias === 1 ? new Response('cfoWarning({"success":false,"error":"Recusado"});') : new Response('resposta inválida');
  } });
  const progress = {};
  await submitIssue(report, progress, operations);
  assert.equal(progress.boletim.status, 'confirmed');
  assert.equal(progress.advertencia.status, 'rejected');
  await submitIssue(report, progress, operations);
  assert.equal(progress.advertencia.status, 'uncertain');
  await submitIssue(report, progress, operations);
  assert.deepEqual([boletins, advertencias], [1, 2]);
});
