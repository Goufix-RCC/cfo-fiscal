import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIVITY_FORUM, buildChecklist, buildHistory, dayBounds, MODULES } from '../src/audit.js';
import { parseGratifications } from '../../../cfo-conselho/src/parsers/gratifications.js';

const record = {
  class: MODULES[1],
  classDate: new Date('2026-06-17T16:30:00Z'),
  student: 'Aluno.Exemplo',
  professor: 'Professor',
  type: 'Aula',
  status: 'Aprovado',
};
const firstClass = { ...record, class: MODULES[0], professor: 'ProfessorAnterior', classDate: new Date('2026-06-17T13:00:00Z') };

function itemsFor(current, history = [], gratifications = new Map()) {
  return Object.fromEntries(buildChecklist(current, history, gratifications).map(([key, , item]) => [key, item]));
}

test('sinaliza aprovação abaixo do mínimo e reprovação com a nota máxima de cada matéria', () => {
  for (const [subject, minimum, maximum] of [[MODULES[0], 6, 6], [MODULES[1], 5, 5], [MODULES[2], 5, 5], [MODULES[3], 3, 4]]) {
    const current = { ...record, class: subject };
    const below = itemsFor({ ...current, score: String(minimum - 1) }).pontuacao;
    assert.equal(below.state, 'review');
    assert.match(below.detail, /abaixo do mínimo/);
    assert.equal(itemsFor({ ...current, score: minimum }).pontuacao.state, 'confirmed');
    const failedAtMax = itemsFor({ ...current, status: 'Reprovado', score: maximum }).pontuacao;
    assert.equal(failedAtMax.state, 'review');
    assert.match(failedAtMax.detail, /Reprovado com nota máxima/);
    assert.equal(itemsFor({ ...current, status: 'Reprovado', score: maximum - 1 }).pontuacao.state, 'confirmed');
  }
});

test('distingue pontuação zero, nota ausente e atividade sem nota', () => {
  assert.equal(itemsFor({ ...record, score: 0 }).pontuacao.state, 'review');
  assert.equal(itemsFor({ ...record, score: null }).pontuacao.state, 'manual');
  assert.equal(itemsFor({ ...record, score: '6' }).pontuacao.state, 'review');
  assert.equal(itemsFor({ ...firstClass, type: 'Atividade', score: null }).pontuacao.state, 'na');
});

test('o intervalo da consulta inclui a meia-noite de Brasília e termina no começo do dia seguinte', () => {
  const { start, end } = dayBounds('2026-12-31');
  assert.equal(start.toISOString(), '2026-12-31T03:00:00.000Z');
  assert.equal(end.toISOString(), '2027-01-01T03:00:00.000Z');
  assert.throws(() => dayBounds('2026-02-30'), /data válida/);
});

test('a listagem do Conselho compara aluno e professor sem perder a pontuação do nick', () => {
  const text = `Listagem de gratificações\r\n1. ALUNO.Exemplo | Aspirante | Medalhas Efetivas: -1 | Medalhas Temporárias: 0 | Salário: 5
2. Professor | Tenente | Medalhas Efetivas: 4 | Medalhas Temporarias: 3 | Salario: 10`;
  // A segunda linha usa ambas as variantes sem acentos, como aceito pelo Conselho.
  const entries = parseGratifications(text);
  const list = new Map(entries.map((entry) => [entry.nickKey, entry]));
  const checklist = itemsFor(record, [], list);
  assert.equal(checklist.nicks.state, 'confirmed');
  assert.match(checklist.requisitos.detail, /Aspirante/);
  assert.equal(itemsFor({ ...record, student: 'AlunoExemplo' }, [], list).nicks.state, 'review');
  assert.equal(itemsFor(record).nicks.state, 'manual');
});

test('Ciências Militares exige aprovação anterior tanto na aula quanto na atividade de Administração', () => {
  const activity = { ...firstClass, type: 'Atividade', status: 'Aprovado na Atividade', classDate: new Date('2026-06-17T14:00:00Z') };
  assert.equal(itemsFor(record, [firstClass, activity]).anteriores.state, 'confirmed');
  assert.match(itemsFor(record, [firstClass]).anteriores.detail, /Sem aprovação anterior registrada em: atividade de Administração/);
  assert.match(itemsFor(record, [activity]).anteriores.detail, /Sem aprovação na aula de Administração nos 30 dias/);
  assert.equal(itemsFor(record, [firstClass, { ...activity, classDate: record.classDate }]).anteriores.state, 'review');
  assert.equal(itemsFor(record, [firstClass, { ...activity, status: 'Reprovado na Atividade' }]).anteriores.state, 'review');
  assert.equal(itemsFor(record, [firstClass, { ...activity, class: MODULES[1] }]).anteriores.state, 'review');
  assert.equal(itemsFor(record, null).anteriores.state, 'manual');
  assert.equal(itemsFor(firstClass).anteriores.state, 'na');
});

test('a atividade de Administração continua sendo exigida a partir da terceira aula', () => {
  const thirdClass = { ...record, class: MODULES[2], classDate: new Date('2026-06-18T16:30:00Z') };
  const activity = { ...firstClass, type: 'Atividade', status: 'Aprovado na Atividade', classDate: new Date('2026-06-17T14:00:00Z') };
  assert.equal(itemsFor(thirdClass, [firstClass, record]).anteriores.state, 'review');
  assert.equal(itemsFor(thirdClass, [firstClass, activity, record]).anteriores.state, 'confirmed');
});

test('atividade reprovada agrupa postagem, correção e motivo no mesmo item', () => {
  const activity = { ...record, class: MODULES[0], type: 'Atividade', status: 'Reprovado na Atividade', activitySubmission: 'Sim' };
  const previous = { ...activity, classDate: new Date('2026-06-17T14:00:00Z') };
  const checklist = itemsFor(activity, [previous, firstClass]);
  assert.equal(checklist.anteriores.state, 'confirmed');
  assert.equal(checklist.horarios.state, 'na');
  assert.equal(checklist.reaplicacao.state, 'confirmed');
  assert.match(checklist.reaplicacao.detail, /Apenas a atividade foi refeita/);
  assert.match(checklist.postagem.detail, /Envio registrado: Sim/);
  assert.equal(checklist.postagem.link, ACTIVITY_FORUM);
  assert.match(checklist.postagem.detail, /motivo foi informado/);
  assert.equal(checklist.motivo, undefined);
  assert.doesNotMatch(itemsFor({ ...activity, status: 'Aprovado na Atividade' }).postagem.detail, /motivo/);
});

test('a reaplicação só compara tentativas da atividade dentro do ciclo vigente', () => {
  const activity = { ...firstClass, type: 'Atividade', status: 'Aprovado na Atividade', date: '17/06/2026 16:00' };
  const earlier = { ...activity, date: '17/06/2026 12:00' };
  const repeatedClass = { ...firstClass, date: '17/06/2026 13:00' };
  assert.equal(itemsFor(activity, [firstClass]).reaplicacao.state, 'na');
  assert.equal(itemsFor(activity, [firstClass, earlier]).reaplicacao.state, 'review');
  assert.equal(itemsFor(activity, [firstClass, earlier, repeatedClass]).reaplicacao.state, 'na');
  assert.equal(itemsFor(activity, [firstClass, earlier, { ...repeatedClass, status: '', type: '' }]).reaplicacao.state, 'manual');
});

test('um único horário não valida início e término, e observações ficam visíveis', () => {
  const checklist = itemsFor({ ...record, comments: 'Aluno caiu durante a aula.' });
  assert.equal(checklist.horarios.state, 'manual');
  assert.match(checklist.horarios.detail, /13:30/);
  assert.equal(checklist.observacoes.detail, 'Aluno caiu durante a aula.');
  assert.equal(itemsFor({ ...record, comments: ' - ' }).observacoes.state, 'confirmed');
  assert.equal(itemsFor({ ...record, comments: 'Sem observações.' }).observacoes.state, 'confirmed');
});

test('a patente é conferida pela listagem e Aspirante e Tenente são dispensados da Especialização Básica', () => {
  for (const [rank, expected] of [['Aspirante a Oficial', 'confirmed'], ['Analista', 'confirmed'], ['Analista-Chefe', 'confirmed'], ['Tenente', 'confirmed'], ['Subtenente', 'review'], ['Cargo desconhecido', 'manual']]) {
    const items = itemsFor(record, [], new Map([['aluno.exemplo', { rank }]]));
    assert.equal(items.requisitos.state, expected, rank);
    const specializationState = rank === 'Aspirante a Oficial' || rank === 'Tenente' ? 'na' : 'manual';
    assert.equal(items.especializacao.state, specializationState, rank);
  }
  assert.equal(itemsFor(record, [], new Map([['aluno.exemplo', { rank: ' ASPIRANTE ' }]])).especializacao.state, 'na');
  assert.equal(itemsFor(record).especializacao.state, 'manual');
});

test('o campo date é prioritário e os limites de 1h e 12h são inclusivos', () => {
  const prior = { ...firstClass, date: '17/06/2026 20:00:00', professor: ',Raity' };
  const activity = { ...prior, date: '17/06/2026 20:15', type: 'Atividade', status: 'Aprovado na Atividade' };
  const next = { ...record, professor: ' ,raity ' };
  const dateCases = [
    ['17/06/2026 20:59:59', 'review', true, true],
    ['17/06/2026 21:00', 'review', false, true],
    ['18/06/2026 07:59:59', 'review', false, true],
    ['18/06/2026 08:00:00', 'confirmed', false, false],
  ];
  for (const [date, state, belowOneHour, belowTwelveHours] of dateCases) {
    const item = itemsFor({ ...next, date }, [prior, activity]).anteriores;
    assert.equal(item.state, state, date);
    assert.equal(item.detail.includes('A espera mínima é de 1h.'), belowOneHour, date);
    assert.equal(item.detail.includes('O mesmo professor deve aguardar 12h.'), belowTwelveHours, date);
  }
});

test('trocar de professor dispensa as 12h, mas não a 1h', () => {
  const admin = { ...firstClass, date: '17/06/2026 08:00', professor: ',Raity' };
  const activity = { ...admin, date: '17/06/2026 08:10', type: 'Atividade', status: 'Aprovado na Atividade' };
  const sciences = { ...record, date: '17/06/2026 09:00', professor: 'Outro' };
  const career = { ...record, class: MODULES[2], date: '17/06/2026 10:00', professor: ',Raity' };
  const early = itemsFor({ ...sciences, date: '17/06/2026 08:45' }, [admin, activity]);
  assert.equal(early.anteriores.state, 'review');
  assert.match(early.anteriores.detail, /espera mínima é de 1h/);
  assert.doesNotMatch(early.anteriores.detail, /deve aguardar 12h/);

  const items = itemsFor(career, [sciences, activity, admin]);
  assert.equal(items.anteriores.state, 'confirmed');
  assert.match(items.anteriores.detail, /Outro/);
  assert.equal(itemsFor(admin).anteriores.state, 'na');
  assert.equal(itemsFor(activity, [admin]).anteriores.state, 'confirmed');
  assert.doesNotMatch(itemsFor(activity, [admin]).anteriores.detail, /desde a aprovação/);
});

test('a mesma aula pode ser reaplicada imediatamente após reprovação', () => {
  const failed = { ...record, date: '17/06/2026 10:30:00', status: 'Reprovado' };
  const retry = { ...record, date: '17/06/2026 10:30:01' };
  const activity = { ...firstClass, date: '17/06/2026 10:10', type: 'Atividade', status: 'Aprovado na Atividade' };
  const items = itemsFor(retry, [firstClass, activity, failed]);
  assert.equal(items.anteriores.state, 'confirmed');
  assert.match(items.anteriores.detail, /Reaplicação.*dispensada dos intervalos de 1h e 12h/);
  const skipped = itemsFor({ ...retry, class: MODULES[2] }, [firstClass, failed]);
  assert.equal(skipped.anteriores.state, 'review');
  assert.doesNotMatch(skipped.anteriores.detail, /dispensada/);
});

test('aprovar todas as etapas fora de ordem não confirma a sequência', () => {
  const activity = { ...firstClass, type: 'Atividade', status: 'Aprovado na Atividade', date: '17/06/2026 14:00' };
  const sciences = { ...record, date: '17/06/2026 13:30' };
  const career = { ...record, class: MODULES[2], date: '18/06/2026 09:00' };
  const items = itemsFor(career, [activity, sciences, firstClass]);
  assert.equal(items.anteriores.state, 'review');
  assert.match(items.anteriores.detail, /fora da ordem/);
});

test('uma reprovação posterior na aula de Administração encerra o ciclo mesmo dentro de 30 dias', () => {
  const oldApproval = { ...firstClass, date: '05/06/2026 10:00' };
  const oldActivity = { ...oldApproval, date: '05/06/2026 11:00', type: 'Atividade', status: 'Aprovado na Atividade' };
  const failedAdmin = { ...firstClass, date: '17/06/2026 09:00', status: 'Reprovado' };
  const newApproval = { ...firstClass, date: '17/06/2026 10:00' };
  const beforeFailure = { ...record, date: '16/06/2026 15:00' };
  const pending = { ...record, date: '17/06/2026 09:30' };
  const history = [oldApproval, oldActivity, failedAdmin, newApproval];

  assert.equal(itemsFor(beforeFailure, history).anteriores.state, 'confirmed');
  assert.equal(itemsFor(pending, history).anteriores.state, 'review');
  assert.match(itemsFor(pending, history).anteriores.detail, /Aguardando nova aprovação/);
  assert.match(itemsFor(record, history).anteriores.detail, /Sem aprovação anterior registrada em: atividade de Administração/);

  const newActivity = { ...oldActivity, date: '17/06/2026 10:30' };
  const oldFailureInSciences = { ...record, date: '06/06/2026 15:00', status: 'Reprovado' };
  const resumed = itemsFor(record, [...history, oldFailureInSciences, newActivity]).anteriores;
  assert.equal(resumed.state, 'confirmed');
  assert.doesNotMatch(resumed.detail, /dispensada/);
});

test('a aprovação de Administração vale até exatamente 30 dias da aula fiscalizada', () => {
  const approval = { ...firstClass, date: '18/05/2026 13:30:00' };
  const activity = { ...approval, type: 'Atividade', status: 'Aprovado na Atividade', date: '18/05/2026 14:00' };
  const history = [approval, activity];
  assert.equal(itemsFor({ ...record, date: '17/06/2026 13:30:00' }, history).anteriores.state, 'confirmed');
  assert.match(itemsFor({ ...record, date: '17/06/2026 13:30:01' }, history).anteriores.detail, /nos 30 dias/);
});

test('reprovação na atividade não reinicia o ciclo, e resultados conflitantes na aula pedem conferência', () => {
  const failedActivity = { ...firstClass, date: '17/06/2026 11:00', type: 'Atividade', status: 'Reprovado na Atividade' };
  const passedActivity = { ...failedActivity, date: '17/06/2026 12:00', status: 'Aprovado na Atividade' };
  assert.equal(itemsFor(record, [firstClass, failedActivity, passedActivity]).anteriores.state, 'confirmed');
  const conflictingAdmin = { ...firstClass, status: 'Reprovado' };
  assert.equal(itemsFor(record, [firstClass, conflictingAdmin, passedActivity]).anteriores.state, 'manual');
});

test('aula repetida com atividade pendente e continuação na atividade não confirmam reinício', () => {
  const approvedAdmin = { ...firstClass, date: '17/11/2026 11:32', professor: 'Edward_Kenwey' };
  const disputedAdmin = { ...firstClass, date: '17/11/2026 23:43', professor: 'Akantcha', status: 'Reprovado' };
  const failedActivity = { ...firstClass, date: '18/11/2026 08:56:14', type: 'Atividade', status: 'Reprovado na Atividade' };
  const approvedActivity = { ...failedActivity, date: '21/11/2026 15:52:42', status: 'Aprovado na Atividade' };
  const sciences = { ...record, date: '21/11/2026 16:23' };

  const application = itemsFor(disputedAdmin, [approvedAdmin]).anteriores;
  assert.equal(application.state, 'manual');
  assert.match(application.detail, /atividade ainda estava pendente/);
  assert.equal(itemsFor(failedActivity, [approvedAdmin, disputedAdmin]).anteriores.state, 'manual');

  const progression = itemsFor(sciences, [approvedAdmin, disputedAdmin, failedActivity, approvedActivity]).anteriores;
  assert.equal(progression.state, 'manual');
  assert.match(progression.detail, /Akantcha/);
  assert.match(progression.detail, /aplicação indevida ou um reinício/);
});

test('uma reprovação na aula após a atividade já aprovada ainda reinicia o ciclo', () => {
  const approvedActivity = { ...firstClass, date: '17/06/2026 11:00', type: 'Atividade', status: 'Aprovado na Atividade' };
  const failedAdmin = { ...firstClass, date: '17/06/2026 12:00', status: 'Reprovado' };
  const laterActivity = { ...approvedActivity, date: '17/06/2026 12:30' };
  const progression = itemsFor(record, [firstClass, approvedActivity, failedAdmin, laterActivity]).anteriores;
  assert.equal(progression.state, 'review');
  assert.match(progression.detail, /Aguardando nova aprovação/);
});

test('o histórico completo identifica o registro por ID e mostra eventos posteriores sem trocar o ciclo da fiscalização', () => {
  const anchor = { ...firstClass, documentId: 'inicio' };
  const audited = { ...record, documentId: 'fiscalizado' };
  const later = { ...firstClass, documentId: 'posterior', date: '18/06/2026 10:00', status: 'Reprovado' };
  const history = buildHistory(audited, [{ ...anchor }, { ...later }, { ...audited }], [anchor, later]);
  assert.deepEqual(history.map(({ marker }) => marker), ['Posterior à fiscalização', 'Objeto da fiscalização', 'Início do ciclo']);
});

test('o histórico destaca a aplicação de Administração que deixou o ciclo em dúvida', () => {
  const disputed = { ...firstClass, date: '17/06/2026 11:00', status: 'Reprovado' };
  const activity = { ...firstClass, date: '17/06/2026 12:00', type: 'Atividade', status: 'Aprovado na Atividade' };
  const records = [firstClass, disputed, activity];
  const history = buildHistory(record, records, records);
  assert.deepEqual(history.map(({ marker }) => marker), ['Objeto da fiscalização', '', 'Aplicação a conferir', '']);
});
