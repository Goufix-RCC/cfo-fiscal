import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canRegister, isChecklistComplete, parseSchedule, registerSchedule } from '../src/schedule.js';

const order = { id: 'AU22', kind: 'classes', nickname: 'Fiscal', date: '2026-11-21', status: 'Pendente' };

test('mantém a ordem e a data da escala, inclusive quando a planilha envia datas sem formatação', () => {
  const data = { status: 'ok', table: { rows: [
    { c: [{ v: 'AU22' }, { v: 'Fiscal' }, { v: 'Date(2026,10,21)' }, { f: '23/11/2026' }, { v: 'Pendente' }] },
    { c: [null, null, null] },
  ] } };
  assert.deepEqual(parseSchedule(`/*O_o*/\ngoogle.visualization.Query.setResponse(${JSON.stringify(data)});`, 'classes'),
    [{ ...order, deadline: '2026-11-23' }]);
  assert.throws(() => parseSchedule('<html>login</html>', 'classes'), /Resposta da escala inválida/);
});

test('a conclusão exige marcar todos os itens aplicáveis e ignora os itens desabilitados', () => {
  const disabled = { disabled: true, checked: false };
  assert.equal(isChecklistComplete([disabled, { checked: true }]), true);
  assert.equal(isChecklistComplete([disabled, { checked: false }]), false);
  assert.equal(isChecklistComplete([disabled]), false);
  assert.equal(canRegister({ ...order, status: 'Realizado' }), false);
  assert.equal(canRegister({ ...order, status: 'Justificado' }), false);
});

test('envia ao macro o contrato original para conclusão e justificativa', async () => {
  const payloads = [];
  const request = async (url, options) => {
    assert.match(url, /^https:\/\/script.google.com\/macros\/s\/[^/]+\/exec$/);
    assert.equal(options.method, 'POST');
    payloads.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ success: true }) };
  };
  await registerSchedule(order, 'Realizado', '', request);
  await registerSchedule({ ...order, id: 'AV22', kind: 'evaluations' }, 'Justificado', '  Motivo  ', request);
  await assert.rejects(registerSchedule(order, 'Justificado', '', request), /Informe o motivo/);
  assert.deepEqual(payloads, [
    { nickname: 'Fiscal', ordem: 'AU22', status: 'Realizado', justificativa: '' },
    { nickname: 'Fiscal', ordem: 'AV22', status: 'Justificado', justificativa: 'Motivo' },
  ]);
  await assert.rejects(registerSchedule(order, 'Realizado', '', async () => ({
    ok: true, json: async () => ({ success: false, message: 'Ordem inválida.' }),
  })), /Ordem inválida/);
});
