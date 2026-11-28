import { read, utils } from 'xlsx';
import { maxROExportRows, roExportRows, type ROExportKind } from './roExport';
self.onmessage = ({ data }: MessageEvent<{ bytes: ArrayBuffer; kind: ROExportKind }>) => {
  try {
    const bytes = new Uint8Array(data.bytes);
    if (!(bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0)
        && !(bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4)) throw Error('Choose an Excel export (.xls or .xlsx).');
    const book = read(bytes, { sheets: 0, dense: true, sheetRows: maxROExportRows + 101, cellFormula: false, cellHTML: false });
    const sheet = book.Sheets[book.SheetNames[0]];
    if (!sheet) throw Error('The workbook has no worksheet.');
    const range = utils.decode_range(sheet['!fullref'] ?? sheet['!ref'] ?? 'A1');
    if (range.e.r >= maxROExportRows + 100 || range.e.c >= 128) throw Error('The workbook exceeds supported dimensions.');
    self.postMessage({ rows: roExportRows(utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' }), data.kind) });
  } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : 'The export could not be read.' }); }
};
