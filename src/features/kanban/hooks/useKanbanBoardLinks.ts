import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { normalizeColumnKey } from '@/features/kanban/utils/cardOrder';

const BOARD_LINKS_STORAGE_KEY = '@macmidia:kanban_board_links_v1';
const BOARD_LINKS_SETTINGS_KEY = 'kanban_board_links';
const BOARD_LINKS_EVENT = 'macmidia:kanban-board-links-changed';

/**
 * Colunas padrão espelhadas quando um Kanban (origem) é vinculado a outro Kanban (destino).
 * Colunas personalizadas (ex: Institucional) e "Postado" NÃO são espelhadas.
 */
export const MIRRORED_KANBAN_COLUMNS = new Set<string>([
  'para-producao',
  'em-producao',
  'alteracao',
  'para-correcao',
  'correcao-cliente',
  'aprovado-programar',
]);

export function isMirroredKanbanColumn(columnKey?: string | null): boolean {
  if (!columnKey) return false;
  return MIRRORED_KANBAN_COLUMNS.has(normalizeColumnKey(columnKey));
}

/**
 * Mapa de vínculos unidirecionais:
 * `{ [sourceEmployeeId]: targetEmployeeId[] }`
 *
 * Exemplo: `{ "abc": ["gustavo"] }` significa que cards criados no Kanban "ABC"
 * nas colunas padrão também aparecem (espelhados em tempo real, sem duplicar)
 * no Kanban "Gustavo". Cards criados em "Gustavo" NÃO aparecem em "ABC".
 */
export type KanbanBoardLinksMap = Record<string, string[]>;

function sanitizeLinksMap(raw: unknown): KanbanBoardLinksMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const cleaned: KanbanBoardLinksMap = {};
  for (const [sourceId, targets] of Object.entries(raw as Record<string, unknown>)) {
    if (!sourceId || !Array.isArray(targets)) continue;
    const validTargets = Array.from(
      new Set(
        targets.filter(
          (t): t is string => typeof t === 'string' && t.trim().length > 0 && t !== sourceId
        )
      )
    );
    if (validTargets.length > 0) {
      cleaned[sourceId] = validTargets;
    }
  }
  return cleaned;
}

function readLocalLinks(): KanbanBoardLinksMap {
  try {
    const raw = localStorage.getItem(BOARD_LINKS_STORAGE_KEY);
    return raw ? sanitizeLinksMap(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

function writeLocalLinks(next: KanbanBoardLinksMap) {
  try {
    localStorage.setItem(BOARD_LINKS_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(BOARD_LINKS_EVENT, { detail: next }));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Gerencia o vínculo de espelhamento entre Kanbans da equipe.
 * Persistido no Supabase (`social_posts` com `provider = 'system_team_links'` + backup em `settings`)
 * e sincronizado em tempo real para toda a equipe.
 */
export function useKanbanBoardLinks() {
  const [links, setLinks] = useState<KanbanBoardLinksMap>(() => readLocalLinks());
  const linksRef = useRef<KanbanBoardLinksMap>(links);
  linksRef.current = links;

  useEffect(() => {
    let mounted = true;

    const handleLocalSync = (e: Event) => {
      const custom = e as CustomEvent<KanbanBoardLinksMap>;
      if (custom.detail && typeof custom.detail === 'object') {
        setLinks(sanitizeLinksMap(custom.detail));
      } else {
        setLinks(readLocalLinks());
      }
    };
    window.addEventListener(BOARD_LINKS_EVENT, handleLocalSync);

    const fetchLinks = async () => {
      try {
        // 1. Busca em social_posts (aberto para leitura por ADMIN, USER e GUEST)
        const { data: postRow } = await (supabase as any)
          .from('social_posts')
          .select('caption')
          .eq('provider', 'system_team_links')
          .eq('title', BOARD_LINKS_SETTINGS_KEY)
          .maybeSingle();

        let parsed: KanbanBoardLinksMap | null = null;
        if (postRow?.caption) {
          try {
            parsed = sanitizeLinksMap(JSON.parse(postRow.caption));
          } catch {
            // ignore
          }
        }

        // 2. Fallback em settings (caso exista apenas lá)
        if (!parsed) {
          const { data } = await supabase
            .from('settings')
            .select('value')
            .eq('key', BOARD_LINKS_SETTINGS_KEY)
            .maybeSingle();
          if (data?.value) {
            try {
              parsed = sanitizeLinksMap(JSON.parse(data.value));
            } catch {
              // ignore
            }
          }
        }

        if (mounted && parsed) {
          setLinks(parsed);
          try {
            localStorage.setItem(BOARD_LINKS_STORAGE_KEY, JSON.stringify(parsed));
          } catch {
            // ignore
          }
        }
      } catch {
        // mantém fallback local
      }
    };

    fetchLinks();

    // Realtime via social_posts (atualiza instantaneamente em todas as abas/dispositivos)
    const channel = supabase
      .channel(`kanban_board_links_sync_${Math.random().toString(36).slice(2, 8)}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'social_posts',
          filter: `title=eq.${BOARD_LINKS_SETTINGS_KEY}`,
        },
        payload => {
          const newRow = payload.new as any;
          if (newRow && newRow.provider === 'system_team_links' && newRow.caption) {
            try {
              const parsed = sanitizeLinksMap(JSON.parse(newRow.caption));
              if (mounted) {
                setLinks(parsed);
                try {
                  localStorage.setItem(BOARD_LINKS_STORAGE_KEY, JSON.stringify(parsed));
                } catch {
                  // ignore
                }
              }
            } catch {
              // ignore
            }
          }
        }
      )
      .subscribe();

    return () => {
      mounted = false;
      window.removeEventListener(BOARD_LINKS_EVENT, handleLocalSync);
      supabase.removeChannel(channel);
    };
  }, []);

  const saveLinks = useCallback(async (nextRaw: KanbanBoardLinksMap) => {
    const next = sanitizeLinksMap(nextRaw);
    linksRef.current = next;
    setLinks(next);
    writeLocalLinks(next);

    // Salva em social_posts (mesmo padrão dos vínculos de calendário)
    try {
      const { data: existing } = await (supabase as any)
        .from('social_posts')
        .select('id')
        .eq('provider', 'system_team_links')
        .eq('title', BOARD_LINKS_SETTINGS_KEY)
        .maybeSingle();

      if (existing?.id) {
        await (supabase as any)
          .from('social_posts')
          .update({
            caption: JSON.stringify(next),
            updated_at: new Date().toISOString(),
          })
          .eq('id', existing.id);
      } else {
        await (supabase as any)
          .from('social_posts')
          .insert({
            provider: 'system_team_links',
            title: BOARD_LINKS_SETTINGS_KEY,
            caption: JSON.stringify(next),
            status: 'para_postar',
            placement: 'feed',
          });
      }
    } catch (err) {
      console.warn('Erro ao salvar vínculos de Kanban no social_posts:', err);
    }

    // Backup silencioso em settings (quando admin)
    try {
      await supabase.from('settings').upsert({
        key: BOARD_LINKS_SETTINGS_KEY,
        value: JSON.stringify(next),
      });
    } catch {
      // ignora se não tiver permissão
    }
  }, []);

  const toggleBoardLink = useCallback(
    async (sourceEmployeeId: string, targetEmployeeId: string): Promise<{ linked: boolean }> => {
      if (!sourceEmployeeId || !targetEmployeeId || sourceEmployeeId === targetEmployeeId) {
        return { linked: false };
      }
      const latest = linksRef.current;
      const currentTargets = latest[sourceEmployeeId] || [];
      const alreadyLinked = currentTargets.includes(targetEmployeeId);
      const nextTargets = alreadyLinked
        ? currentTargets.filter(id => id !== targetEmployeeId)
        : [...currentTargets, targetEmployeeId];

      const next: KanbanBoardLinksMap = { ...latest };
      if (nextTargets.length > 0) {
        next[sourceEmployeeId] = nextTargets;
      } else {
        delete next[sourceEmployeeId];
      }

      await saveLinks(next);
      return { linked: !alreadyLinked };
    },
    [saveLinks]
  );

  const clearSourceLinks = useCallback(
    async (sourceEmployeeId: string) => {
      const latest = linksRef.current;
      if (!latest[sourceEmployeeId]?.length) return;
      const next: KanbanBoardLinksMap = { ...latest };
      delete next[sourceEmployeeId];
      await saveLinks(next);
    },
    [saveLinks]
  );

  const getTargetsForSource = useCallback(
    (sourceEmployeeId: string): string[] => {
      return links[sourceEmployeeId] || [];
    },
    [links]
  );

  const getSourcesForTarget = useCallback(
    (targetEmployeeId: string): string[] => {
      return Object.entries(links)
        .filter(([, targetIds]) => Array.isArray(targetIds) && targetIds.includes(targetEmployeeId))
        .map(([sourceId]) => sourceId);
    },
    [links]
  );

  return {
    links,
    toggleBoardLink,
    clearSourceLinks,
    getTargetsForSource,
    getSourcesForTarget,
  };
}
