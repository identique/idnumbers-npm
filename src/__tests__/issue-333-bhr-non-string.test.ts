import { PersonalNumber } from '../countries/bhr';
import { parseIdInfo, validateNationalId } from '../index';

describe('Bahrain Personal Number runtime input types (#333)', () => {
  const id = '800101001';
  const info = { yymm: '8001', sn: '0100', checksum: 1 };

  const nonStrings: [string, unknown][] = [
    ['number', Number(id)],
    ['single-element array', [id]],
    ['boxed string', Object(id)],
    ['object with toString', { toString: () => id }],
    ['symbol', Symbol(id)],
    ['null', null],
    ['undefined', undefined],
  ];

  describe.each(nonStrings)('%s', (_label, input) => {
    // Exercise the runtime boundary that untyped JavaScript callers can reach.
    const nonString = input as string;

    it('rejects direct validation', () => {
      expect(PersonalNumber.validate(nonString)).toBe(false);
    });

    it('does not parse directly', () => {
      expect(PersonalNumber.parse(nonString)).toBeNull();
    });

    it('reports invalid format through validateNationalId', () => {
      expect(validateNationalId('BHR', nonString)).toEqual({
        isValid: false,
        countryCode: 'BHR',
        idNumber: input,
        extractedInfo: null,
        reason: 'invalid_format',
      });
    });

    it('reports invalid format through parseIdInfo', () => {
      expect(parseIdInfo('BHR', nonString)).toEqual({
        ok: false,
        countryCode: 'BHR',
        idNumber: input,
        reason: 'invalid_format',
      });
    });
  });

  it('still accepts and parses the equivalent primitive string', () => {
    expect(PersonalNumber.validate(id)).toBe(true);
    expect(PersonalNumber.parse(id)).toEqual(info);
    expect(validateNationalId('BHR', id)).toEqual({
      isValid: true,
      countryCode: 'BHR',
      idNumber: id,
      extractedInfo: info,
    });
    expect(parseIdInfo('BHR', id)).toEqual({ ok: true, countryCode: 'BHR', idNumber: id, info });
  });
});
