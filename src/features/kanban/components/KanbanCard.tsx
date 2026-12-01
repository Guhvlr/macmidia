import { useState, useEffect, useCallback, lazy, Suspense, memo } from 'react';
import type { KanbanCard as KanbanCardType, Employee, SystemUser } from '@/contexts/app-types';
import type { QueuedTask } from '@/contexts/KanbanContext';
import Timer from './Timer';
import { Image as ImageIcon, MessageSquare, CheckSquare, AlignLeft, UploadCloud, Loader2, CheckCircle2, AlertTriangle, Smartphone, Sparkles, Clock, MoveRight, Copy, Send, Link2 } from 'lucide-react';
import { toast } from 'sonner';
import { compressImage, createThumbnail } from '@/lib/utils';
import { useApp } from '@/contexts/useApp';
import { 
  ContextMenu, 
  ContextMenuContent, 
  ContextMenuItem, 
  ContextMenuSeparator, 
  ContextMenuTrigger 
} from "@/components/ui/context-menu";
import { MoveCardDialog } from './card-detail/MoveCardDialog';
import { DuplicateCardDialog } from './card-detail/DuplicateCardDialog';
import { sendKanbanCardToSocialQueue } from '@/features/social/hooks/useSocialPosts';

import { isFinalColumn, formatInactiveTime } from '../utils/stuckCards';

// Lazy load the heavy dialog component — only mount when user clicks a card
const CardDetailDialog = lazy(() => import('./CardDetailDialog'));

interface KanbanCardProps {
  card: KanbanCardType;
  employee?: Employee;
  mirroredFrom?: string;
  mainTask?: QueuedTask;
  updateKanbanCard: (id: string, updates: Partial<KanbanCardType>, actionDescription?: string) => Promise<void>;
  moveKanbanCard: (id: string, column: string) => Promise<void>;
  uploadKanbanAsset: (cardId: string, file: File) => Promise<void>;
  triggerAICorrection: (cardId: string) => Promise<void>;
  dragAttributes?: any;
  dragListeners?: any;
}

const KanbanCardInner = ({ card, employee, mirroredFrom, mainTask, updateKanbanCard, moveKanbanCard, uploadKanbanAsset, triggerAICorrection, dragAttributes, dragListeners }: KanbanCardProps) => {
  const [detailOpen, setDetailOpen] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isSendingToPost, setIsSendingToPost] = useState(false);
  const [isApprovingInstitucional, setIsApprovingInstitucional] = useState(false);

  const canApproveInstitucional = card.column === 'correcao-institucional';

  const canSendToPost =
    card.column === 'aprovado-institucional' ||
    card.column === 'aprovado-programar' ||
    card.column === 'programar-mais-dias' ||
    card.column === 'postado';

  const handleApproveInstitucional = useCallback(async (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (isApprovingInstitucional) return;
    setIsApprovingInstitucional(true);
    try {
      await moveKanbanCard(card.id, 'aprovado-institucional');
      toast.success('Enviado direto para Apro Calendario (Postagem)!');
    } catch (err) {
      console.error('Erro ao aprovar card institucional:', err);
      toast.error('Erro ao enviar para Apro Calendario.');
    } finally {
      setIsApprovingInstitucional(false);
    }
  }, [card.id, isApprovingInstitucional, moveKanbanCard]);

  const handleSendToSocialQueue = useCallback(async (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (isSendingToPost) return;
    setIsSendingToPost(true);
    try {
      await sendKanbanCardToSocialQueue(card);
      await moveKanbanCard(card.id, 'postado');
      toast.success('Enviado para a Central de Postagem e movido para Postado!');
    } catch (err) {
      console.error('Erro ao enviar card para postagem:', err);
      toast.error('Erro ao enviar card para a Central de Postagem.');
    } finally {
      setIsSendingToPost(false);
    }
  }, [card, isSendingToPost, moveKanbanCard]);
  
  const isProcessing = !!mainTask;

  // Stuck Card Detection (>24h without activity and not in final column)
  const isCompletedCol = isFinalColumn(card.column);
  let latestTime = 0;
  if (Array.isArray(card.history) && card.history.length > 0) {
    card.history.forEach((act: any) => {
      if (act.createdAt) {
        const t = new Date(act.createdAt).getTime();
        if (t > latestTime) latestTime = t;
      }
    });
  }
  if (Array.isArray(card.comments) && card.comments.length > 0) {
    card.comments.forEach((c: any) => {
      if (c.createdAt) {
        const t = new Date(c.createdAt).getTime();
        if (t > latestTime) latestTime = t;
      }
    });
  }
  const hoursInactive = latestTime > 0 ? Math.floor((Date.now() - latestTime) / (1000 * 60 * 60)) : 36;
  const isStuck = !isCompletedCol && hoursInactive >= 24;

  const images = card.images || (card.imageUrl ? [card.imageUrl] : []);
  
  // Helper to check if a URL is likely an image
  const isImageUrl = (url: string) => 
    url.startsWith('data:image') || 
    url.match(/\.(jpeg|jpg|gif|png|webp)$/i) ||
    (url.includes('supabase') && !url.match(/\.(pdf|doc|docx|xls|xlsx|odt|ods)$/i));

  // Cover Logic:
  // 1. If coverImage is exactly '', it was explicitly removed.
  // 2. If coverImage exists and is an image, use it.
  // 3. Otherwise, fallback to the first valid image from the attachments list.
  let coverImage = null;
  if (card.coverImage === '') {
    coverImage = null;
  } else if (card.coverImage && isImageUrl(card.coverImage)) {
    coverImage = card.coverImage;
  } else {
    coverImage = images.find(img => isImageUrl(img)) || null;
  }

  const [coverFailed, setCoverFailed] = useState(false);
  useEffect(() => {
    setCoverFailed(false);
  }, [coverImage]);

  const safeChecklists = Array.isArray(card.checklists) ? card.checklists : [];
  const safeComments = Array.isArray(card.comments) ? card.comments : [];
  const safeAssignees = Array.isArray(card.assignedUsers) ? (card.assignedUsers as SystemUser[]) : [];
  const totalChecklists = safeChecklists.length;
  const completedChecklists = safeChecklists.filter(c => c?.completed).length;
  const hasComments = safeComments.length > 0;
  const hasDescription = !!card.description;

  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      setIsDragOver(true);
    }
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      setIsDragOver(false);
    }
  }, []);

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    setIsDragOver(false);
    
    if (e.dataTransfer.getData('cardId')) return;

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      e.preventDefault();
      e.stopPropagation();

      const droppedFiles = Array.from(e.dataTransfer.files);
      const MAX_FILE_SIZE = 60 * 1024 * 1024; // 60MB

      // Check for files exceeding the size limit
      const oversizedFiles = droppedFiles.filter(f => f.size > MAX_FILE_SIZE);
      if (oversizedFiles.length > 0) {
        toast.error(`Arquivo(s) muito grande(s): ${oversizedFiles.map(f => f.name).join(', ')}. O limite é de 60MB.`);
        return;
      }

      const mediaToUpload = droppedFiles.filter(
        f =>
          f.type.startsWith('image/') ||
          f.type.startsWith('video/') ||
          f.name.match(/\.(mp4|mov|m4v|webm|avi|mkv|3gp)$/i)
      );

      if (mediaToUpload.length === 0) {
        toast.warning('Apenas imagens e vídeos são permitidos no arraste.');
        return;
      }

      for (const file of mediaToUpload) {
        uploadKanbanAsset(card.id, file);
      }
    }
  }, [card.id, uploadKanbanAsset]);

  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [duplicateDialogOpen, setDuplicateDialogOpen] = useState(false);

  const handleOpenDetail = useCallback(() => setDetailOpen(true), []);

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={handleOpenDetail}
        {...dragAttributes}
        {...dragListeners}
        className={`kanban-card bg-[#1C1C1E] border rounded-xl p-3 space-y-3 cursor-pointer group hover:bg-[#252528] hover:border-white/10 active:scale-[0.98] transition-all duration-200 shadow-md relative overflow-hidden flex flex-col performance-virtual select-none [-webkit-touch-callout:none] ${
          isStuck 
            ? 'border-red-500/80 ring-2 ring-red-500/50 shadow-[0_0_20px_rgba(239,68,68,0.3)] bg-red-950/20' 
            : 'border-white/5'
        } ${isDragOver ? 'ring-2 ring-primary ring-offset-2 ring-offset-black scale-[1.02] bg-[#252528]' : ''}`}
      >
        {isStuck && (
          <div className="absolute top-2 right-2 z-20">
            <span className="px-2 py-0.5 text-[9px] font-black uppercase bg-red-600 text-white rounded-md flex items-center gap-1 shadow-lg border border-red-400 animate-pulse">
              <AlertTriangle className="w-3 h-3 text-white" /> Parado {formatInactiveTime(hoursInactive)}
            </span>
          </div>
        )}
        {isDragOver && !isProcessing && (
          <div className="absolute inset-0 z-50 bg-black/80 flex flex-col items-center justify-center backdrop-blur-sm border-2 border-dashed border-primary/50 animate-in fade-in duration-200 pointer-events-none rounded-xl">
            <UploadCloud className="w-8 h-8 text-primary mb-2" />
            <p className="text-white text-xs font-bold tracking-wider uppercase">Solte para anexar</p>
          </div>
        )}

        {mainTask && (
          <div className="absolute inset-0 z-[60] bg-black/80 flex flex-col items-center justify-center backdrop-blur-sm animate-in fade-in rounded-xl">
            {mainTask.status === 'completed' ? (
              <>
                <CheckCircle2 className="w-10 h-10 text-emerald-500 mb-2 animate-in zoom-in duration-300" />
                <p className="text-white text-[11px] font-bold tracking-wider uppercase mb-2">Concluído!</p>
              </>
            ) : mainTask.status === 'failed' ? (
              <>
                <AlertTriangle className="w-8 h-8 text-red-500 mb-2" />
                <p className="text-white text-[10px] font-bold tracking-wider uppercase">Erro ao Enviar</p>
              </>
            ) : (
              <>
                <Loader2 className="w-7 h-7 text-primary animate-spin mb-2" />
                <p className="text-white text-[10px] font-bold tracking-wider uppercase">
                  {mainTask.type === 'UPLOAD_IMAGE' ? 'Enviando...' : 'Processando...'} {mainTask.progress}%
                </p>
              </>
            )}
          </div>
        )}

        {card.aiStatus === 'issues_found' && (
          <div className="absolute top-2 right-10 z-10 group-hover:hidden transition-all">
             <div className="bg-amber-500 p-1 rounded-full shadow-lg border border-white/20 animate-bounce">
                <Sparkles className="w-2.5 h-2.5 text-white" />
             </div>
          </div>
        )}

        {coverImage && !coverFailed && (
          <div className="relative overflow-hidden rounded-lg -mx-1 -mt-1 min-h-[120px] max-h-[260px] bg-black/40 group/img flex items-center justify-center">
            {coverImage.match(/\.(mp4|mov|m4v|webm|avi|mkv|3gp)(\?|#|$)/i) || coverImage.startsWith('data:video') ? (
              <video
                src={coverImage}
                muted
                playsInline
                preload="metadata"
                onError={() => setCoverFailed(true)}
                className="relative w-full h-auto max-h-[260px] object-contain transition-transform duration-500 group-hover/img:scale-105 p-0.5 pointer-events-none select-none"
              />
            ) : (
              <img
                src={coverImage}
                alt="Capa"
                loading="lazy"
                decoding="async"
                draggable="false"
                onError={() => setCoverFailed(true)}
                className="relative w-full h-auto max-h-[260px] object-contain transition-transform duration-500 group-hover/img:scale-105 p-0.5 pointer-events-none select-none"
              />
            )}
          </div>
        )}

        {coverImage && coverFailed && (
          <div className="rounded-lg -mx-1 -mt-1 py-3 px-2 bg-amber-500/10 border border-amber-500/20 text-center flex flex-col items-center justify-center gap-1 text-[11px] text-amber-300/80">
            <ImageIcon className="w-4 h-4 text-amber-400/70" />
            <span>Mídia indisponível (clique para reanexar)</span>
          </div>
        )}

        <div className="space-y-2 flex-1">
          {Array.isArray(card.labels) && card.labels.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {card.labels.map(label => {
                const parts = label.split('|');
                const hasColor = parts.length > 1;
                const colorClass = hasColor ? parts[0] : 'bg-red-600';
                const text = hasColor ? parts.slice(1).join('|') : label;
                return (
                  <span key={label} className={`px-2 py-0.5 text-[9px] font-bold text-white rounded-sm truncate max-w-full ${colorClass}`}>
                    {text}
                  </span>
                );
              })}
            </div>
          )}
          {mirroredFrom && (
            <div
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[9px] font-extrabold uppercase tracking-wider w-fit"
              title={`Card vinculado do Kanban de ${mirroredFrom}`}
            >
              <Link2 className="w-2.5 h-2.5 flex-shrink-0" />
              <span className="truncate max-w-[180px]">{mirroredFrom}</span>
            </div>
          )}
          <h4 className="font-bold text-[13px] text-white leading-tight uppercase line-clamp-2">{card.clientName}</h4>
          {card.calendarClientName && (
            <div className="flex items-center gap-1 text-[10px] text-orange-500/80 font-bold uppercase tracking-wider">
              <span className="opacity-40">Cliente:</span>
              <span className="truncate">{card.calendarClientName}</span>
            </div>
          )}
          {card.aiStatus === 'analyzing' && (
            <div className="flex items-center gap-1.5 mt-1.5 px-2 py-1 rounded-md bg-blue-500/10 border border-blue-500/20 text-blue-400">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span className="text-[9px] font-bold uppercase tracking-wider">IA Analisando</span>
            </div>
          )}
          {card.aiStatus === 'approved' && (
            <div className="flex items-center gap-1.5 mt-1.5 px-2 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
              <CheckCircle2 className="w-3 h-3" />
              <span className="text-[9px] font-bold uppercase tracking-wider">IA Aprovado</span>
            </div>
          )}
          {card.aiStatus === 'issues_found' && (
            <div className="flex items-center gap-1.5 mt-1.5 px-2 py-1 rounded-md bg-amber-500/10 border border-amber-500/20 text-amber-400">
              <AlertTriangle className="w-3 h-3" />
              <span className="text-[9px] font-bold uppercase tracking-wider">Problemas Encontrados</span>
            </div>
          )}
          {card.aiStatus === 'price_mismatch' && (
            <div className="flex items-center gap-1.5 mt-1.5 px-2 py-1 rounded-md bg-red-500/10 border border-red-500/20 text-red-400">
              <AlertTriangle className="w-3 h-3 animate-pulse" />
              <span className="text-[9px] font-bold uppercase tracking-wider">Erro de Preço</span>
            </div>
          )}
          {card.source === 'whatsapp' && (
            <div className="flex items-center gap-1 mt-1 text-emerald-500/60">
              <Smartphone className="w-3 h-3" />
              <span className="text-[9px] font-medium">WhatsApp</span>
            </div>
          )}
          
          {/* Trello-style Date Badge on Card Preview */}
          {(card.dueDate) && (
            <div className={`flex items-center gap-1.5 mt-2 px-2 py-1 rounded-md w-fit ${
              card.dueDateCompleted 
                ? 'bg-emerald-500 text-black' 
                : (new Date(card.dueDate) < new Date()) 
                  ? 'bg-red-500 text-white' 
                  : (new Date(card.dueDate).getTime() - new Date().getTime() < 24 * 60 * 60 * 1000)
                    ? 'bg-amber-500 text-black'
                    : 'bg-white/5 text-white/60 border border-white/5'
            }`}>
              <Clock className="w-3 h-3" />
              <span className="text-[10px] font-bold">
                {new Date(card.dueDate).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between mt-auto pt-1">
          <div className="flex items-center gap-2.5 text-white/50">
            {hasDescription && <div title="Este card possui descrição"><AlignLeft className="w-3.5 h-3.5" /></div>}
            {hasComments && (
              <div className="flex items-center gap-1 text-[11px] font-medium">
                <MessageSquare className="w-3 h-3" />
                <span>{safeComments.length}</span>
              </div>
            )}
            {totalChecklists > 0 && (
              <div className={`flex items-center gap-1 text-[11px] font-medium ${completedChecklists === totalChecklists ? 'text-emerald-500 bg-emerald-500/10 px-1 rounded-sm' : ''}`}>
                <CheckSquare className="w-3 h-3" />
                <span>{completedChecklists}/{totalChecklists}</span>
              </div>
            )}
            {images.length > 0 && (
              <div className="flex items-center gap-1 text-[11px] font-medium">
                <ImageIcon className="w-3 h-3" />
                <span>{images.length}</span>
              </div>
            )}
            {employee && safeAssignees.length === 0 && (
              <div className="bg-white/5 px-1.5 py-0.5 rounded border border-white/5 flex items-center gap-1 ml-1 max-w-[80px] overflow-hidden">
                <span className="w-1 h-1 rounded-full bg-primary/60 shrink-0" />
                <span className="text-[9px] font-bold text-white/50 uppercase truncate">{employee.name}</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 ml-2">
            {canApproveInstitucional && (
              <button
                type="button"
                data-no-dnd="true"
                onPointerDown={e => e.stopPropagation()}
                onClick={handleApproveInstitucional}
                disabled={isApprovingInstitucional}
                title="Aprovar e enviar direto para Apro Calendario (Postagem)"
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white text-[10px] font-black uppercase tracking-wider shadow-md transition-all active:scale-95 disabled:opacity-50"
              >
                {isApprovingInstitucional ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3 h-3" />
                )}
                Aprovar
              </button>
            )}
            {canSendToPost && (
              <button
                type="button"
                data-no-dnd="true"
                onPointerDown={e => e.stopPropagation()}
                onClick={handleSendToSocialQueue}
                disabled={isSendingToPost}
                title="Enviar para a Central de Postagem e mover para Postado"
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gradient-to-r from-pink-600 to-orange-500 hover:from-pink-500 hover:to-orange-400 text-white text-[10px] font-black uppercase tracking-wider shadow-md transition-all active:scale-95 disabled:opacity-50"
              >
                {isSendingToPost ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Send className="w-3 h-3" />
                )}
                Postar
              </button>
            )}
            {safeAssignees.length > 0 ? (
              <div className="flex items-center -space-x-1.5">
                {safeAssignees.map(u => (
                  <div key={u.id} className="w-6 h-6 rounded-full bg-gradient-to-br from-red-500 to-rose-600 border border-[#1C1C1E] flex items-center justify-center text-[9px] font-bold text-white shadow-sm ring-1 ring-white/10 overflow-hidden">
                    {u.avatarUrl ? <img src={u.avatarUrl} alt={u.fullName} className="w-full h-full object-cover" /> : (u.fullName || 'U').substring(0, 1).toUpperCase()}
                  </div>
                ))}
              </div>
            ) : employee && (
              <div className="w-6 h-6 rounded-full bg-gradient-to-br from-red-500 to-rose-600 border border-white/10 flex items-center justify-center text-[9px] font-bold text-white shadow-sm overflow-hidden text-center">
                {employee.photoUrl || (employee.avatar && employee.avatar.startsWith('http')) ? (
                  <img src={employee.photoUrl || employee.avatar} alt={employee.name} className="w-full h-full object-cover" />
                ) : (employee.name || 'U').substring(0, 1).toUpperCase()}
              </div>
            )}
          </div>
        </div>
      </div>
        </ContextMenuTrigger>
        <ContextMenuContent className="bg-[#1a1a1c] border-white/10 rounded-xl shadow-2xl min-w-[180px] z-[99999]">
          <ContextMenuItem 
            onClick={handleOpenDetail}
            className="text-[12px] font-semibold text-white/80 hover:bg-white/10 cursor-pointer rounded-lg px-3 py-2"
          >
            Abrir cartão
          </ContextMenuItem>
          {canSendToPost && (
            <ContextMenuItem
              onClick={() => handleSendToSocialQueue()}
              className="text-[12px] font-bold text-pink-400 hover:bg-pink-500/10 cursor-pointer rounded-lg px-3 py-2 flex items-center gap-2"
            >
              <Send className="w-3.5 h-3.5" /> Postar no Instagram
            </ContextMenuItem>
          )}
          <ContextMenuSeparator className="bg-white/5" />
          <ContextMenuItem 
            onClick={(e) => {
              e.preventDefault();
              setMoveDialogOpen(true);
            }}
            className="text-[12px] font-semibold text-white/80 hover:bg-white/10 cursor-pointer rounded-lg px-3 py-2 flex items-center gap-2"
          >
            <MoveRight className="w-3.5 h-3.5" /> Mover
          </ContextMenuItem>
          <ContextMenuItem 
            onClick={(e) => {
              e.preventDefault();
              setDuplicateDialogOpen(true);
            }}
            className="text-[12px] font-semibold text-white/80 hover:bg-white/10 cursor-pointer rounded-lg px-3 py-2 flex items-center gap-2"
          >
            <Copy className="w-3.5 h-3.5" /> Duplicar
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>

      {moveDialogOpen && (
        <MoveCardDialog 
          card={card} 
          open={moveDialogOpen} 
          onOpenChange={setMoveDialogOpen} 
        />
      )}

      {duplicateDialogOpen && (
        <DuplicateCardDialog 
          card={card} 
          open={duplicateDialogOpen} 
          onOpenChange={setDuplicateDialogOpen} 
        />
      )}

      {detailOpen && (
        <Suspense fallback={null}>
          <CardDetailDialog card={card} open={detailOpen} onOpenChange={setDetailOpen} />
        </Suspense>
      )}
    </>
  );
};

const KanbanCard = memo(KanbanCardInner, (prev, next) => {
  return (
    prev.card.id === next.card.id &&
    prev.card.column === next.card.column &&
    prev.card.position_index === next.card.position_index &&
    prev.card.clientName === next.card.clientName &&
    prev.card.description === next.card.description &&
    prev.card.images === next.card.images &&
    prev.card.history === next.card.history &&
    prev.card.notes === next.card.notes &&
    prev.card.checklists === next.card.checklists &&
    prev.card.comments === next.card.comments &&
    prev.card.assignedUsers === next.card.assignedUsers &&
    prev.card.aiStatus === next.card.aiStatus &&
    prev.card.coverImage === next.card.coverImage &&
    prev.card.timerRunning === next.card.timerRunning &&
    prev.card.timeSpent === next.card.timeSpent &&
    prev.card.employeeId === next.card.employeeId &&
    prev.card.calendarClientId === next.card.calendarClientId &&
    prev.card.calendarClientName === next.card.calendarClientName &&
    prev.employee === next.employee &&
    prev.mirroredFrom === next.mirroredFrom &&
    prev.mainTask === next.mainTask
  );
});

KanbanCard.displayName = 'KanbanCard';



const KanbanCardContainer = memo(({ card, boardEmployeeId, dragAttributes, dragListeners }: { card: KanbanCardType, boardEmployeeId?: string, dragAttributes?: any, dragListeners?: any }) => {
  const { employees, activeTasks, updateKanbanCard, moveKanbanCard, uploadKanbanAsset, triggerAICorrection } = useApp();
  const employee = employees.find(e => e.id === card.employeeId);
  const mirroredFrom = boardEmployeeId && card.employeeId !== boardEmployeeId ? employee?.name : undefined;
  const mainTask = activeTasks.length > 0 ? activeTasks.find(t => t.cardId === card.id) : undefined;
  return (
    <KanbanCard 
      card={card} 
      employee={employee}
      mirroredFrom={mirroredFrom}
      mainTask={mainTask}
      updateKanbanCard={updateKanbanCard} 
      moveKanbanCard={moveKanbanCard}
      uploadKanbanAsset={uploadKanbanAsset}
      triggerAICorrection={triggerAICorrection} 
      dragAttributes={dragAttributes}
      dragListeners={dragListeners}
    />
  );
});

KanbanCardContainer.displayName = 'KanbanCardContainer';

export default KanbanCardContainer;
