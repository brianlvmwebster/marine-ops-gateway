export const maxROExportBytes = 64 * 1024 * 1024;
export const maxROUploadBytes = 28 * 1024 * 1024;
export const maxROExportRows = 120_000;
export type ROExportKind = 'ros' | 'jobs';
export type ROExportRow = Record<string, string>;
export type ROExportBundle = Record<ROExportKind, ROExportRow[]>;
export const roColumns = {
  ros: ['Repair Order', 'Status', 'RO Status', 'Date Created', 'Date & Time Promised', 'Repair Order Notes', 'RO Category', 'Customer First Name', 'Customer Last Name', 'Customer Phone 1', 'Customer Search Name'],
  jobs: ['Repair Order', 'Job ID', 'Job Description', 'Customer Approval', 'Job Notes', 'Job Status', 'Job Title'],
} as const;

export const optionalROColumns = ['RO Category', 'Customer First Name', 'Customer Last Name', 'Customer Phone 1', 'Customer Search Name'];

export function roExportRows(rows: unknown[][], kind: ROExportKind): ROExportRow[] {
  const required = roColumns[kind].filter(column => !optionalROColumns.includes(column));
  const headerIndex = rows.slice(0, 10).findIndex(row => required.every(column => row.some(cell => String(cell).trim() === column)));
  if (headerIndex < 0) throw new Error(`The ${kind === 'ros' ? 'ROs' : 'RO Jobs'} export headings were not found. Choose the matching Lightspeed export.`);
  const headings = rows[headerIndex].map(cell => String(cell).trim());
  const columns = roColumns[kind].filter(column => headings.includes(column));
  if (columns.some(column => headings.indexOf(column) !== headings.lastIndexOf(column))) throw new Error('The export has duplicate required headings.');
  const result: ROExportRow[] = [];
  const seen = new Set<string>();
  for (const cells of rows.slice(headerIndex + 1)) {
    const row = Object.fromEntries(columns.map(column => [column, String(cells[headings.indexOf(column)] ?? '').trim()]));
    if (!row['Repair Order'] || /^(Repair Orders?|RO Jobs?|RO Units?):/i.test(row['Repair Order'])) continue;
    if (!/^-?\d{1,100}$/.test(row['Repair Order'])) throw new Error('The export contains an invalid repair order number.');
    if (Object.values(row).some(value => value.length > 10000)) throw new Error('An export field exceeds 10,000 characters.');
    // Joined Lightspeed reports repeat identical source rows. Remove only exact
    // duplicates before upload; differing rows with the same identity must remain conflicts.
    const signature = JSON.stringify(row);
    if (seen.has(signature)) continue;
    seen.add(signature);
    result.push(row);
    if (result.length > maxROExportRows) throw new Error('The export exceeds 120,000 rows.');
  }
  if (!result.length) throw new Error('The export contains no repair order rows.');
  return result;
}
