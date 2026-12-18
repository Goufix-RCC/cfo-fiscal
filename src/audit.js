import { normalizeKey } from '../../../cfo-conselho/src/utils/text.js';
import { OFFICIAL_RANKS } from '../../../cfo-conselho/src/constants/ranks.js';

export const ACTIVITY_FORUM = 'https://www.policiarcc.com/t38888-professor-central-de-atividades';
export const AUDITED_HISTORY_MARKER = 'Objeto da fiscalização';
export const MODULES = [
  'Administração e Tecnologia do Fórum',
  'Ciências Militares',
  'Carreira Militar',
  'Práticas Militares e Legislação',
];

const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
});
const HOUR = 3_600_000;
const CYCLE_WINDOW = 30 * 24 * HOUR;
const ELIGIBLE_RANKS = new Set([...OFFICIAL_RANKS, 'aspirante a oficial', 'analista', 'analista-chefe']);
const LOWER_RANKS = new Set(['soldado', 'cabo', 'sargento', 'subtenente', 'trainee', 'estagiário', 'assistente']);
const BASIC_SPECIALIZATION_EXEMPT_RANKS = new Set(['aspirante', 'aspirante a oficial', 'tenente']);
const SCORE_RULES = new Map([
  [MODULES[0], { minimum: 6, maximum: 6 }],
  [MODULES[1], { minimum: 5, maximum: 5 }],
  [MODULES[2], { minimum: 5, maximum: 5 }],
  [MODULES[3], { minimum: 3, maximum: 4 }],
]);

export function dayBounds(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Informe uma data válida.');
  const calendarDay = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(calendarDay.getTime()) || calendarDay.toISOString().slice(0, 10) !== day) {
    throw new Error('Informe uma data válida.');
  }
  // O importador do CFO interpreta os horários da planilha em UTC−03:00.
  const start = new Date(`${day}T00:00:00-03:00`);
  return { start, end: new Date(start.getTime() + 86_400_000) };
}

function classTime(record) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(record.date ?? '').trim());
  if (match) {
    const [, day, month, year, hours, minutes, seconds = '00'] = match;
    const calendar = `${year}-${month}-${day}T${hours}:${minutes}:${seconds}`;
    const utc = new Date(`${calendar}Z`);
    if (Number.isFinite(utc.getTime()) && utc.toISOString().slice(0, 19) === calendar) return utc.getTime() + 3 * HOUR;
  }
  return record.classDate?.toMillis?.() ?? record.classDate?.getTime?.() ?? NaN;
}

export function formatRecordDate(record) {
  const time = classTime(record);
  return Number.isFinite(time) ? dateFormat.format(time) : record.date || 'Não informado';
}

export function getStudentKey(record) {
  return normalizeKey(record.studentKey) || normalizeKey(record.student);
}

function field(value) {
  const text = String(value ?? '').trim();
  return text === '-' ? '' : text;
}

function isActivity(record) {
  return normalizeKey(record.type) === 'atividade' || / na atividade$/i.test(field(record.status));
}

function failed(record) {
  return /^reprovad[oa]\b/i.test(field(record.status));
}

function passed(record) {
  return /^aprovad[oa]\b/i.test(field(record.status));
}

function check(state, detail) {
  return { state, detail };
}

function checkScore(record, moduleIndex, activity) {
  if (activity) return check('na', 'A pontuação é conferida apenas nas aulas.');
  const rule = SCORE_RULES.get(MODULES[moduleIndex]);
  if (!rule) return check('manual', 'Matéria sem regra de pontuação cadastrada.');

  const { minimum, maximum } = rule;
  const rawScore = field(record.score);
  if (!rawScore) return check('manual', 'Pontuação não registrada na base. Confira a postagem original.');
  const score = Number(rawScore);
  if (!/^\d+$/.test(rawScore) || score > maximum) {
    return check('review', `Pontuação inválida: ${rawScore}. O esperado é um número inteiro de 0 a ${maximum}. Confira a postagem original.`);
  }

  const detail = `Pontuação registrada: ${score}/${maximum}. Mínimo para aprovação: ${minimum}.`;
  if (passed(record) && score < minimum) return check('review', `${detail} Aprovado com nota abaixo do mínimo. Confira a postagem.`);
  if (failed(record) && score === maximum) return check('review', `${detail} Reprovado com nota máxima. Confira a postagem.`);
  if (!passed(record) && !failed(record)) return check('manual', `${detail} Resultado não identificado. Confira a postagem.`);
  return check('confirmed', detail);
}

function combineChecks(...checks) {
  const applicable = checks.filter((item) => item.state !== 'na');
  const state = ['review', 'manual', 'confirmed'].find((candidate) => applicable.some((item) => item.state === candidate));
  return state ? check(state, applicable.map((item) => item.detail).join('\n')) : checks[0];
}

function checkRank(rank) {
  const required = 'Patente mínima: Aspirante a Oficial ou Analista (e superiores).';
  if (!rank) return check('manual', `${required} Confira a patente ou o cargo no RCC System.`);
  const key = normalizeKey(rank);
  const detail = `Patente/cargo na listagem: ${rank}.`;
  if (ELIGIBLE_RANKS.has(key)) return check('confirmed', `${detail} Atende à patente mínima.`);
  if (LOWER_RANKS.has(key)) return check('review', `${detail} ${required}`);
  return check('manual', `${detail} ${required} Confirme a equivalência no RCC System.`);
}

function checkNicks(record, gratifications) {
  if (!gratifications.size) return check('manual', 'Cole uma lista válida para comparar os nicks.');

  const roles = [['Aluno', record.student], ['Professor', record.professor]];
  const matches = roles.map(([role, nick]) => {
    const entry = gratifications.get(normalizeKey(nick));
    return { entry, text: entry ? `${role}: ${entry.nick}` : `${role}: ${field(nick) || 'nick ausente'} não confirmado` };
  });
  return check(matches.every(({ entry }) => entry) ? 'confirmed' : 'review', matches.map(({ text }) => text).join(' • '));
}

function matchesStage(record, name, activity = false) {
  return normalizeKey(record.class) === normalizeKey(name) && isActivity(record) === activity;
}

function isAdminActivity(record) {
  return matchesStage(record, MODULES[0], true);
}

function hasApprovedAdminActivity(records, approval, before = Infinity) {
  return records.some((entry) => isAdminActivity(entry) && passed(entry) &&
    classTime(entry) > classTime(approval) && classTime(entry) < before);
}

function findCycle(previous, time, auditingAdminActivity) {
  if (!previous) return { issue: check('manual', 'Histórico do aluno ou horário da aula indisponível para identificar o ciclo do CFO.') };

  const recentResults = previous.filter((entry) => classTime(entry) >= time - CYCLE_WINDOW &&
    matchesStage(entry, MODULES[0]) && (passed(entry) || failed(entry)));
  const latest = recentResults.at(-1);
  if (!latest) return { issue: check('review', 'Sem aprovação na aula de Administração nos 30 dias anteriores a este registro.') };

  const latestTime = classTime(latest);
  if (recentResults.some((entry) => classTime(entry) === latestTime && passed(entry) !== passed(latest))) {
    return { issue: check('manual', `Há resultados conflitantes na aula de Administração em ${formatRecordDate(latest)}. Confira qual foi o último resultado.`) };
  }
  if (failed(latest)) {
    const earlierApproval = recentResults.findLast((entry) => passed(entry) && classTime(entry) < latestTime);
    const activityAfterFailure = auditingAdminActivity || previous.some((entry) =>
      isAdminActivity(entry) && classTime(entry) > latestTime);
    if (earlierApproval && activityAfterFailure && !hasApprovedAdminActivity(previous, earlierApproval, latestTime)) {
      const professor = field(latest.professor) || field(latest.professorKey);
      const application = `${formatRecordDate(latest)}${professor ? ` por ${professor}` : ''}`;
      return { disputed: latest, issue: check('manual', `A aula de Administração já constava como aprovada em ${formatRecordDate(earlierApproval)}. Depois, houve outra aula registrada em ${application}, quando a atividade ainda estava pendente, e o histórico seguiu com a atividade. Confira se essa aula foi uma aplicação indevida ou um reinício do CFO.`) };
    }
    return { restart: latest, issue: check('review', `Novo ciclo identificado pela reprovação na aula de Administração em ${formatRecordDate(latest)}. Aguardando nova aprovação para validar as etapas seguintes.`) };
  }

  return { anchor: latest, records: previous.filter((entry) => entry === latest || classTime(entry) > latestTime) };
}

function cycleForRecord(record, history) {
  const time = classTime(record);
  const previous = Number.isFinite(time) ? history?.filter((entry) => classTime(entry) < time)
    .sort((left, right) => classTime(left) - classTime(right)) : undefined;
  return findCycle(previous, time, isAdminActivity(record));
}

function sameRecord(left, right) {
  return left === right || Boolean(left?.documentId && left.documentId === right?.documentId);
}

export function buildHistory(record, history, auditHistory) {
  const cycle = cycleForRecord(record, auditHistory);
  const time = classTime(record);
  const records = [...(history ?? [])];
  if (!records.some((entry) => sameRecord(entry, record))) records.push(record);

  return records.sort((left, right) => (classTime(right) || -Infinity) - (classTime(left) || -Infinity)).map((entry) => ({
    record: entry,
    title: MODULES.find((name) => normalizeKey(name) === normalizeKey(entry.class)) || field(entry.class) || 'Matéria não informada',
    result: passed(entry) ? 'approved' : failed(entry) ? 'failed' : '',
    activity: isActivity(entry),
    notes: field(entry.comments),
    marker: sameRecord(entry, record) ? AUDITED_HISTORY_MARKER :
      sameRecord(entry, cycle.anchor) ? 'Início do ciclo' :
        sameRecord(entry, cycle.disputed) ? 'Aplicação a conferir' :
          sameRecord(entry, cycle.restart) ? 'Reinício do ciclo' :
            classTime(entry) > time ? 'Posterior à fiscalização' : '',
  }));
}

function checkPrevious(moduleIndex, activity, cycle) {
  if (moduleIndex === -1) return check('manual', 'Matéria não reconhecida na sequência do CFO.');
  const required = MODULES.slice(0, moduleIndex === 0 && activity ? 1 : moduleIndex)
    .map((name) => ({ name, activity: false }));
  if (moduleIndex > 0) required.splice(1, 0, { name: MODULES[0], activity: true });
  if (!required.length) return check('na', 'Primeira aula da sequência do CFO.');
  if (cycle.issue) return cycle.issue;

  let after = -Infinity;
  for (const stage of required) {
    const approvals = cycle.records.filter((entry) => matchesStage(entry, stage.name, stage.activity) && passed(entry));
    const label = `${stage.activity ? 'atividade' : 'aula'} de ${stage.name}`;
    if (!approvals.length) return check('review', `Sem aprovação anterior registrada em: ${label}, no ciclo iniciado em ${formatRecordDate(cycle.anchor)}.`);
    const next = approvals.find((entry) => classTime(entry) > after);
    if (!next) return check('review', `A aprovação na ${label} está fora da ordem das etapas do CFO.`);
    after = classTime(next);
  }

  return check('confirmed', `As aprovações exigidas estão na ordem do ciclo iniciado em ${formatRecordDate(cycle.anchor)}.`);
}

function formatElapsed(milliseconds) {
  const totalMinutes = Math.floor(milliseconds / 60_000);
  return `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}min`;
}

function checkIntervals(record, moduleIndex, previous) {
  const precedingClass = MODULES[moduleIndex - 1];
  const approval = previous.findLast((entry) => matchesStage(entry, precedingClass) && passed(entry));
  const lastAttempt = previous.findLast((entry) => matchesStage(entry, MODULES[moduleIndex]));
  if (lastAttempt && failed(lastAttempt) && (!approval || classTime(lastAttempt) > classTime(approval))) {
    return check('confirmed', `Reaplicação da mesma aula após reprovação em ${formatRecordDate(lastAttempt)}: dispensada dos intervalos de 1h e 12h.`);
  }
  if (!approval) return check('manual', `Sem aprovação anterior em ${precedingClass} para calcular os intervalos.`);

  const elapsed = classTime(record) - classTime(approval);
  const interval = `${formatElapsed(elapsed)} desde a aprovação em ${precedingClass} (${formatRecordDate(approval)}).`;
  const unmet = [];
  if (elapsed < HOUR) unmet.push('A espera mínima é de 1h.');
  const professor = normalizeKey(record.professorKey) || normalizeKey(record.professor);
  const previousProfessor = normalizeKey(approval.professorKey) || normalizeKey(approval.professor);
  const unknownProfessor = elapsed < 12 * HOUR && (!professor || !previousProfessor);
  if (elapsed < 12 * HOUR && !unknownProfessor && professor === previousProfessor) {
    unmet.push('O mesmo professor deve aguardar 12h.');
  }
  const rotation = unknownProfessor ? 'Confira quem aplicou a aula anterior para validar a regra de 12h.'
    : elapsed < 12 * HOUR && professor !== previousProfessor ? `A aula anterior foi com outro professor: ${approval.professor || approval.professorKey}.` : '';
  return check(unmet.length ? 'review' : unknownProfessor ? 'manual' : 'confirmed', [interval, ...unmet, rotation].filter(Boolean).join(' '));
}

function checkRetake(previous) {
  const lastActivity = previous.findLast((entry) => matchesStage(entry, MODULES[0], true));
  if (!lastActivity) return check('na', 'Não há atividade anterior registrada neste ciclo.');

  const interveningRecords = previous.filter((entry) =>
    matchesStage(entry, MODULES[0]) && classTime(entry) >= classTime(lastActivity));
  const repeatedClass = interveningRecords.findLast((entry) =>
    normalizeKey(entry.type) === 'aula' && classTime(entry) > classTime(lastActivity));
  if (repeatedClass) {
    return check('confirmed', `A aula de Administração também foi refeita em ${formatRecordDate(repeatedClass)}.`);
  }
  if (interveningRecords.length) {
    return check('manual', 'Há registro de Administração no mesmo horário da tentativa anterior ou sem tipo de aplicação confirmado. Confira se a aula também foi refeita.');
  }
  if (!failed(lastActivity)) {
    return check('review', 'Apenas a atividade foi refeita no histórico, mas a tentativa anterior não consta como reprovada.');
  }
  return check('confirmed', `Apenas a atividade foi refeita: houve reprovação em ${formatRecordDate(lastActivity)}.`);
}

export function buildChecklist(record, history, gratifications) {
  const moduleIndex = MODULES.findIndex((name) => normalizeKey(name) === normalizeKey(record.class));
  const activity = isActivity(record);
  const adminActivity = moduleIndex === 0 && activity;
  const unclearActivity = moduleIndex === -1 || (moduleIndex === 0 && !activity && normalizeKey(record.type) !== 'aula');
  const cycle = cycleForRecord(record, history);
  const rank = gratifications.get(normalizeKey(record.student))?.rank;
  const repeatedAdminClass = moduleIndex === 0 && !unclearActivity && !activity && cycle.anchor &&
    !hasApprovedAdminActivity(cycle.records, cycle.anchor);
  const progression = repeatedAdminClass
    ? check('manual', `O aluno já tinha aprovação na aula de Administração em ${formatRecordDate(cycle.anchor)}, e a atividade ainda estava pendente. Confira se esta nova aula deveria ter sido uma aplicação da atividade.`)
    : checkPrevious(moduleIndex, activity, cycle);
  const progressionWithIntervals = !activity && moduleIndex > 0 && cycle.records
    ? combineChecks(progression, checkIntervals(record, moduleIndex, cycle.records)) : progression;
  const comments = field(record.comments);
  const submission = field(record.activitySubmission);
  const forumCheck = (detail) => ({ ...check('manual', detail), link: ACTIVITY_FORUM });
  const notActivity = check('na', 'Item exclusivo da atividade de Administração e Tecnologia do Fórum.');
  const failedOrUnknown = failed(record) || !passed(record);

  return [
    ['requisitos', 'O aluno tem a patente ou o cargo mínimo para realizar o curso', checkRank(rank)],
    ['especializacao', 'O aluno tem Especialização Básica aprovada', BASIC_SPECIALIZATION_EXEMPT_RANKS.has(normalizeKey(rank))
      ? check('na', 'Patente dispensada da conferência de Especialização Básica.')
      : check('manual', 'Confira a aprovação em Especialização Básica no RCC System.')],
    ['anteriores', repeatedAdminClass ? 'Aula de Administração reaplicada com atividade pendente' :
      !activity && moduleIndex > 0 ? 'Ordem das aulas e intervalos entre aplicações' : 'Aprovação nas etapas anteriores', progressionWithIntervals],
    ['nicks', 'Os nicks do aluno e do professor conferem com o RCC System', checkNicks(record, gratifications)],
    ['pontuacao', 'Pontuação e resultado da aula', checkScore(record, moduleIndex, activity)],
    ['horarios', 'Início, término e duração estão corretos', activity ? check('na', 'Registro de atividade, sem duração de aula.') : check('manual',
      `Horário disponível: ${formatRecordDate(record)}. A base não distingue início e término; confira a duração no registro original.`)],
    ['reaplicacao', 'Reaplicação de Administração',
      adminActivity && cycle.records ? checkRetake(cycle.records) : unclearActivity ? check('manual', 'Confirme se o registro é de uma reaplicação da atividade de Administração.') : notActivity],
    ['postagem', 'Postagem e correção da atividade no subfórum', adminActivity || unclearActivity ? forumCheck([
      submission ? `Envio registrado: ${submission}.` : '',
      'Confira a postagem e a correção no subfórum.',
      failedOrUnknown ? 'Se houve reprovação, confira se o motivo foi informado no tópico.' : '',
    ].filter(Boolean).join(' ')) : notActivity],
    ['observacoes', 'As observações foram conferidas', comments && !/^sem observaç(?:ão|ões)\.?$/i.test(comments)
      ? check('manual', comments) : check('confirmed', 'Não há observações no registro.')],
  ];
}
