/** Issue #340: keep the Python pin and representative shared-corpus regressions in sync. */
import { readFileSync } from 'fs';
import { join } from 'path';
import { validateNationalId } from '../index';

const ROOT = join(__dirname, '..', '..');
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');
const corpus = JSON.parse(read('parity/corpus.json')) as Record<string, string[]>;

describe('issue #340: released Python parity pin', () => {
  it('uses the same full Python commit in CI and the local reproduction instructions', () => {
    const workflow = read('.github/workflows/ci.yml');
    const pin = workflow.match(/^\s+PYTHON_IDNUMBERS_SHA: ([0-9a-f]{40})$/m)?.[1];

    expect(pin).toBeDefined();
    expect(workflow).toContain('ref: ${{ env.PYTHON_IDNUMBERS_SHA }}');
    expect(read('docs/PARITY.md')).toContain('python_sha=' + pin);
  });
});

const WITNESSES: ReadonlyArray<[string, string, boolean]> = [
  ['CAN', '023-456-783', false],
  ['CAN', '223-456-781', true],
  ['CAN', '823-456-785', false],
  ['CAN', '923-456-784', true],
  ['FIN', '131052-001W', false],
  ['FIN', '131052-002X', true],
  ['FIN', '131052-899V', true],
  ['FIN', '131052-900W', false],
  ['FIN', '010100A002H', true],
  ['FRA', '145080012304555', false],
  ['FRA', '145089512304512', true],
  ['FRA', '145089612304582', true],
  ['FRA', '145089612304583', false],
  ['IDN', '9301010101900001', false],
  ['IDN', '9301060101900000', false],
  ['IDN', '9301063104900001', false],
  // Synthetic source witnesses: Python 1.24.0 tests/nationalid/test_ISL.py, WITHOUT_CHECK_DIGIT.
  ['ISL', '020980-4299', true],
  ['ISL', '040404-4400', true],
  ['ISL', '100514-8220', true],
  ['ISL', '241219-8560', true],
  ['ISL', '281191-3049', true],
  ['ISL', '300322-8340', true],
  ['ISL', '310274-0899', false],
  ['ISL', '290200-0008', false],
  ['ISL', '290204-0008', true],
  ['LVA', '010100-21230', true],
  ['LVA', '010100-21231', false],
  ['LVA', '329999-99990', true],
  ['LVA', '329999-99999', true],
  ['LVA', '399999-99999', true],
  ['LVA', '400100-11237', false],
  ['NLD', '123456782', true],
  ['NLD', '1234.56.782', true],
  ['NLD', '1234.56782', true],
  ['NLD', '123456.782', true],
];

describe('issue #340: shared corpus witnesses', () => {
  it.each(WITNESSES)(
    '%s retains %s as a seed with expected TS validity %s',
    (code, seed, valid) => {
      expect(corpus[code]).toContain(seed);
      expect(validateNationalId(code, seed).isValid).toBe(valid);
    }
  );

  it.each([
    ['930106', '930305'],
    ['940101', '940805'],
    ['950101', '950832'],
    ['960101', '967110'],
  ])('IDN includes endpoints %s–%s and a female leap-day control', (first, last) => {
    for (const seed of [first + '0101900001', last + '0101900001', first + '6902000001']) {
      expect(corpus.IDN).toContain(seed);
      expect(validateNationalId('IDN', seed).isValid).toBe(true);
    }
  });
});
