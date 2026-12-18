import { dayBounds } from './audit.js';
import { normalizeKey } from '../../../cfo-conselho/src/utils/text.js';

const SHEET_URL = 'https://docs.google.com/spreadsheets/d/1zc5NuZyXk1NkhkdvItQ5_rzSyLVhSAFPxA8c_u-c6R0/gviz/tq';
const MACRO_URL = 'https://script.google.com/macros/s/AKfycbzOUTuPtijFEpY8R_vWK_IJ3fsBeeu6HAfai4-STDwHNCbA5Zu5N_diZx-2f-tSULix/exec';
const RANGES = { classes: 'C6:G30', evaluations: 'I6:M30' };

export function parseScheduleDate(cell) {
  const raw = /^Date\((\d{4}),\s*(\d{1,2}),\s*(\d{1,2})\)$/.exec(cell?.v);
  const formatted = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(cell?.f ?? cell?.v ?? '').trim());
  if (!raw && !formatted) return '';
  const [year, month, day] = raw ? [raw[1], Number(raw[2]) + 1, raw[3]] : [formatted[3], formatted[2], formatted[1]];
  const isoDate = `${year}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`;
  try {
    dayBounds(isoDate);
    return isoDate;
  } catch {
    return '';
  }
}

export function parseSchedule(text, kind) {
  const match = /google\.visualization\.Query\.setResponse\((.*)\);\s*$/s.exec(text);
  if (!match) throw new Error('Resposta da escala inválida.');
  const { status, table } = JSON.parse(match[1]);
  if (status !== 'ok' || !Array.isArray(table?.rows)) throw new Error('A planilha não retornou a escala.');
  const value = (cell) => String(cell?.f ?? cell?.v ?? '').trim();
  return table.rows.flatMap(({ c: cells }) => {
    const id = value(cells[0]);
    if (!id) return [];
    return [{ id, kind, nickname: value(cells[1]), date: parseScheduleDate(cells[2]),
      deadline: parseScheduleDate(cells[3]), status: value(cells[4]) }];
  });
}

export async function loadSchedule(kind, request = fetch) {
  const url = new URL(SHEET_URL);
  url.search = new URLSearchParams({ tqx: 'out:json', sheet: 'Escala', range: RANGES[kind] });
  const response = await request(url, { cache: 'no-store' });
  if (!response.ok) throw new Error('Não foi possível carregar a escala.');
  return parseSchedule(await response.text(), kind);
}

export function canRegister(row) {
  return Boolean(row?.id && row.nickname && row.date && !['realizado', 'justificado'].includes(normalizeKey(row.status)));
}

export function isChecklistComplete(checkboxes) {
  const applicable = [...checkboxes].filter((checkbox) => !checkbox.disabled);
  return applicable.length > 0 && applicable.every((checkbox) => checkbox.checked);
}

export async function registerSchedule(row, status, reason = '', request = fetch) {
  if (!canRegister(row) || !['Realizado', 'Justificado'].includes(status)) throw new Error('Esta ordem não pode ser registrada.');
  const justificativa = status === 'Justificado' ? reason.trim() : '';
  if (status === 'Justificado' && !justificativa) throw new Error('Informe o motivo da justificativa.');
  const payload = { nickname: row.nickname, ordem: row.id, status, justificativa };
  const response = await request(MACRO_URL, { method: 'POST', body: JSON.stringify(payload) });
  if (!response.ok) throw new Error(`O macro não confirmou o registro (HTTP ${response.status}).`);
  const result = await response.json();
  if (!result.success) throw new Error(typeof result.message === 'string' ? result.message : 'O macro não confirmou o registro.');
}
