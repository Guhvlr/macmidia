import { Input } from '@/components/ui/input';
import type {
  ClientContract,
  ClientInfoKey,
  ClientLevel,
  ContractServiceKey,
} from '@/contexts/app-types';
import { CLIENT_INFO_KEYS, CONTRACT_SERVICE_KEYS } from '@/contexts/app-types';
import { Award, ClipboardList, Crown, ListChecks } from 'lucide-react';
import {
  CLIENT_INFO_LABELS,
  CLIENT_LEVELS,
  CONTRACT_SERVICE_LABELS,
} from '../utils/clientContract';

/* ---------- Botões Sim / Não ---------- */
function YesNoToggle({
  value,
  onChange,
}: {
  value: boolean | null;
  onChange: (v: boolean) => void;
}) {
  const base =
    'h-10 px-5 rounded-xl text-[11px] font-black uppercase tracking-widest border transition-all';
  return (
    <div className="flex gap-2 shrink-0">
      <button
        type="button"
        onClick={() => onChange(true)}
        className={`${base} ${
          value === true
            ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
            : 'bg-white/5 border-white/10 text-white/40 hover:text-white hover:bg-white/10'
        }`}
      >
        Sim
      </button>
      <button
        type="button"
        onClick={() => onChange(false)}
        className={`${base} ${
          value === false
            ? 'bg-red-500/20 border-red-500/50 text-red-300'
            : 'bg-white/5 border-white/10 text-white/40 hover:text-white hover:bg-white/10'
        }`}
      >
        Não
      </button>
    </div>
  );
}

const LEVEL_STYLES: Record<ClientLevel, { active: string; dot: string }> = {
  ouro: {
    active: 'bg-gradient-to-br from-yellow-400/30 to-amber-600/20 border-yellow-400/70 text-yellow-200 shadow-[0_0_25px_rgba(250,204,21,0.25)]',
    dot: 'bg-yellow-400',
  },
  prata: {
    active: 'bg-gradient-to-br from-slate-200/25 to-slate-500/15 border-slate-300/70 text-slate-100 shadow-[0_0_25px_rgba(203,213,225,0.2)]',
    dot: 'bg-slate-300',
  },
  bronze: {
    active: 'bg-gradient-to-br from-orange-500/30 to-amber-800/20 border-orange-500/70 text-orange-200 shadow-[0_0_25px_rgba(249,115,22,0.25)]',
    dot: 'bg-orange-500',
  },
};

/* ---------- Aba CONTRATO ---------- */
export function ClientContractTab({
  contract,
  onChange,
}: {
  contract: ClientContract;
  onChange: (next: ClientContract) => void;
}) {
  const setLevel = (level: ClientLevel) => onChange({ ...contract, level });

  const setServiceEnabled = (key: ContractServiceKey, enabled: boolean) =>
    onChange({
      ...contract,
      services: {
        ...contract.services,
        [key]: { enabled, quantity: enabled ? contract.services[key].quantity : null },
      },
    });

  const setServiceQty = (key: ContractServiceKey, raw: string) => {
    const n = raw === '' ? null : Math.max(0, Math.floor(Number(raw)));
    onChange({
      ...contract,
      services: {
        ...contract.services,
        [key]: { ...contract.services[key], quantity: n === null || Number.isNaN(n) ? null : n },
      },
    });
  };

  return (
    <div className="space-y-8">
      {/* Nível do cliente (destaque) */}
      <div className="rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/10 via-white/[0.02] to-transparent p-6 space-y-4">
        <div className="flex items-center gap-2 text-primary">
          <Crown className="w-5 h-5" />
          <h3 className="text-base font-black uppercase tracking-wider">Nível do Cliente</h3>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {CLIENT_LEVELS.map(lvl => {
            const isActive = contract.level === lvl.value;
            return (
              <button
                key={lvl.value}
                type="button"
                onClick={() => setLevel(lvl.value)}
                className={`h-16 rounded-2xl border-2 flex items-center justify-center gap-2 text-sm font-black uppercase tracking-[0.2em] transition-all ${
                  isActive
                    ? LEVEL_STYLES[lvl.value].active
                    : 'bg-white/5 border-white/10 text-white/40 hover:text-white hover:bg-white/10'
                }`}
              >
                <span className={`w-2.5 h-2.5 rounded-full ${LEVEL_STYLES[lvl.value].dot}`} />
                {lvl.label}
                {isActive && <Award className="w-4 h-4" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Serviços contratados */}
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-primary">
          <ClipboardList className="w-4 h-4" />
          <h3 className="text-sm font-bold uppercase tracking-wider">Serviços do Contrato</h3>
        </div>
        <div className="space-y-3">
          {CONTRACT_SERVICE_KEYS.map(key => {
            const svc = contract.services[key];
            return (
              <div
                key={key}
                className="flex flex-col sm:flex-row sm:items-center gap-3 bg-white/5 border border-white/5 rounded-2xl p-4"
              >
                <span className="flex-1 font-bold text-sm text-white uppercase tracking-wider">
                  {CONTRACT_SERVICE_LABELS[key]}
                </span>
                <YesNoToggle value={svc.enabled} onChange={v => setServiceEnabled(key, v)} />
                {svc.enabled === true && (
                  <div className="flex items-center gap-2 animate-in fade-in zoom-in-95 duration-200">
                    <Input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      placeholder="Qtd"
                      value={svc.quantity ?? ''}
                      onChange={e => setServiceQty(key, e.target.value)}
                      className="w-24 bg-white/5 border-white/10 rounded-xl h-10 text-white font-bold text-center"
                    />
                    <span className="text-[10px] font-bold text-white/40 uppercase tracking-widest whitespace-nowrap">
                      por mês
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ---------- Dados extras (aba Informações) ---------- */
export function ClientInfoExtrasSection({
  contract,
  onChange,
}: {
  contract: ClientContract;
  onChange: (next: ClientContract) => void;
}) {
  const setValue = (key: ClientInfoKey, value: boolean) =>
    onChange({ ...contract, info: { ...contract.info, [key]: { ...contract.info[key], value } } });

  const setObs = (key: ClientInfoKey, obs: string) =>
    onChange({ ...contract, info: { ...contract.info, [key]: { ...contract.info[key], obs } } });

  return (
    <div className="space-y-4 pt-4 border-t border-white/5">
      <div className="flex items-center gap-2 text-primary">
        <ListChecks className="w-4 h-4" />
        <h3 className="text-sm font-bold uppercase tracking-wider">Dados do Cliente</h3>
      </div>
      <div className="space-y-3">
        {CLIENT_INFO_KEYS.map(key => {
          const ans = contract.info[key];
          return (
            <div
              key={key}
              className="flex flex-col md:flex-row md:items-center gap-3 bg-white/5 border border-white/5 rounded-2xl p-4"
            >
              <span className="md:w-48 shrink-0 font-bold text-sm text-white uppercase tracking-wider">
                {CLIENT_INFO_LABELS[key]}
              </span>
              <YesNoToggle value={ans.value} onChange={v => setValue(key, v)} />
              <Input
                placeholder="Obs..."
                value={ans.obs}
                onChange={e => setObs(key, e.target.value)}
                className="flex-1 bg-white/5 border-white/10 rounded-xl h-10 text-white"
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
