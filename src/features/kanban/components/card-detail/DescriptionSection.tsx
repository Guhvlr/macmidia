import React, { memo } from "react";
import { Bot, AlertTriangle, CheckCircle2, Loader2, X, LayoutList, ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { KanbanCard as KanbanCardType } from '@/contexts/app-types';

interface DescriptionSectionProps {
  card: KanbanCardType;
  description: string;
  setDescription: (desc: string) => void;
  isEditingDesc: boolean;
  setIsEditingDesc: (editing: boolean) => void;
  handleSaveDescription: () => void;
}

export const DescriptionSection = memo( ({
  card,
  description,
  setDescription,
  isEditingDesc,
  setIsEditingDesc,
  handleSaveDescription
}: DescriptionSectionProps) => {
  const [showOriginal, setShowOriginal] = React.useState(false);
  const [showAuditDetails, setShowAuditDetails] = React.useState(false);

  const corrections: string[] = Array.isArray(card.aiReport?.corrections)
    ? card.aiReport.corrections
    : [];
  const checklist: any[] = Array.isArray(card.aiReport?.checklist)
    ? card.aiReport.checklist
    : [];
  const failedChecklist = checklist.filter(
    (c: any) => c?.ok === false || c?.status === '❌' || c?.status === 'error'
  );

  return (
    <div className="pl-10 space-y-10">
      {/* AI REPORT (RESUMIDO E SOMENTE NO TOPO) */}
      {(card.aiStatus === 'analyzing' || card.aiStatus === 'issues_found' || card.aiStatus === 'approved' || card.aiStatus === 'price_mismatch' || card.aiStatus === 'error') && (
        <div className={`rounded-2xl border p-4 space-y-3 animate-in fade-in slide-in-from-top-2 duration-300 ${
          card.aiStatus === 'analyzing' ? 'bg-blue-500/5 border-blue-500/20' : 
          card.aiStatus === 'approved' ? 'bg-emerald-500/5 border-emerald-500/20' : 
          card.aiStatus === 'error' ? 'bg-red-500/5 border-red-500/20' :
          card.aiStatus === 'price_mismatch' ? 'bg-red-500/5 border-red-500/20' :
          'bg-amber-500/5 border-amber-500/20'
        }`}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-black uppercase tracking-wider flex items-center gap-2 text-white/90">
              <Bot className={`w-4 h-4 ${card.aiStatus === 'analyzing' ? 'text-blue-400 animate-pulse' : card.aiStatus === 'approved' ? 'text-emerald-400' : card.aiStatus === 'error' ? 'text-red-400' : 'text-amber-400'}`} />
              Auditoria IA
            </h3>
            <div className="flex items-center gap-2">
              {card.aiStatus === 'price_mismatch' && (
                <div className="flex items-center gap-1 px-2 py-0.5 rounded bg-red-500/20 border border-red-500/20 text-red-400 text-[9px] font-black uppercase tracking-widest animate-pulse">
                  <AlertTriangle className="w-3 h-3" /> ERRO DE PREÇO
                </div>
              )}
              <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded ${
                card.aiStatus === 'analyzing' ? 'bg-blue-500/20 text-blue-400' : 
                card.aiStatus === 'approved' ? 'bg-emerald-500/20 text-emerald-400' : 
                card.aiStatus === 'error' ? 'bg-red-500/20 text-red-400' :
                card.aiStatus === 'price_mismatch' ? 'bg-red-500/20 text-red-400' :
                'bg-amber-500/20 text-amber-400'
              }`}>
                {card.aiStatus === 'analyzing'
                  ? 'Analisando...'
                  : card.aiStatus === 'approved'
                    ? 'Aprovado'
                    : card.aiStatus === 'error'
                      ? 'Erro na IA'
                      : card.aiStatus === 'price_mismatch'
                        ? 'Bloqueado'
                        : corrections.length > 0
                          ? `${corrections.length} ${corrections.length === 1 ? 'erro' : 'erros'}`
                          : 'Pendências'}
              </span>
            </div>
          </div>

          {card.aiStatus === 'analyzing' && (
            <div className="flex items-center gap-2.5 text-xs text-white/50">
              <Loader2 className="w-3.5 h-3.5 text-blue-400 animate-spin shrink-0" />
              <span>Conferindo preços, produtos e datas nas artes...</span>
            </div>
          )}

          {card.aiStatus === 'approved' && (
            <p className="text-[12px] text-emerald-400 font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              Tudo certo — preços, produtos e imagens batem com o pedido.
            </p>
          )}

          {card.aiStatus === 'error' && (
            <p className="text-[11px] text-red-300/80 leading-relaxed flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-red-400 mt-0.5 shrink-0" />
              <span>{card.aiReport?.summary || 'A IA Auditora não conseguiu concluir a análise.'}</span>
            </p>
          )}

          {(card.aiStatus === 'issues_found' || card.aiStatus === 'price_mismatch') && (
            <div className="space-y-2">
              {corrections.length > 0 ? (
                <div className="space-y-1.5">
                  {corrections.map((corr: string, idx: number) => (
                    <div
                      key={idx}
                      className="flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20"
                    >
                      <span className="text-[11px] font-black text-amber-400 shrink-0">{idx + 1}.</span>
                      <p className="text-[12px] text-white/90 leading-snug">{corr}</p>
                    </div>
                  ))}
                </div>
              ) : failedChecklist.length > 0 ? (
                <div className="space-y-1.5">
                  {failedChecklist.map((check: any, idx: number) => (
                    <div key={idx} className="flex items-start gap-2 px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/20">
                      <X className="w-3.5 h-3.5 text-red-400 mt-0.5 shrink-0" />
                      <p className="text-[12px] text-white/85 leading-snug">
                        <strong className="text-red-300">{check.item}:</strong> {check.observacao || check.observation}
                      </p>
                    </div>
                  ))}
                </div>
              ) : card.aiReport?.summary ? (
                <p className="text-[12px] text-white/80 leading-snug">{card.aiReport.summary}</p>
              ) : null}

              {checklist.length > 0 && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowAuditDetails(prev => !prev)}
                    className="text-[10px] font-bold uppercase tracking-wider text-white/40 hover:text-white/75 flex items-center gap-1 pt-1 transition-colors"
                  >
                    {showAuditDetails ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    {showAuditDetails ? 'Ocultar detalhes' : 'Ver conferência completa'}
                  </button>
                  {showAuditDetails && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-2">
                      {checklist.map((check: any, idx: number) => {
                        const isOk = check.ok === true || check.status === '✅' || check.status === 'ok';
                        const obs = check.observacao || check.observation || '';
                        return (
                          <div
                            key={idx}
                            className={`flex gap-2 p-2.5 rounded-xl border items-start ${
                              isOk ? 'bg-emerald-500/5 border-emerald-500/15' : 'bg-red-500/10 border-red-500/20'
                            }`}
                          >
                            <span className="text-xs mt-0.5 shrink-0">{isOk ? '✅' : '❌'}</span>
                            <div className="min-w-0">
                              <p className={`text-[11px] font-bold ${isOk ? 'text-emerald-300' : 'text-red-300'}`}>{check.item}</p>
                              {obs && <p className="text-[10px] text-white/60 leading-relaxed mt-0.5 whitespace-pre-wrap">{obs}</p>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Description */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[14px] font-bold flex items-center gap-2 text-white/90">
            <LayoutList className="w-5 h-5 text-white/60" /> Descrição
          </h3>
          {!isEditingDesc && (
            <Button variant="ghost" size="sm" onClick={() => setIsEditingDesc(true)} className="bg-white/5 hover:bg-white/10 text-xs px-4 h-8 rounded border border-white/5">Editar</Button>
          )}
        </div>
        {isEditingDesc ? (
          <div className="space-y-3">
            <Textarea
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Adicione uma descrição detalhada..."
              className="bg-black/20 border border-white/10 min-h-[140px] text-[13px] rounded-lg focus-visible:ring-red-500 shadow-inner resize-y"
              rows={Math.max(6, description.split('\n').length + 1)}
              autoFocus
            />
            <div className="flex gap-2">
              <Button onClick={handleSaveDescription} size="sm" className="bg-red-600 hover:bg-red-700">Salvar</Button>
              <Button onClick={() => setIsEditingDesc(false)} variant="ghost" size="sm">Cancelar</Button>
            </div>
          </div>
        ) : (
          <div onClick={() => setIsEditingDesc(true)} className={`text-[13px] rounded-lg p-3 whitespace-pre-wrap cursor-pointer transition-colors border ${description ? 'border-transparent hover:bg-white/5' : 'border-white/5 bg-white/5 hover:bg-white/10 text-white/50 min-h-[60px] flex items-center'}`}>
            {description || "Clique para adicionar uma descrição..."}
          </div>
        )}
      </div>

      {/* ORIGINAL MESSAGE SECTION */}
      {card.originalMessage && (
        <div className="space-y-4 pt-4 border-t border-white/5 opacity-80 hover:opacity-100 transition-opacity">
          <div className="flex items-center justify-between">
            <h3 className="text-[12px] font-bold flex items-center gap-2 text-emerald-500/80">
              <Bot className="w-4 h-4" /> Entrada Original ({card.source === 'whatsapp' ? 'WhatsApp' : 'Manual'})
            </h3>
            <Button 
              variant="ghost" 
              size="sm" 
              onClick={() => setShowOriginal(!showOriginal)}
              className="h-6 text-[10px] text-white/30 hover:text-white/60 bg-white/5"
            >
              {showOriginal ? 'Ocultar' : 'Ver original'}
            </Button>
          </div>
          {showOriginal && (
            <div className="animate-in fade-in slide-in-from-top-2 duration-300 space-y-4">
              <div className="text-[11px] font-mono leading-relaxed bg-black/30 rounded-xl p-4 border border-white/5 text-white/40 whitespace-pre-wrap max-h-[300px] overflow-y-auto custom-scrollbar italic">
                {card.originalMessage}
              </div>
              <p className="text-[9px] text-white/20 text-center italic">Este é o conteúdo bruto da entrada inicial antes do processamento ou refinamento pela IA.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
});
