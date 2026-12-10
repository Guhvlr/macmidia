import {
  CLIENT_INFO_KEYS,
  CONTRACT_SERVICE_KEYS,
  type ClientContract,
  type ClientInfoKey,
  type ClientLevel,
  type ContractServiceKey,
} from '@/contexts/app-types';

export const CONTRACT_SERVICE_LABELS: Record<ContractServiceKey, string> = {
  institucionais: 'Institucionais',
  ofertas: 'Ofertas',
  videos: 'Vídeos',
  tv: 'TV',
  whatsapp: 'WhatsApp',
};

export const CLIENT_INFO_LABELS: Record<ClientInfoKey, string> = {
  gruposWhatsapp: 'Grupos de WhatsApp',
  cartaoLoja: 'Cartão da Loja',
  entrega: 'Entrega',
  ecommerce: 'E-commerce',
  encomendaPadaria: 'Encomenda Padaria',
  acougue: 'Açougue',
};

export const CLIENT_LEVELS: { value: ClientLevel; label: string }[] = [
  { value: 'ouro', label: 'Ouro' },
  { value: 'prata', label: 'Prata' },
  { value: 'bronze', label: 'Bronze' },
];

/** Garante que o contrato sempre tenha todos os campos (mesmo se vier incompleto do banco). */
export function normalizeContract(raw?: Partial<ClientContract> | null): ClientContract {
  const services = {} as ClientContract['services'];
  for (const key of CONTRACT_SERVICE_KEYS) {
    const s = raw?.services?.[key];
    const enabled = typeof s?.enabled === 'boolean' ? s.enabled : null;
    const qty = typeof s?.quantity === 'number' && Number.isFinite(s.quantity) ? s.quantity : null;
    services[key] = { enabled, quantity: enabled ? qty : null };
  }

  const info = {} as ClientContract['info'];
  for (const key of CLIENT_INFO_KEYS) {
    const a = raw?.info?.[key];
    info[key] = {
      value: typeof a?.value === 'boolean' ? a.value : null,
      obs: typeof a?.obs === 'string' ? a.obs : '',
    };
  }

  const level =
    raw?.level === 'ouro' || raw?.level === 'prata' || raw?.level === 'bronze' ? raw.level : null;

  return { level, services, info, updatedAt: raw?.updatedAt };
}
