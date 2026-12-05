import { MemberRole, PersonRoleType, PropertyPurpose, PropertyStatus } from '../types/erp';

export function formatCurrencyBRL(cents: number | null | undefined): string {
  const value = Number(cents || 0) / 100;
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function parseCurrencyToCents(input: string): number {
  const cleaned = input.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

export function formatCentsForInput(cents: number | null | undefined): string {
  if (!cents) return '';
  return (cents / 100).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatDocument(doc: string | null | undefined): string {
  const digits = (doc ?? '').replace(/\D/g, '');
  if (digits.length === 11) {
    return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  }
  if (digits.length === 14) {
    return digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  }
  return doc || 'Não informado';
}

export function formatDateTimeBR(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateBR(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parts = iso.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return iso;
}

export const PERSON_ROLE_LABELS: Record<PersonRoleType, string> = {
  owner: 'Proprietário',
  tenant: 'Inquilino',
  buyer: 'Comprador',
  seller: 'Vendedor',
  guarantor: 'Fiador',
  broker: 'Corretor',
  employee: 'Funcionário',
  provider: 'Prestador de serviço',
};

export const MEMBER_ROLE_LABELS: Record<MemberRole, string> = {
  admin: 'Administrador',
  manager: 'Gerente',
  broker: 'Corretor',
  financial: 'Financeiro',
  assistant: 'Assistente Administrativo',
  viewer: 'Visualizador',
};

export const PROPERTY_STATUS_META: Record<
  PropertyStatus,
  { label: string; className: string }
> = {
  available: {
    label: 'Disponível',
    className:
      'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-950/50 dark:border-emerald-800/60',
  },
  negotiating: {
    label: 'Em negociação',
    className:
      'text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-400 dark:bg-blue-950/50 dark:border-blue-800/60',
  },
  reserved: {
    label: 'Reservado',
    className:
      'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-400 dark:bg-amber-950/50 dark:border-amber-800/60',
  },
  rented: {
    label: 'Alugado',
    className:
      'text-slate-700 bg-slate-100 border-slate-200 dark:text-slate-300 dark:bg-slate-800 dark:border-slate-700',
  },
  sold: {
    label: 'Vendido',
    className:
      'text-indigo-700 bg-indigo-50 border-indigo-200 dark:text-indigo-400 dark:bg-indigo-950/50 dark:border-indigo-800/60',
  },
  inactive: {
    label: 'Inativo',
    className:
      'text-rose-700 bg-rose-50 border-rose-200 dark:text-rose-400 dark:bg-rose-950/50 dark:border-rose-800/60',
  },
};

export const PROPERTY_PURPOSE_LABELS: Record<PropertyPurpose, string> = {
  rent: 'Locação',
  sale: 'Venda',
  both: 'Venda e Locação',
};

export const PROPERTY_TYPES = [
  'Apartamento',
  'Casa',
  'Cobertura',
  'Sala Comercial',
  'Loja',
  'Galpão',
  'Terreno',
  'Chácara / Sítio',
];

export const NEGOTIATION_STAGE_META: Record<string, { label: string; className: string }> = {
  lead: {
    label: 'Interesse Inicial',
    className: 'text-slate-700 bg-slate-100 border-slate-200 dark:text-slate-300 dark:bg-slate-800 dark:border-slate-700',
  },
  visit: {
    label: 'Visita Agendada',
    className: 'text-sky-700 bg-sky-50 border-sky-200 dark:text-sky-400 dark:bg-sky-950/50 dark:border-sky-800/60',
  },
  proposal: {
    label: 'Proposta Enviada',
    className: 'text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-400 dark:bg-blue-950/50 dark:border-blue-800/60',
  },
  analysis: {
    label: 'Em Análise',
    className: 'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-400 dark:bg-amber-950/50 dark:border-amber-800/60',
  },
  approved: {
    label: 'Aprovada',
    className: 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-950/50 dark:border-emerald-800/60',
  },
  closed: {
    label: 'Convertida em Contrato',
    className: 'text-indigo-700 bg-indigo-50 border-indigo-200 dark:text-indigo-400 dark:bg-indigo-950/50 dark:border-indigo-800/60',
  },
  lost: {
    label: 'Perdida',
    className: 'text-rose-700 bg-rose-50 border-rose-200 dark:text-rose-400 dark:bg-rose-950/50 dark:border-rose-800/60',
  },
};

export const CONTRACT_STATUS_META: Record<string, { label: string; className: string }> = {
  draft: {
    label: 'Em preparação',
    className: 'text-slate-700 bg-slate-100 border-slate-200 dark:text-slate-300 dark:bg-slate-800 dark:border-slate-700',
  },
  awaiting_docs: {
    label: 'Aguardando documentos',
    className: 'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-400 dark:bg-amber-950/50 dark:border-amber-800/60',
  },
  awaiting_signature: {
    label: 'Aguardando assinatura',
    className: 'text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-400 dark:bg-blue-950/50 dark:border-blue-800/60',
  },
  active: {
    label: 'Ativo',
    className: 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-950/50 dark:border-emerald-800/60',
  },
  suspended: {
    label: 'Suspenso',
    className: 'text-orange-700 bg-orange-50 border-orange-200 dark:text-orange-400 dark:bg-orange-950/50 dark:border-orange-800/60',
  },
  ended: {
    label: 'Encerrado',
    className: 'text-slate-600 bg-slate-100 border-slate-200 dark:text-slate-400 dark:bg-slate-800 dark:border-slate-700',
  },
  cancelled: {
    label: 'Cancelado',
    className: 'text-rose-700 bg-rose-50 border-rose-200 dark:text-rose-400 dark:bg-rose-950/50 dark:border-rose-800/60',
  },
};

export const PROCESS_PRIORITY_META: Record<string, { label: string; className: string }> = {
  low: { label: 'Baixa', className: 'text-slate-600 bg-slate-100 border-slate-200 dark:text-slate-300 dark:bg-slate-800 dark:border-slate-700' },
  medium: { label: 'Média', className: 'text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-400 dark:bg-blue-950/50 dark:border-blue-800/60' },
  high: { label: 'Alta', className: 'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-400 dark:bg-amber-950/50 dark:border-amber-800/60' },
  urgent: { label: 'Urgente', className: 'text-rose-700 bg-rose-50 border-rose-200 dark:text-rose-400 dark:bg-rose-950/50 dark:border-rose-800/60' },
};

export const PROCESS_STATUS_LABELS: Record<string, string> = {
  open: 'Aberto',
  in_progress: 'Em andamento',
  blocked: 'Bloqueado',
  completed: 'Concluído',
  cancelled: 'Cancelado',
};

export const DOCUMENT_CATEGORY_LABELS: Record<string, string> = {
  rg_cnh: 'RG / CNH',
  cpf: 'CPF / CNPJ',
  address_proof: 'Comprovante de Residência',
  income_proof: 'Comprovante de Renda',
  registry: 'Matrícula do Imóvel',
  deed: 'Escritura',
  contract: 'Contrato',
  proxy: 'Procuração',
  inspection: 'Laudo de Vistoria',
  property_doc: 'Documento do Imóvel',
  other: 'Outros Documentos',
};

export const DOCUMENT_ACCESS_LABELS: Record<string, string> = {
  all: 'Toda a Equipe',
  staff_only: 'Equipe Operacional (exceto Visualizador)',
  financial_only: 'Financeiro, Gerência e Admin',
  managers_only: 'Somente Gerência e Admin',
};

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const FINANCIAL_STATUS_META: Record<string, { label: string; className: string }> = {
  pending: {
    label: 'Pendente',
    className:
      'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-400 dark:bg-amber-950/50 dark:border-amber-800/60',
  },
  paid: {
    label: 'Quitado',
    className:
      'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-950/50 dark:border-emerald-800/60',
  },
  overdue: {
    label: 'Vencido',
    className:
      'text-rose-700 bg-rose-50 border-rose-200 dark:text-rose-400 dark:bg-rose-950/50 dark:border-rose-800/60',
  },
  cancelled: {
    label: 'Cancelado',
    className:
      'text-slate-500 bg-slate-100 border-slate-200 dark:text-slate-400 dark:bg-slate-800 dark:border-slate-700',
  },
};

export const CHARGE_STATUS_META: Record<string, { label: string; className: string }> = {
  pending: {
    label: 'Aguardando Pagamento',
    className:
      'text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-400 dark:bg-blue-950/50 dark:border-blue-800/60',
  },
  received: {
    label: 'Pago / Recebido',
    className:
      'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-950/50 dark:border-emerald-800/60',
  },
  confirmed: {
    label: 'Confirmado',
    className:
      'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-950/50 dark:border-emerald-800/60',
  },
  overdue: {
    label: 'Em Atraso',
    className:
      'text-rose-700 bg-rose-50 border-rose-200 dark:text-rose-400 dark:bg-rose-950/50 dark:border-rose-800/60',
  },
  cancelled: {
    label: 'Cancelada',
    className:
      'text-slate-500 bg-slate-100 border-slate-200 dark:text-slate-400 dark:bg-slate-800 dark:border-slate-700',
  },
  refunded: {
    label: 'Estornada',
    className:
      'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-400 dark:bg-amber-950/50 dark:border-amber-800/60',
  },
  failed: {
    label: 'Falha na Emissão',
    className:
      'text-rose-700 bg-rose-50 border-rose-200 dark:text-rose-400 dark:bg-rose-950/50 dark:border-rose-800/60',
  },
};

export const COMMISSION_TYPE_LABELS: Record<string, string> = {
  agency: 'Taxa Administrativa (Imobiliária)',
  broker: 'Comissão de Corretor',
  owner_payout: 'Repasse ao Proprietário',
};

export const COMMISSION_STATUS_META: Record<string, { label: string; className: string }> = {
  pending: {
    label: 'A Pagar / Pendente',
    className:
      'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-400 dark:bg-amber-950/50 dark:border-amber-800/60',
  },
  approved: {
    label: 'Aprovado',
    className:
      'text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-400 dark:bg-blue-950/50 dark:border-blue-800/60',
  },
  paid: {
    label: 'Quitado',
    className:
      'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-950/50 dark:border-emerald-800/60',
  },
  cancelled: {
    label: 'Cancelado',
    className:
      'text-slate-500 bg-slate-100 border-slate-200 dark:text-slate-400 dark:bg-slate-800 dark:border-slate-700',
  },
};
