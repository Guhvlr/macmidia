import type { SupabaseClient } from '@supabase/supabase-js';
import type { ProductItem } from '../store/useOfferStore';
import { getImageUrl } from '@/lib/ean';

export interface ParsedBarcodeLine {
  original: string;
  ean: string;
  price: string | null;
  suffix: string;
  description: string | null;
  wasTruncatedFromLongCode: boolean;
}

/**
 * Valida o dígito verificador de um código EAN-13 / EAN-8 / UPC-12 / GTIN-14.
 */
export function isValidGtinChecksum(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  if (![8, 12, 13, 14].includes(digits.length)) return false;

  const nums = digits.split('').map(Number);
  const checkDigit = nums[nums.length - 1];
  let sum = 0;
  // Da direita para a esquerda (excluindo o dígito verificador), pesos alternam 3, 1, 3, 1...
  for (let i = nums.length - 2, pos = 0; i >= 0; i--, pos++) {
    sum += nums[i] * (pos % 2 === 0 ? 3 : 1);
  }
  const expected = (10 - (sum % 10)) % 10;
  return expected === checkDigit;
}

/**
 * Quando um leitor/planilha/IA concatena um código de barras com outros números
 * (ex: 6183416161581001003004990 -> 25 dígitos), tenta extrair o EAN real (13 ou 14 dígitos).
 */
function extractEanFromLongDigits(digits: string): { ean: string; embeddedPrice: string | null } {
  // 1. Procura EAN-13 brasileiro (789/790) válido dentro da sequência
  for (let i = 0; i <= digits.length - 13; i++) {
    const sub = digits.slice(i, i + 13);
    if ((sub.startsWith('789') || sub.startsWith('790')) && isValidGtinChecksum(sub)) {
      return { ean: sub, embeddedPrice: tryExtractEmbeddedPrice(digits, i + 13) };
    }
  }

  // 2. Procura qualquer EAN-13 com dígito verificador válido
  for (let i = 0; i <= digits.length - 13; i++) {
    const sub = digits.slice(i, i + 13);
    if (isValidGtinChecksum(sub)) {
      return { ean: sub, embeddedPrice: tryExtractEmbeddedPrice(digits, i + 13) };
    }
  }

  // 3. Fallback: primeiros 13 dígitos (padrão EAN-13)
  return {
    ean: digits.slice(0, 13),
    embeddedPrice: tryExtractEmbeddedPrice(digits, 13),
  };
}

function tryExtractEmbeddedPrice(digits: string, startAfterEan: number): string | null {
  const tail = digits.slice(startAfterEan);
  if (tail.length < 5) return null;
  // Muitas etiquetas concatenadas terminam com 5 ou 6 dígitos de centavos (ex: 004990 -> 49,90)
  const last6 = tail.slice(-6);
  if (/^0{1,4}\d{2,5}$/.test(last6)) {
    const cents = parseInt(last6, 10);
    if (cents >= 50 && cents <= 99999) {
      return (cents / 100).toFixed(2).replace('.', ',');
    }
  }
  return null;
}

/**
 * Detecta se uma linha de entrada contém código de barras (8 a 14 dígitos, ou código longo >14 dígitos)
 * e extrai EAN, preço, unidade e descrição de forma 100% determinística (sem passar por IA).
 * Retorna `null` se a linha for descrição pura sem código de barras.
 */
export function parseBarcodeLine(rawLine: string): ParsedBarcodeLine | null {
  const original = rawLine.trim();
  if (!original) return null;

  // Ignora preço explícito antes de procurar tokens de código de barras
  // Extrai último preço explícito da linha (ex: R$ 49,90 ou 49.90)
  const priceMatches = [...original.matchAll(/(?:R\$\s*)?(\d{1,5}[,.]\d{2})(?!\d)/gi)];
  const lastPriceMatch = priceMatches.length > 0 ? priceMatches[priceMatches.length - 1] : null;
  let price: string | null = lastPriceMatch ? lastPriceMatch[1].replace('.', ',') : null;

  // Remove numeração inicial de lista apenas para inspeção (ex: "14 - 789...", "14. 789...", "• 789...")
  const withoutListPrefix = original
    .replace(/^\s*(?:[•*-]\s*|\d{1,3}\s*[.)\-–—]\s+)/, '')
    .trim();

  // Procura token numérico de código de barras (8+ dígitos contínuos)
  // Aceita também código separado por espaços/hífens no início se formar 8-14 dígitos (ex: "789 6004 400913")
  let rawToken: string | null = null;
  let rawTokenInOriginal: string | null = null;

  const contiguousMatches = [...withoutListPrefix.matchAll(/(?<![\d,.])(\d{8,30})(?![\d,.])/g)];
  if (contiguousMatches.length > 0) {
    // Prefere token de 13 dígitos válido, depois 12-14, depois 8, depois o primeiro longo
    const scored = contiguousMatches.map(m => {
      const val = m[1];
      let score = 0;
      if (val.length === 13 && (val.startsWith('789') || val.startsWith('790')) && isValidGtinChecksum(val)) score = 100;
      else if (val.length === 13 && isValidGtinChecksum(val)) score = 90;
      else if (val.length >= 12 && val.length <= 14) score = 80;
      else if (val.length === 8 && isValidGtinChecksum(val)) score = 70;
      else if (val.length >= 8 && val.length <= 14) score = 60;
      else if (val.length > 14) score = 50;
      return { val, score };
    });
    scored.sort((a, b) => b.score - a.score);
    rawToken = scored[0].val;
    rawTokenInOriginal = rawToken;
  }

  if (!rawToken) return null;

  let ean = rawToken;
  let wasTruncatedFromLongCode = false;

  if (rawToken.length > 14) {
    const extracted = extractEanFromLongDigits(rawToken);
    ean = extracted.ean;
    wasTruncatedFromLongCode = true;
    if (!price && extracted.embeddedPrice) {
      price = extracted.embeddedPrice;
    }
  }

  // Detecta unidade/sufixo na linha
  const lower = original.toLowerCase();
  let suffix = 'cada';
  if (/\b(kg|kilo|kilos)\b/i.test(lower)) {
    suffix = 'KG';
  }

  // Extrai descrição se o cliente tiver enviado texto além do código e do preço
  let desc = withoutListPrefix;
  if (rawTokenInOriginal) {
    desc = desc.replace(rawTokenInOriginal, ' ');
  }
  if (lastPriceMatch) {
    const idx = desc.lastIndexOf(lastPriceMatch[0]);
    if (idx !== -1) {
      desc = desc.slice(0, idx) + ' ' + desc.slice(idx + lastPriceMatch[0].length);
    }
  }
  // Remove separadores soltos e sufixo isolado no final
  desc = desc
    .replace(/^\s*[-–—|/:]+\s*/, '')
    .replace(/\s*[-–—|/:]+\s*$/, '')
    .replace(/\b(?:R\$|cada|unid|uni|un|kg)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Só considera descrição válida se sobrar pelo menos 2 letras reais
  const cleanDescription = /[a-zA-ZÀ-ÿ]{2,}/.test(desc) ? desc : null;

  return {
    original,
    ean,
    price,
    suffix,
    description: cleanDescription,
    wasTruncatedFromLongCode,
  };
}

/**
 * Gera variações de padding padrão de EAN (8, 12, 13, 14 dígitos e sem zeros à esquerda).
 */
export function buildEanVariations(ean: string): string[] {
  const clean = (ean || '').replace(/[^0-9]/g, '');
  if (!clean) return [];
  const stripped = clean.replace(/^0+/, '') || '0';
  const candidates = [
    clean,
    stripped,
    stripped.length <= 8 ? stripped.padStart(8, '0') : '',
    stripped.length <= 12 ? stripped.padStart(12, '0') : '',
    stripped.length <= 13 ? stripped.padStart(13, '0') : '',
    stripped.length <= 14 ? stripped.padStart(14, '0') : '',
  ];
  return Array.from(new Set(candidates.filter(v => v.length > 0)));
}

/**
 * Busca um produto diretamente no banco `products` pelo EAN (sem IA) seguindo a prioridade:
 * 1. Cliente ativo -> 2. Global -> 3. Outro cliente -> 4. Não cadastrado (sem URL quebrada).
 */
export async function lookupBarcodeProduct(
  parsed: ParsedBarcodeLine,
  clientName: string | null,
  supabase: SupabaseClient,
  idx: number
): Promise<ProductItem> {
  const variations = buildEanVariations(parsed.ean);
  const orFilter = variations.map(v => `ean.eq."${v}"`).join(',');

  let candidates: any[] = [];
  if (orFilter) {
    const { data, error } = await supabase.from('products').select('*').or(orFilter);
    if (error) {
      console.error('[Barcode Lookup Error]', error);
    } else if (Array.isArray(data)) {
      candidates = data;
    }
  }

  const formattedPrice = parsed.price ? `R$ ${parsed.price.replace('.', ',')}` : 'R$ 0,00';
  const id = `item-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 9)}`;

  if (candidates.length === 0) {
    const warning = parsed.wasTruncatedFromLongCode
      ? 'Código longo detectado (extraídos 13 dígitos) e não encontrado no banco. Confira o EAN ou cadastre o produto.'
      : 'Produto não cadastrado. Adicione uma foto para criar o cadastro.';

    return {
      id,
      name: parsed.description || parsed.ean,
      ean: parsed.ean,
      price: formattedPrice,
      suffix: parsed.suffix,
      images: [], // Nunca gera URL falsa (evita "Link Quebrado")
      confidence: 'none',
      confidence_reason: 'Código de barras não encontrado no banco',
      warning,
      mode: 'barcode',
      client_name: clientName || undefined,
    };
  }

  const normClient = (clientName || '').trim().toUpperCase();
  const localMatch = normClient
    ? candidates.filter(c => (c.client_name || '').trim().toUpperCase() === normClient)
    : [];
  const globalMatch = candidates.filter(c => !c.client_name);
  const otherMatch = candidates.filter(
    c => c.client_name && (c.client_name || '').trim().toUpperCase() !== normClient
  );

  let selectedMatch: any = null;
  let confidence: ProductItem['confidence'] = 'exact';
  let warning: string | undefined;

  if (localMatch.length > 0) {
    selectedMatch = localMatch[0];
    if (localMatch.length > 1) {
      confidence = 'medium';
      warning = '⚠ Código duplicado no cliente ativo. Escolha a variação correta.';
    }
  } else if (globalMatch.length > 0) {
    selectedMatch = globalMatch[0];
    if (globalMatch.length > 1) {
      confidence = 'medium';
      warning = '⚠ Este código possui variações cadastradas';
    }
  } else if (otherMatch.length > 0) {
    selectedMatch = otherMatch[0];
    confidence = 'low';
    warning =
      otherMatch.length > 1
        ? '⚠ Este código possui variações em outros clientes'
        : `Produto encontrado no cliente: ${otherMatch[0].client_name}`;
  }

  let images: string[] = [];
  if (selectedMatch?.image_path) {
    images = [
      `https://ebvvmddizsggrqasnnvv.supabase.co/storage/v1/object/public/product-images/${selectedMatch.image_path}`,
    ];
  } else if (selectedMatch?.ean) {
    const url = getImageUrl(selectedMatch.ean, selectedMatch.client_name);
    if (url) images = [url];
  }

  return {
    id,
    name: parsed.description || selectedMatch.name || parsed.ean,
    ean: selectedMatch.ean || parsed.ean,
    price: formattedPrice,
    suffix: selectedMatch.unit || parsed.suffix,
    images,
    brand: selectedMatch.brand,
    line: selectedMatch.line,
    category: selectedMatch.category,
    confidence,
    confidence_reason: 'Código de barras localizado diretamente no banco',
    warning,
    mode: 'barcode',
    client_name: selectedMatch.client_name || undefined,
  };
}
