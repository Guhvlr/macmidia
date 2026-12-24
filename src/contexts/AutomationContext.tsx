import React, { createContext, useContext, useCallback, useMemo, useRef, useEffect, ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useKanban } from './KanbanContext';
import { compressImage } from '@/lib/utils';

interface AutomationContextType {
  triggerAICorrection: (cardId: string) => Promise<void>;
  fixDescriptionWithAI: (cardId: string, mode?: 'keep_sequence' | 'organize' | 'barcode') => Promise<void>;
  customAICommand: (cardId: string, userPrompt: string) => Promise<void>;
}

const AutomationContext = createContext<AutomationContextType | undefined>(undefined);

interface AuditQueueItem {
  cardId: string;
  auto: boolean;
}

export function AutomationProvider({ children }: { children: ReactNode }) {
  const { kanbanCards, updateKanbanCard } = useKanban();
  const kanbanCardsRef = useRef(kanbanCards);
  kanbanCardsRef.current = kanbanCards;

  const auditQueueRef = useRef<AuditQueueItem[]>([]);
  const queuedIdsRef = useRef<Set<string>>(new Set());
  const isProcessingQueueRef = useRef(false);

  const runSingleAudit = useCallback(async (cardId: string, isAuto: boolean) => {
    try {
      const card = kanbanCardsRef.current.find(c => c.id === cardId);
      if (!card) return;

      const imageUrls = card.images || [];
      const description = (card.description || '').trim();

      if (imageUrls.length === 0 || !description) {
        if (!isAuto) {
          toast.error(
            imageUrls.length === 0
              ? 'Nenhuma imagem encontrada no card para auditar.'
              : 'O card não possui descrição/pedido para auditar.'
          );
        }
        return;
      }

      const cardLabel = card.title ? `"${card.title}"` : 'card';

      if (!isAuto) {
        toast.info('🤖 IA Auditora: Redimensionando imagens...');
      } else {
        toast.info(`🤖 IA Auditora: Auditando ${cardLabel}...`);
      }

      // TURBO: Resize images on client-side (sem cortar na 13ª imagem; ajusta qualidade p/ lotes grandes caberem no limite de 6MB)
      const imagesBase64: string[] = [];
      const cappedUrls = imageUrls.slice(0, 30);
      const maxDim = cappedUrls.length > 20 ? 1300 : cappedUrls.length > 10 ? 1500 : 1800;
      const jpegQuality = cappedUrls.length > 20 ? 0.78 : cappedUrls.length > 10 ? 0.82 : 0.9;

      for (const url of cappedUrls) {
        try {
          const resp = await fetch(url);
          const blob = await resp.blob();
          const file = new File([blob], "image.jpg", { type: "image/jpeg" });
          const resizedBase64 = await compressImage(file, maxDim, jpegQuality);
          const base64Data = resizedBase64.split(',')[1];
          imagesBase64.push(base64Data);
        } catch (imgErr) {
          console.warn('Erro ao processar imagem para IA:', imgErr);
        }
      }

      if (imagesBase64.length === 0) {
        if (!isAuto) toast.error('Nenhuma imagem encontrada no card para auditar.');
        return;
      }

      if (!isAuto) {
        toast.info('🤖 IA Auditora: Enviando para análise...');
      }

      const { data, error } = await supabase.functions.invoke('ai-correction', {
        body: { cardId, imagesBase64 }
      });

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      const analysis = data?.analysis;
      if (!analysis || typeof analysis.hasErrors !== 'boolean') {
        throw new Error('A IA não retornou um relatório válido.');
      }
      if (analysis.hasErrors) {
        toast.warning(`🤖 Auditoria ${cardLabel}: Encontrei divergências (movido para Alteração).`);
      } else {
        toast.success(`🤖 Auditoria ${cardLabel}: Tudo ok! Mantido em Correção.`);
      }
    } catch (err: any) {
      console.error('Audit Error:', err);
      toast.error(`IA Auditora: ${err.message || 'Falha no processamento'}`);
    }
  }, []);

  const processAuditQueue = useCallback(async () => {
    if (isProcessingQueueRef.current) return;
    isProcessingQueueRef.current = true;
    try {
      while (auditQueueRef.current.length > 0) {
        const next = auditQueueRef.current.shift()!;
        try {
          await runSingleAudit(next.cardId, next.auto);
        } finally {
          queuedIdsRef.current.delete(next.cardId);
        }
        if (auditQueueRef.current.length > 0) {
          await new Promise(resolve => setTimeout(resolve, 800));
        }
      }
    } finally {
      isProcessingQueueRef.current = false;
    }
  }, [runSingleAudit]);

  const enqueueAudit = useCallback((cardId: string, auto: boolean) => {
    if (queuedIdsRef.current.has(cardId)) return;

    const card = kanbanCardsRef.current.find(c => c.id === cardId);
    if (!card) return;
    const hasImages = Array.isArray(card.images) && card.images.length > 0;
    const hasDescription = Boolean((card.description || '').trim());

    if (auto && (!hasImages || !hasDescription)) {
      return;
    }

    queuedIdsRef.current.add(cardId);
    auditQueueRef.current.push({ cardId, auto });

    // Marca status como 'analyzing' imediatamente para feedback visual no card
    if (hasImages && hasDescription) {
      void supabase.from('kanban_cards').update({ ai_status: 'analyzing' }).eq('id', cardId);
    }

    void processAuditQueue();
  }, [processAuditQueue]);

  useEffect(() => {
    const handleAutoAudit = (event: Event) => {
      const cardId = (event as CustomEvent<{ cardId?: string }>).detail?.cardId;
      if (cardId) {
        enqueueAudit(cardId, true);
      }
    };
    window.addEventListener('macmidia:auto-audit-card', handleAutoAudit);
    return () => window.removeEventListener('macmidia:auto-audit-card', handleAutoAudit);
  }, [enqueueAudit]);

  const triggerAICorrection = useCallback(async (cardId: string) => {
    enqueueAudit(cardId, false);
  }, [enqueueAudit]);

  const fixDescriptionWithAI = useCallback(async (cardId: string, mode: 'keep_sequence' | 'organize' | 'barcode' = 'keep_sequence') => {
    try {
      const card = kanbanCards.find(c => c.id === cardId);
      if (!card) return;
      
      const toastMsg = mode === 'organize' ? 'Organizando por setores...' : mode === 'barcode' ? 'Corrigindo com código de barras...' : 'Corrigindo texto...';
      toast.info(`🤖 IA: ${toastMsg}`);

      const { data: settingsData } = await (supabase as any).from('settings').select('value').eq('key', 'openai_api_key').single();
      const apiKey = settingsData?.value;
      if (!apiKey) throw new Error('OpenAI key missing');

      const CATEGORIES_PROMPT = `SETORIZAÇÃO (Use apenas estes nomes):
━━━ CARNES ━━━
━━━ FRIOS E LATICÍNIOS ━━━
━━━ MERCEARIA ━━━
━━━ BEBIDAS ━━━
━━━ LIMPEZA ━━━
━━━ HIGIENE ━━━
━━━ HORTIFRUTI ━━━
━━━ PADARIA ━━━
━━━ CONGELADOS ━━━
━━━ PET ━━━
━━━ BAZAR ━━━
━━━ OUTROS ━━━`;

      const BARCODE_PROMPT = `Você é um assistente especializado em corrigir, padronizar e organizar listas de ofertas de supermercado, entendendo qualquer formato confuso de unidades, preços e categorias.

REGRAS:

Corrigir ortografia e acentuação de todos os nomes de produtos.
Padronizar nomes: TODOS OS NOMES DEVEM ESTAR EM LETRAS MAIÚSCULAS.
Manter unidades no padrão: Kg, L, g, ml.
Detectar e ajustar todas as unidades para o formato correto (Kg, L, g, ml, etc.).
Corrigir preços para o formato R$ 0,00, mesmo que estejam incompletos ou com vírgula/ponto trocados.
Garantir que o preço sempre venha por último, separado do produto por " - ".
Manter uma linha por produto, mesmo que a lista esteja em linhas incompletas ou com múltiplos espaços.
Reconhecer automaticamente unidades junto ao produto quando já houver número no original (ex.: "2kg" → "2Kg", "500g" → "500g").

🔒 REGRA CRÍTICA ABSOLUTA – PROIBIDO ADICIONAR "1" ANTES DE KG OU OUTRAS UNIDADES:
- Se o produto estiver escrito apenas "KG", "kg" ou "Kg" (sem o número 1 antes, como em carnes, frios, hortifrúti ou produtos vendidos por quilo), MANTENHA APENAS "Kg" (ou "KG").
- É TERMINANTEMENTE PROIBIDO transformar "KG" em "1Kg" ou "1KG".
- NUNCA adicione o número "1" na frente de unidades (KG, UN, G, L, ML, etc.) se esse número "1" não existir no texto original daquele produto.
- Exemplo CORRETO: "PICANHA BOVINA KG 49,90" → "PICANHA BOVINA Kg - R$ 49,90" (SEM o número 1).
- Exemplo PROIBIDO/ERRADO: "PICANHA BOVINA KG 49,90" → "PICANHA BOVINA 1Kg - R$ 49,90".

🔒 REGRA CRÍTICA – POSICIONAMENTO DA MARCA:

A MARCA NUNCA DEVE APARECER NO INÍCIO DO NOME DO PRODUTO.

A descrição deve seguir obrigatoriamente esta estrutura:

TIPO/DESCRIÇÃO DO PRODUTO + MARCA (se houver) + UNIDADE (com número SOMENTE se existir no original)

Exemplos corretos:
ARROZ TIPO 1 CAMIL 5Kg
REFRIGERANTE COLA COCA-COLA 2L
LEITE UHT INTEGRAL PIRACANJUBA 1L
CAFÉ TRADICIONAL 3 CORAÇÕES 500g
CONTRA FILÉ BOVINO Kg
TOMATE LONGA VIDA Kg

Exemplos incorretos:
CAMIL ARROZ TIPO 1 5Kg
COCA-COLA REFRIGERANTE COLA 2L
PIRACANJUBA LEITE UHT INTEGRAL 1L
CONTRA FILÉ BOVINO 1Kg (ERRADO quando o original era apenas KG)

Sempre que identificar uma marca no início, reorganizar automaticamente para o formato correto.

🔒 REGRA CRÍTICA – CÓDIGO DE BARRAS:

O código de barras deve ser mantido EXATAMENTE como recebido.
NÃO alterar, NÃO corrigir, NÃO completar, NÃO adicionar números no final.
O código de barras deve ser movido apenas para o INÍCIO da linha do produto.

FORMATO FINAL OBRIGATÓRIO:

CÓDIGO_DE_BARRAS  DESCRIÇÃO_DO_PRODUTO MARCA UNIDADE R$ PREÇO

🔒 REGRA DE FORMATAÇÃO DE ESPAÇO:

Deve haver DOIS ESPAÇOS ("  ") obrigatórios entre o CÓDIGO_DE_BARRAS e o nome do PRODUTO.

ORGANIZAÇÃO POR DEPARTAMENTOS:

Separar automaticamente os produtos por departamentos, identificando pelo nome do produto.
NÃO escrever o nome do departamento, apenas agrupar os produtos corretamente.
Inserir uma linha em branco entre cada grupo.

DEPARTAMENTOS (AGRUPAMENTO):

Bebidas Alcoólicas
Bebidas, Mercearia, Frios e Perecíveis e Padaria (todos juntos)
Carne
Hortifrúti
Bazar
Cosméticos, Perfumaria e Limpeza
Pet

REGRAS IMPORTANTES:

NÃO adicionar explicações, comentários ou exemplos na saída.
NÃO conversar; responder apenas com a lista corrigida e organizada.
Respeitar a separação por departamentos com espaçamento entre grupos.

AGORA CORRIJA ESTA LISTA:`;

      const systemPrompt = mode === 'barcode'
        ? BARCODE_PROMPT
        : mode === 'organize' 
        ? `Você é um assistente de produção de encartes de supermercado especializado em correção técnica.

REGRA PRINCIPAL: Você NÃO pode remover informações da descrição original do cliente. Sua função é corrigir a ortografia e interpretar, mantendo o sentido original.

REGRAS DE PRESERVAÇÃO:
1. NÃO remova nem altere: Embalagem (pote, lata, fardo, caixa, garrafa), Unidade (un, kg, g, ml, l), Sabor, Tipo, Peso ou Volume.
2. NUNCA adicione o número "1" na frente de "KG" / "Kg" se o texto original tiver apenas "KG" (ex: mantenha "Kg", NUNCA troque "KG" por "1Kg" ou "1KG").
3. Exemplo: "mionesa hellmas pote 400g" -> "maionese hellmann's pote 400g" (O "pote" DEVE ser mantido).
4. Mantenha a ordem das informações conforme o texto original.

TAREFA: Organizar a lista por setores (Categorias).
1. Corrija a ortografia dos produtos preservando os detalhes técnicos acima.
2. Formate os preços com vírgula (ex: 5.99 -> 5,99).
3. Agrupe os produtos sob os títulos de setores informados abaixo.
4. NUNCA use asteriscos (*), markdown, ou listas numeradas.
5. Retorne APENAS o texto processado. Nenhuma explicação ou comentário adicional.
6. Se o texto original já contiver informações de cabeçalho (Data, Cliente), mantenha-as no topo.

${CATEGORIES_PROMPT}`
        : `Você é um assistente de produção de encartes de supermercado especializado em correção técnica.

REGRA PRINCIPAL: Você NÃO pode remover informações da descrição original do cliente. Sua função é corrigir a ortografia e interpretar, mantendo o sentido original.

REGRAS DE PRESERVAÇÃO:
1. NÃO remova nem altere: Embalagem (pote, lata, fardo, caixa, garrafa), Unidade (un, kg, g, ml, l), Sabor, Tipo, Peso ou Volume.
2. NUNCA adicione o número "1" na frente de "KG" / "Kg" se o texto original tiver apenas "KG" (ex: mantenha "Kg", NUNCA troque "KG" por "1Kg" ou "1KG").
3. Exemplo: "mionesa hellmas pote 400g" -> "maionese hellmann's pote 400g" (O "pote" DEVE ser mantido).
4. MANTENHA EXATAMENTE a sequência em que os produtos aparecem.
5. Formate os preços com vírgula (ex: 5.99 -> 5,99).
6. NUNCA use asteriscos (*), markdown, ou listas numeradas.
7. Retorne APENAS o texto processado. Nenhuma explicação ou comentário adicional.
8. Se o texto original tiver informações de cabeçalho (Data, Cliente), mantenha-as no topo.`;

      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gpt-4.1',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: card.description }
          ],
          temperature: 0.1, // Maiores chances de seguir instruções rígidas
        }),
      });

      if (!response.ok) throw new Error('GPT Error');
      const data = await response.json();
      let fixedText = data.choices[0].message.content.trim();
      
      // Cleanup for safety
      fixedText = fixedText.replace(/\*/g, '').replace(/###/g, '');

      // Post-processing guarantee: never allow the AI to turn standalone "KG"/"Kg" into "1Kg"/"1KG"
      // unless the corresponding original line explicitly had "1kg" / "1 kg" / "1k".
      const origLines = (card.description || '').split(/\r?\n/);
      const hasExplicitOneKg = (line: string) => /(?:^|[^\d.,])1\s*k(?:g|ilo)?\b/i.test(line);
      const hasStandaloneKg = (line: string) => /(?:^|[^\d])kg\b/i.test(line);

      fixedText = fixedText
        .split(/\r?\n/)
        .map(outLine => {
          if (!/\b1\s*kg\b/i.test(outLine)) return outLine;

          // 1. Try matching original line by barcode (4+ digits)
          const barcodeMatch = outLine.match(/^\s*(\d{4,14})\b/);
          let matchedOrigLine: string | undefined;
          if (barcodeMatch) {
            const code = barcodeMatch[1];
            matchedOrigLine = origLines.find(l => l.includes(code));
          }

          // 2. Fallback: match original line by shared words (>= 4 chars)
          if (!matchedOrigLine) {
            const norm = (s: string) =>
              s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
            const outWords = norm(outLine)
              .replace(/^\s*\d+\s*/, '')
              .split(/[^a-z0-9]+/)
              .filter(w => w.length >= 4 && w !== 'tipo' && w !== 'para');
            if (outWords.length > 0) {
              let bestScore = 0;
              for (const cand of origLines) {
                const candNorm = norm(cand);
                const score = outWords.filter(w => candNorm.includes(w)).length;
                if (score > bestScore) {
                  bestScore = score;
                  matchedOrigLine = cand;
                }
              }
            }
          }

          if (matchedOrigLine) {
            if (!hasExplicitOneKg(matchedOrigLine)) {
              return outLine.replace(/\b1\s*(Kg|KG|kg)\b/g, '$1');
            }
          } else if (!hasExplicitOneKg(card.description || '') || hasStandaloneKg(card.description || '')) {
            // If no line in original had "1kg", strip the invented "1"
            if (!hasExplicitOneKg(card.description || '')) {
              return outLine.replace(/\b1\s*(Kg|KG|kg)\b/g, '$1');
            }
          }

          return outLine;
        })
        .join('\n');

      await updateKanbanCard(cardId, { description: fixedText }, `IA: ${mode === 'barcode' ? 'Correção com código de barras' : mode === 'organize' ? 'Organizou por categorias' : 'Refinou mantendo ordem'}`);
      toast.success('✨ Descrição atualizada com sucesso!');
    } catch (err: any) {
      console.error(err);
      toast.error('Erro ao refinar descrição.');
    }
  }, [kanbanCards, updateKanbanCard]);

  const customAICommand = useCallback(async (cardId: string, userPrompt: string) => {
    try {
      const card = kanbanCards.find(c => c.id === cardId);
      if (!card) return;
      toast.info('🤖 IA Processando comando...');
      const { data: settingsData } = await (supabase as any).from('settings').select('value').eq('key', 'openai_api_key').single();
      const apiKey = settingsData?.value;
      if (!apiKey) throw new Error('OpenAI key missing');
      
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gpt-4.1',
          messages: [
            { role: 'system', content: "Você é um assistente de produção de encartes. Retorne APENAS o texto final, sem comentários ou explicações." },
            { role: 'user', content: `COMANDO: ${userPrompt}\n\nTEXTO ATUAL:\n${card.description}` }
          ],
          temperature: 0.3,
        }),
      });
      if (!response.ok) throw new Error('AI Error');
      const data = await response.json();
      const result = data.choices[0].message.content.trim().replace(/\*/g, '');
      await updateKanbanCard(cardId, { description: result }, `IA: Comando "${userPrompt.substring(0, 30)}..."`);
      toast.success('🤖 IA: Alteração concluída!');
    } catch (err: any) {
      toast.error('Erro ao processar comando IA.');
    }
  }, [kanbanCards, updateKanbanCard]);

  const value = useMemo(() => ({ triggerAICorrection, fixDescriptionWithAI, customAICommand }), [triggerAICorrection, fixDescriptionWithAI, customAICommand]);

  return <AutomationContext.Provider value={value}>{children}</AutomationContext.Provider>;
}

export function useAutomation() {
  const context = useContext(AutomationContext);
  if (context === undefined) throw new Error('useAutomation must be used within an AutomationProvider');
  return context;
}
