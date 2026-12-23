import { describe, it, expect } from 'vitest';
import { parseBarcodeLine, buildEanVariations, isValidGtinChecksum } from './barcodeParser';

describe('barcodeParser', () => {
  it('valida dígito verificador EAN-13', () => {
    expect(isValidGtinChecksum('7894900011517')).toBe(true); // Coca-Cola 350ml
    expect(isValidGtinChecksum('7894900011518')).toBe(false);
  });

  it('extrai EAN-13 + preço padrão', () => {
    const res = parseBarcodeLine('7896004400913 R$ 5,99');
    expect(res).not.toBeNull();
    expect(res?.ean).toBe('7896004400913');
    expect(res?.price).toBe('5,99');
    expect(res?.description).toBeNull();
    expect(res?.wasTruncatedFromLongCode).toBe(false);
  });

  it('extrai EAN quando há número de item na frente', () => {
    const res = parseBarcodeLine('14 - 7894900011517 R$ 4,50');
    expect(res).not.toBeNull();
    expect(res?.ean).toBe('7894900011517');
    expect(res?.price).toBe('4,50');
  });

  it('preserva descrição quando enviada junto com código de barras', () => {
    const res = parseBarcodeLine('7894900011517 COCA COLA LATA 350ML 4,99');
    expect(res).not.toBeNull();
    expect(res?.ean).toBe('7894900011517');
    expect(res?.price).toBe('4,99');
    expect(res?.description).toBe('COCA COLA LATA 350ML');
  });

  it('trata código concatenado longo de 25 dígitos (bug do print)', () => {
    const res = parseBarcodeLine('6183416161581001003004990');
    expect(res).not.toBeNull();
    expect(res?.ean.length).toBe(13);
    expect(res?.wasTruncatedFromLongCode).toBe(true);
    expect(res?.price).toBe('49,90');
  });

  it('retorna null para descrição pura sem código de barras', () => {
    expect(parseBarcodeLine('Coca Cola 2L R$ 8,99')).toBeNull();
    expect(parseBarcodeLine('Arroz Tio João 5kg 27,90')).toBeNull();
  });

  it('gera variações de padding sem duplicatas', () => {
    const vars = buildEanVariations('07894900011517');
    expect(vars).toContain('07894900011517');
    expect(vars).toContain('7894900011517');
  });
});
