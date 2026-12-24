// =====================================================
// AI Correction: V4 Híbrida (2 Etapas)
// =====================================================
// Etapa 1: Leitura cega em lotes de 3 artes com gpt-4.1-mini (fallback Claude)
// Etapa 2: Conferência rigorosa da transcrição vs pedido com Claude Sonnet
// Deploy: supabase functions deploy ai-correction --no-verify-jwt
// =====================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const CLAUDE_MODEL_CANDIDATES = [
  'claude-sonnet-5-6',
  'claude-sonnet-4-6',
  'claude-sonnet-4-5',
  'claude-sonnet-4-20250514',
];

async function callClaude(
  claudeKey: string,
  content: any[],
  maxTokens = 4096
): Promise<string> {
  let lastError: any = null;

  for (const model of CLAUDE_MODEL_CANDIDATES) {
    const MAX_RETRIES = 2;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 50000);

      try {
        console.log(`[AUDITORIA CLAUDE] Modelo=${model} Tentativa ${attempt}/${MAX_RETRIES}...`);

        const response = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': claudeKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model,
            max_tokens: maxTokens,
            messages: [{ role: 'user', content }],
          }),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
          const errTxt = await response.text();
          // Se o ID do modelo não estiver disponível nesta conta, tenta o próximo candidato
          if (response.status === 404 || errTxt.toLowerCase().includes('not_found_error')) {
            console.warn(`[AUDITORIA CLAUDE] Modelo ${model} indisponível, tentando próximo...`);
            lastError = new Error(`Model ${model} unavailable: ${errTxt}`);
            break;
          }
          if ((response.status === 529 || response.status === 429) && attempt < MAX_RETRIES) {
            await new Promise(r => setTimeout(r, 3000));
            continue;
          }
          throw new Error(`Anthropic API Error ${response.status}: ${errTxt}`);
        }

        const result = await response.json();
        const textBlocks = Array.isArray(result.content)
          ? result.content
              .filter((b: any) => b?.type === 'text' && typeof b?.text === 'string')
              .map((b: any) => b.text)
              .join('\n')
              .trim()
          : '';
        if (!textBlocks) {
          throw new Error(
            `Claude retornou resposta sem texto (modelo=${model}, tipos=${JSON.stringify(
              (result.content || []).map((b: any) => b?.type)
            )})`
          );
        }
        return textBlocks;
      } catch (err: any) {
        clearTimeout(timeoutId);
        lastError = err;
        if (err.name === 'AbortError') {
          if (attempt < MAX_RETRIES) continue;
          throw new Error('O Claude demorou demais para responder. Tente novamente.');
        }
        if (attempt < MAX_RETRIES) {
          await new Promise(r => setTimeout(r, 2000));
          continue;
        }
        throw err;
      }
    }
  }

  throw lastError || new Error('Nenhum modelo Claude disponível para auditoria.');
}

function extractJson(text: string): any {
  const cleaned = (text || '').replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  return JSON.parse(jsonMatch ? jsonMatch[0] : cleaned);
}

const OPENAI_OCR_MODELS = ['gpt-4.1-mini', 'gpt-4.1'];
const IMAGES_PER_OCR_BATCH = 3;

function buildBatchOcrPrompt(startIndex: number, count: number): string {
  const artNumbers = Array.from({ length: count }, (_, i) => `Arte #${startIndex + i + 1}`).join(', ');
  return `Você é um transcritor visual (OCR) ultra preciso de artes de supermercado.
Leia TUDO o que aparece em cada uma das ${count} imagem(ns) enviada(s) (${artNumbers}) exatamente como está escrito, sem corrigir, sem adivinhar e sem misturar itens entre artes diferentes.

Regras:
- Transcreva cada número e centavo com máxima atenção (ex: 9,98 é diferente de 9,99; 6,78 é diferente de 6,99).
- Anote o nome do produto, peso/volume/unidade (kg, g, ml, L, un, cada), o preço exato visível e descreva brevemente o que a foto do produto mostra.
- IMPORTANTE SOBRE FOTOS COM SABORES/FRAGRÂNCIAS: Em "foto_mostra", SEMPRE informe quantas embalagens/sabores/fragrâncias diferentes daquele produto aparecem na foto (ex: "apenas 1 embalagem sabor limão" ou "2 embalagens de sabores diferentes: uva e laranja").
- Anote datas de validade da oferta ou dias da semana visíveis em cada arte.

Retorne SOMENTE JSON válido (sem markdown), com um item no array "artes" para cada imagem na ordem enviada:
{
  "artes": [
    {
      "arte": ${startIndex + 1},
      "formato": "feed | stories | tv",
      "datas_visiveis": ["..."],
      "itens": [
        {
          "produto_texto": "texto exato na arte",
          "preco_lido": "R$ X,XX",
          "unidade": "cada/kg/etc",
          "foto_mostra": "descrição curta da foto do produto"
        }
      ]
    }
  ]
}`;
}

async function readBatchWithOpenAI(
  batch: string[],
  startIndex: number,
  openaiKey: string
): Promise<any[]> {
  const prompt = buildBatchOcrPrompt(startIndex, batch.length);
  const content: any[] = [{ type: 'text', text: prompt }];
  batch.forEach((b64, offset) => {
    content.push({ type: 'text', text: `Imagem da Arte #${startIndex + offset + 1}:` });
    content.push({
      type: 'image_url',
      image_url: { url: `data:image/jpeg;base64,${b64}`, detail: 'high' },
    });
  });

  let lastErr: any = null;
  for (const model of OPENAI_OCR_MODELS) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000);
    try {
      console.log(`[AUDITORIA OCR OPENAI] Modelo=${model} Artes ${startIndex + 1}..${startIndex + batch.length}`);
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openaiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          response_format: { type: 'json_object' },
          messages: [{ role: 'user', content }],
          temperature: 0,
          max_tokens: 4096,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!response.ok) {
        const errTxt = await response.text();
        lastErr = new Error(`OpenAI OCR Error ${response.status}: ${errTxt}`);
        if (response.status === 404 || response.status === 400) continue;
        throw lastErr;
      }

      const data = await response.json();
      const raw = data?.choices?.[0]?.message?.content || '{}';
      const parsed = extractJson(raw);
      if (Array.isArray(parsed?.artes) && parsed.artes.length > 0) {
        return parsed.artes;
      }
      return [{ arte: startIndex + 1, raw_text: raw }];
    } catch (err: any) {
      clearTimeout(timeoutId);
      lastErr = err;
      console.warn(`[AUDITORIA OCR OPENAI] Falha (${model}):`, err?.message || err);
    }
  }

  throw lastErr || new Error('Falha no OCR via OpenAI.');
}

async function readBatchWithClaude(
  batch: string[],
  startIndex: number,
  claudeKey: string
): Promise<any[]> {
  const prompt = buildBatchOcrPrompt(startIndex, batch.length);
  const content: any[] = [];
  batch.forEach((b64, offset) => {
    content.push({ type: 'text', text: `Imagem da Arte #${startIndex + offset + 1}:` });
    content.push({
      type: 'image',
      source: {
        type: 'base64',
        media_type: 'image/jpeg',
        data: b64,
      },
    });
  });
  content.push({ type: 'text', text: prompt });

  const raw = await callClaude(claudeKey, content, 4096);
  try {
    const parsed = extractJson(raw);
    if (Array.isArray(parsed?.artes) && parsed.artes.length > 0) {
      return parsed.artes;
    }
    return [parsed];
  } catch {
    return [{ arte: startIndex + 1, raw_text: raw }];
  }
}

/**
 * Etapa 1: Leitura CEGA em lotes de 3 artes (sem acesso ao pedido do cliente).
 * Usa gpt-4.1-mini (econômico) com fallback automático para Claude caso necessário.
 */
async function readBatchBlind(
  batch: string[],
  startIndex: number,
  claudeKey: string,
  openaiKey?: string
): Promise<any[]> {
  if (openaiKey) {
    try {
      return await readBatchWithOpenAI(batch, startIndex, openaiKey);
    } catch (err) {
      console.warn('[AUDITORIA] Fallback para Claude no OCR do lote:', err);
    }
  }
  return await readBatchWithClaude(batch, startIndex, claudeKey);
}

async function analyzeWithClaude(
  card: any,
  claudeKey: string,
  providedImages: string[],
  openaiKey?: string
): Promise<any> {
  const description = (card.description || '').trim();
  const images = Array.isArray(providedImages) ? providedImages.filter(Boolean) : [];

  if (images.length === 0) {
    throw new Error('Nenhuma imagem foi enviada para auditoria. Anexe a arte no card e tente novamente.');
  }
  if (!description) {
    throw new Error('O card não possui descrição/pedido do cliente para comparar com a arte.');
  }

  // Etapa 1: transcreve as artes em lotes de 3 imagens por chamada, rodando 3 lotes em paralelo
  const imageBatches: { slice: string[]; startIndex: number }[] = [];
  for (let i = 0; i < images.length; i += IMAGES_PER_OCR_BATCH) {
    imageBatches.push({
      slice: images.slice(i, i + IMAGES_PER_OCR_BATCH),
      startIndex: i,
    });
  }

  const transcriptions: any[] = [];
  const PARALLEL_BATCHES = 3;
  for (let i = 0; i < imageBatches.length; i += PARALLEL_BATCHES) {
    const chunk = imageBatches.slice(i, i + PARALLEL_BATCHES);
    const results = await Promise.all(
      chunk.map((b) => readBatchBlind(b.slice, b.startIndex, claudeKey, openaiKey))
    );
    results.forEach((arr) => transcriptions.push(...arr));
  }

  // Compila comentários do card em ordem cronológica (mais antigo -> mais recente)
  const rawComments = Array.isArray(card.comments) ? card.comments : [];
  const formattedComments = rawComments
    .filter((c: any) => c && typeof c.text === 'string' && c.text.trim().length > 0)
    .sort((a: any, b: any) => {
      const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return ta - tb;
    })
    .map((c: any, idx: number) => {
      const author = c.userName || 'Usuário';
      const dateStr = c.createdAt ? new Date(c.createdAt).toLocaleString('pt-BR') : '';
      return `[${idx + 1}] ${author}${dateStr ? ` (${dateStr})` : ''}: ${c.text.trim()}`;
    })
    .join('\n');

  const commentsSection = formattedComments
    ? `\nCOMENTÁRIOS / ALTERAÇÕES POSTERIORES NO CARD (ordem cronológica — OS MAIS RECENTES SOBRESCREVEM A DESCRIÇÃO ORIGINAL):\n${formattedComments}\n`
    : `\nCOMENTÁRIOS / ALTERAÇÕES POSTERIORES NO CARD:\nNenhum comentário registrado.\n`;

  // Etapa 2: compara rigorosamente a transcrição cega com o pedido do cliente + comentários
  const comparePrompt = `Você é um auditor EXTREMAMENTE RIGOROSO de artes gráficas de supermercado.

PEDIDO DO CLIENTE (descrição original do card):
${description}
${commentsSection}
TRANSCRIÇÃO CEGA LIDA DIRETAMENTE NAS ARTES (${transcriptions.length} imagem(ns)):
${JSON.stringify(transcriptions, null, 2)}

TAREFA:
Compare CADA item, preço, unidade/peso, foto, variedade de sabores/fragrâncias e data da transcrição das artes contra o PEDIDO FINAL DO CLIENTE (considerando a descrição original atualizada pelos comentários).

REGRAS CRÍTICAS:
1. PRIORIDADE DOS COMENTÁRIOS (MUITO IMPORTANTE):
   - Os comentários do card representam alterações feitas depois pelo cliente ou pela equipe. Comentários mais recentes SOBRESCREVEM a descrição original (e comentários mais novos sobrescrevem os mais antigos).
   - Se um comentário alterou um preço, valide a arte contra o PREÇO NOVO do comentário (NÃO acuse erro por ser diferente da descrição original).
   - Se um comentário pediu para RETIRAR/REMOVER um produto, NÃO acuse falta desse produto na arte; pelo contrário, se ele ainda aparecer na arte, acuse erro ("deveria ter sido removido conforme comentário").
   - Se um comentário pediu troca de foto, descrição, marca ou sabor, valide já considerando essa atualização.
2. Qualquer diferença de preço em relação ao pedido final, mesmo de 1 centavo (ex: R$9,98 vs R$9,99), é ERRO.
3. Produto presente no pedido final (não removido nos comentários) mas ausente em todas as artes é ERRO.
4. Produto com foto que não corresponde ao texto (ex: texto diz "Coca-Cola 2L" mas foto mostra "Guaraná") é ERRO.
5. FEED E STORIES MISTURADOS NO MESMO CARD (MUITO IMPORTANTE):
   - É 100% NORMAL que os mesmos produtos apareçam em mais de uma arte porque o card mistura telas de Feed, Stories e TV da mesma campanha.
   - NUNCA acuse erro de "produto repetido" ou "duplicado" quando o produto aparecer em artes diferentes (ex: aparece no Feed e novamente no Story).
   - Só acuse erro nesse caso se o preço, peso ou texto desse produto estiver diferente entre uma arte e outra, ou se o mesmo produto estiver repetido acidentalmente dentro da MESMA tela.
6. FRAGRÂNCIAS / SABORES / DIVERSOS NA FOTO (OBRIGATÓRIO):
   - Sempre que um produto no pedido final ou na arte indicar variedade — palavras como "Sabores", "Fragrâncias", "Diversos", "Sortidos", "Tipos" — a foto desse produto na arte NÃO pode mostrar apenas 1 sabor/fragrância/embalagem: precisa mostrar PELO MENOS 2 sabores/fragrâncias diferentes (ex: 2 ou 3 embalagens variadas juntas).
   - Se o texto disser sabores/fragrâncias/diversos mas a foto mostrar apenas 1 embalagem/sabor, marque ERRO em "Imagens" e inclua em "corrections":
     "Arte #N — Produto X (sabores/fragrâncias): foto mostra só 1 opção → colocar pelo menos 2 sabores/fragrâncias diferentes".
6. Data da oferta diferente do pedido final é ERRO.
7. Em "corrections", escreva CADA erro em 1 linha BEM CURTA e DIRETA no formato:
   "Arte #N — Produto: o que está na arte → o que deve ficar"
   Exemplos:
   - "Arte #1 — Detergente Ypê 500ml: R$ 2,89 → R$ 3,99"
   - "Arte #1 — Água Sanitária 1L: marca Ypê → Zupp"
   - "Arte #1 — Refresco Sabores: foto mostra só 1 sabor → colocar pelo menos 2 sabores diferentes"
   - "Arte #2 — Tixan 2,2kg (preço normal): R$ 24,90 → R$ 29,90"
   - "Faltando na arte — Café Pilão 500g (R$ 18,90)"
8. Em "summary", escreva APENAS 1 frase curta (ex: "4 erros encontrados (3 na Arte #1, 1 na Arte #2).").
9. Não invente erros: se preço, produto, foto, sabores/fragrâncias e data batem exatamente com o pedido final (já aplicando os comentários), marque ok: true.

FORMATO DE RESPOSTA — retorne SOMENTE este JSON válido, sem markdown:
{
  "hasErrors": true ou false,
  "summary": "1 frase curta com a quantidade de erros",
  "checklist": [
    {
      "item": "Preços",
      "ok": true ou false,
      "observacao": "Resumo curto: apenas divergências ou 'Todos os preços conferem'."
    },
    {
      "item": "Produtos",
      "ok": true ou false,
      "observacao": "Resumo curto: produtos ausentes ou 'Todos os produtos presentes'."
    },
    {
      "item": "Imagens",
      "ok": true ou false,
      "observacao": "Resumo curto: fotos divergentes ou 'Todas as fotos conferem'."
    },
    {
      "item": "Datas",
      "ok": true ou false,
      "observacao": "Resumo curto: divergência de data ou 'OK / não informada'."
    }
  ],
  "corrections": [
    "Arte #1 — Produto X: R$ 9,98 → R$ 9,99"
  ]
}`;

  const rawComparison = await callClaude(claudeKey, [{ type: 'text', text: comparePrompt }], 6144);
  const parsed = extractJson(rawComparison);

  // Validação estrita: nunca aprovar resposta vazia ou malformada
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof parsed.hasErrors !== 'boolean' ||
    !Array.isArray(parsed.checklist) ||
    parsed.checklist.length === 0
  ) {
    throw new Error('A IA retornou um relatório incompleto. Tente auditar novamente.');
  }

  const anyChecklistFailed = parsed.checklist.some((c: any) => c?.ok === false);
  const hasCorrections = Array.isArray(parsed.corrections) && parsed.corrections.length > 0;
  if (anyChecklistFailed || hasCorrections) {
    parsed.hasErrors = true;
  }

  return parsed;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, supabaseKey);

  let currentCardId: string | null = null;

  try {
    const { cardId, imagesBase64 } = await req.json();
    currentCardId = cardId;

    const [{ data: card }, { data: settingsRows }] = await Promise.all([
      supabase.from('kanban_cards').select('*').eq('id', cardId).single(),
      supabase.from('settings').select('key, value').in('key', ['claude_api_key', 'openai_api_key']),
    ]);

    if (!card) throw new Error('Card não encontrado.');

    const claudeKey = settingsRows?.find((r: any) => r.key === 'claude_api_key')?.value?.trim();
    const openaiKey = settingsRows?.find((r: any) => r.key === 'openai_api_key')?.value?.trim();
    if (!claudeKey) throw new Error('API Key do Claude não cadastrada nas Configurações.');

    await supabase.from('kanban_cards').update({ ai_status: 'analyzing' }).eq('id', cardId);

    const analysis = await analyzeWithClaude(card, claudeKey, imagesBase64 || [], openaiKey);

    await supabase.from('kanban_cards').update({
      ai_status: analysis.hasErrors ? 'issues_found' : 'approved',
      ai_report: {
        ...analysis,
        autoAuditEnabled: analysis.hasErrors
          ? false
          : card.ai_report?.autoAuditEnabled !== false,
      },
      column: analysis.hasErrors ? 'alteracao' : card.column
    }).eq('id', cardId);

    return new Response(JSON.stringify({ status: 'success', analysis }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });

  } catch (error: any) {
    console.error('[AUDITORIA ERRO]:', error.message);
    if (currentCardId) {
      await supabase.from('kanban_cards').update({
        ai_status: 'error',
        ai_report: { summary: `Erro na Auditoria: ${error.message}` }
      }).eq('id', currentCardId);
    }
    return new Response(JSON.stringify({ error: error.message }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});
