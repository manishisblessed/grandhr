import { describe, it, expect } from 'vitest';
import { parseCsv } from '../src/controllers/employee.controller';

describe('parseCsv (bulk import)', () => {
  it('parses a simple CSV with a header row', () => {
    const csv = 'email,firstName,lastName\na@x.com,Alice,Smith\nb@x.com,Bob,Jones';
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({ email: 'a@x.com', firstname: 'Alice', lastname: 'Smith' });
  });

  it('lower-cases headers and trims whitespace', () => {
    const csv = ' Email , FirstName \n  a@x.com , Alice ';
    const rows = parseCsv(csv);
    expect(rows[0].email).toBe('a@x.com');
    expect(rows[0].firstname).toBe('Alice');
  });

  it('handles quoted fields containing commas', () => {
    const csv = 'name,address\n"Smith, Alice","12 Main St, Apt 4"';
    const rows = parseCsv(csv);
    expect(rows[0].name).toBe('Smith, Alice');
    expect(rows[0].address).toBe('12 Main St, Apt 4');
  });

  it('handles escaped double quotes inside quoted fields', () => {
    const csv = 'note\n"She said ""hi"" today"';
    const rows = parseCsv(csv);
    expect(rows[0].note).toBe('She said "hi" today');
  });

  it('skips fully blank lines', () => {
    const csv = 'email\na@x.com\n\n\nb@x.com\n';
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(2);
  });

  it('supports CRLF line endings', () => {
    const csv = 'email,firstName\r\na@x.com,Alice\r\nb@x.com,Bob';
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toEqual({ email: 'b@x.com', firstname: 'Bob' });
  });

  it('returns [] for empty input', () => {
    expect(parseCsv('')).toEqual([]);
  });
});

import { csvCell } from '../src/controllers/reports.controller';

describe('csvCell (report export)', () => {
  it('neutralizes formula-injection prefixes', () => {
    expect(csvCell('=HYPERLINK("http://evil")')).toBe(`"'=HYPERLINK(""http://evil"")"`);
    expect(csvCell('+1+2')).toBe("'+1+2");
    expect(csvCell('@cmd')).toBe("'@cmd");
    expect(csvCell('-2+3')).toBe("'-2+3");
  });

  it('leaves ordinary values untouched', () => {
    expect(csvCell('Alice')).toBe('Alice');
    expect(csvCell(1234.5)).toBe('1234.5');
    expect(csvCell(null)).toBe('');
  });
});
