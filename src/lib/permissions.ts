export type MemberRole = 'admin' | 'manager' | 'broker' | 'financial' | 'assistant' | 'viewer';

export type PermissionKey =
  | 'dashboard'
  | 'properties'
  | 'properties_write'
  | 'properties_delete'
  | 'people'
  | 'people_write'
  | 'people_delete'
  | 'negotiations'
  | 'negotiations_write'
  | 'contracts'
  | 'contracts_write'
  | 'processes'
  | 'processes_write'
  | 'documents'
  | 'documents_write'
  | 'financial'
  | 'financial_write'
  | 'financial_settle'
  | 'charges'
  | 'charges_emit'
  | 'commissions'
  | 'settings'
  | 'team_manage'
  | 'integrations_manage';

export interface PermissionDefinition {
  key: PermissionKey;
  label: string;
  description: string;
}

export interface PermissionGroup {
  title: string;
  items: PermissionDefinition[];
}

export const PERMISSION_GROUPS: PermissionGroup[] = [
  {
    title: 'Acesso aos Módulos',
    items: [
      { key: 'dashboard', label: 'Dashboard Executivo', description: 'Visualizar indicadores e gráficos da imobiliária' },
      { key: 'properties', label: 'Imóveis', description: 'Consultar carteira e detalhes dos imóveis' },
      { key: 'people', label: 'Pessoas', description: 'Visualizar proprietários, inquilinos, compradores e equipe' },
      { key: 'negotiations', label: 'Negociações', description: 'Acompanhar funil de propostas e leads' },
      { key: 'contracts', label: 'Contratos', description: 'Visualizar contratos de locação e venda' },
      { key: 'processes', label: 'Processos', description: 'Consultar processos administrativos' },
      { key: 'documents', label: 'Documentos', description: 'Acessar documentos conforme sigilo permitido' },
      { key: 'financial', label: 'Financeiro (Receber/Pagar)', description: 'Consultar lançamentos e fluxo de caixa' },
      { key: 'charges', label: 'Cobranças Pix', description: 'Visualizar faturas e cobranças Pix emitidas' },
      { key: 'commissions', label: 'Comissões e Repasses', description: 'Consultar extratos de comissões e repasses' },
      { key: 'settings', label: 'Configurações', description: 'Acessar tela de configurações e conta' },
    ],
  },
  {
    title: 'Poderes Operacionais e Edição',
    items: [
      { key: 'properties_write', label: 'Criar / Editar Imóveis', description: 'Cadastrar e alterar dados e fotos de imóveis' },
      { key: 'properties_delete', label: 'Arquivar / Excluir Imóveis', description: 'Arquivar ou remover imóveis da carteira' },
      { key: 'people_write', label: 'Criar / Editar Pessoas', description: 'Cadastrar e atualizar clientes, proprietários e corretores' },
      { key: 'people_delete', label: 'Excluir Pessoas', description: 'Remover cadastros de pessoas' },
      { key: 'negotiations_write', label: 'Gerir Negociações', description: 'Criar propostas, mover etapas e converter em contrato' },
      { key: 'contracts_write', label: 'Criar / Editar Contratos', description: 'Emitir e alterar contratos de locação ou venda' },
      { key: 'processes_write', label: 'Gerir Processos', description: 'Abrir processos, avançar etapas e concluir tarefas' },
      { key: 'documents_write', label: 'Enviar / Excluir Documentos', description: 'Fazer upload e remover arquivos' },
      { key: 'financial_write', label: 'Lançar Receitas e Despesas', description: 'Cadastrar e editar contas a receber e a pagar' },
      { key: 'financial_settle', label: 'Baixas, Exclusões e Repasses', description: 'Dar baixa manual, excluir títulos e pagar comissões' },
      { key: 'charges_emit', label: 'Emitir / Cancelar Cobranças', description: 'Gerar cobranças Pix diretamente no sistema' },
      { key: 'team_manage', label: 'Gerir Equipe e Permissões', description: 'Cadastrar funcionários e configurar poderes' },
      { key: 'integrations_manage', label: 'Configurar Empresa e Recebimento', description: 'Editar dados da imobiliária, Pix e conta recebedora' },
    ],
  },
];

export const ALL_PERMISSION_KEYS: PermissionKey[] = PERMISSION_GROUPS.flatMap((g) =>
  g.items.map((i) => i.key),
);

function buildMap(enabledKeys: PermissionKey[]): Record<PermissionKey, boolean> {
  const out = {} as Record<PermissionKey, boolean>;
  for (const key of ALL_PERMISSION_KEYS) {
    out[key] = enabledKeys.includes(key);
  }
  return out;
}

export const ROLE_DEFAULT_PERMISSIONS: Record<MemberRole, Record<PermissionKey, boolean>> = {
  admin: buildMap(ALL_PERMISSION_KEYS),
  manager: buildMap(
    ALL_PERMISSION_KEYS.filter((k) => k !== 'integrations_manage'),
  ),
  broker: buildMap([
    'dashboard',
    'properties',
    'properties_write',
    'people',
    'people_write',
    'negotiations',
    'negotiations_write',
    'contracts',
    'processes',
    'processes_write',
    'documents',
    'documents_write',
    'commissions',
    'settings',
  ]),
  financial: buildMap([
    'dashboard',
    'properties',
    'people',
    'contracts',
    'documents',
    'financial',
    'financial_write',
    'financial_settle',
    'charges',
    'charges_emit',
    'commissions',
    'settings',
  ]),
  assistant: buildMap([
    'dashboard',
    'properties',
    'properties_write',
    'people',
    'people_write',
    'negotiations',
    'negotiations_write',
    'contracts',
    'contracts_write',
    'processes',
    'processes_write',
    'documents',
    'documents_write',
    'financial',
    'financial_write',
    'settings',
  ]),
  viewer: buildMap([
    'dashboard',
    'properties',
    'people',
    'negotiations',
    'contracts',
    'processes',
    'documents',
    'settings',
  ]),
};

export function hasPermission(
  role: MemberRole | string | undefined | null,
  permissionsJson: Record<string, boolean> | undefined | null,
  key: PermissionKey,
): boolean {
  if (!role) return false;
  if (role === 'admin') return true;
  if (permissionsJson?.all === true) return true;
  if (permissionsJson && typeof permissionsJson[key] === 'boolean') {
    return permissionsJson[key];
  }
  const defaults = ROLE_DEFAULT_PERMISSIONS[role as MemberRole];
  return Boolean(defaults?.[key]);
}

export function getEffectivePermissions(
  role: MemberRole | string | undefined | null,
  permissionsJson: Record<string, boolean> | undefined | null,
): Record<PermissionKey, boolean> {
  const out = {} as Record<PermissionKey, boolean>;
  for (const key of ALL_PERMISSION_KEYS) {
    out[key] = hasPermission(role, permissionsJson, key);
  }
  return out;
}

export function isManagerRole(
  role: MemberRole | string | undefined | null,
  permissionsJson?: Record<string, boolean> | null,
): boolean {
  return (
    role === 'admin' ||
    role === 'manager' ||
    hasPermission(role, permissionsJson, 'team_manage')
  );
}
