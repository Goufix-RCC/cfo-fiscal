// Propriedades do script: BOLETIM_SPREADSHEET_ID e BOLETIM_SHEET_NAME.
const BOLETIM_FIELDS = [
  ['nickname', 'Nickname'],
  ['infrator', 'Infrator'],
  ['cargo', 'Cargo', ['Avaliador', 'Professor']],
  ['data', 'Data'],
  ['infracao', 'Infração', ['Abandono de Dever/Negligência', 'Aplicação Errônea', 'Erros de Postagem']],
  ['descricao', 'Descrição'],
  ['comprovacao', 'Comprovação'],
  ['punicao', 'Punição', ['Advertência Verbal', 'Medalhas Efetivas Negativas', 'Advertência Interna', 'Rebaixamento']],
  ['reincidencia', 'Reincidência', ['Sim', 'Não']],
];

function doPost(event) {
  try {
    let fields;
    try {
      fields = JSON.parse(event?.postData?.contents || '');
    } catch {
      throw new Error('Envie um objeto JSON com os campos do boletim.');
    }
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
      throw new Error('Envie um objeto JSON com os campos do boletim.');
    }

    const properties = PropertiesService.getScriptProperties();
    const spreadsheetId = properties.getProperty('BOLETIM_SPREADSHEET_ID');
    const sheetName = properties.getProperty('BOLETIM_SHEET_NAME');
    if (!spreadsheetId || !sheetName) {
      throw new Error('Configure BOLETIM_SPREADSHEET_ID e BOLETIM_SHEET_NAME.');
    }
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const sheet = spreadsheet.getSheetByName(sheetName);
    if (!sheet) throw new Error(`A aba ${sheetName} não foi encontrada.`);

    const values = new Map([['Carimbo de data/hora', new Date()]]);
    for (const [key, title, options] of BOLETIM_FIELDS) {
      const entry = typeof fields[key] === 'string' ? fields[key].trim() : '';
      if (!entry) throw new Error(`Preencha o campo ${title}.`);
      if (options && !options.includes(entry)) throw new Error(`Opção inválida para ${title}.`);
      values.set(title, key === 'data' ? parseBoletimDate(entry, spreadsheet.getSpreadsheetTimeZone())
        : entry.startsWith('=') ? `'${entry}` : entry);
    }

    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      const lastColumn = sheet.getLastColumn();
      if (!lastColumn) throw new Error('A aba do boletim não tem cabeçalhos.');
      const [headers] = sheet.getRange(1, 1, 1, lastColumn).getDisplayValues();
      const normalizedHeaders = headers.map(normalizeBoletimHeader);
      const row = Array(lastColumn).fill('');
      for (const [title, value] of values) {
        const header = normalizeBoletimHeader(title);
        const columnIndex = normalizedHeaders.indexOf(header);
        if (columnIndex === -1 || columnIndex !== normalizedHeaders.lastIndexOf(header)) {
          throw new Error(`A aba deve ter exatamente uma coluna "${title}" na linha 1.`);
        }
        row[columnIndex] = value;
      }
      const rowNumber = sheet.getLastRow() + 1;
      if (rowNumber > sheet.getMaxRows()) sheet.insertRowsAfter(rowNumber - 1, 1);
      sheet.getRange(rowNumber, 1, 1, lastColumn).setValues([row]);
      SpreadsheetApp.flush();
      return boletimJson({ success: true, rowNumber });
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    return boletimJson({ success: false, message: error.message });
  }
}

function normalizeBoletimHeader(header) {
  return header.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toLowerCase();
}

function parseBoletimDate(value, timezone) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Use AAAA-MM-DD no campo Data.');
  const date = Utilities.parseDate(value, timezone, 'yyyy-MM-dd');
  if (Utilities.formatDate(date, timezone, 'yyyy-MM-dd') !== value) throw new Error('Data inválida.');
  return date;
}

function boletimJson(result) {
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}
