import { relations, sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. Planos Comerciais SaaS
export const plans = pgTable('plans', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // 'basic' | 'pro' | 'enterprise'
  name: text('name').notNull(),
  description: text('description').notNull(),
  monthlyPriceCents: integer('monthly_price_cents').notNull(),
  maxUsers: integer('max_users').notNull(),
  maxProperties: integer('max_properties').notNull(),
  featuresJson: jsonb('features_json').$type<string[]>().notNull().default([]),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 2. Imobiliárias (Tenants)
export const agencies = pgTable('agencies', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  legalName: text('legal_name'),
  cnpj: text('cnpj'),
  email: text('email'),
  phone: text('phone'),
  creci: text('creci'),
  city: text('city'),
  state: text('state'),
  logoUrl: text('logo_url'),
  primaryColor: text('primary_color').notNull().default('#2563EB'),
  status: text('status').notNull().default('active'), // 'active' | 'suspended' | 'cancelled'
  asaasEnv: text('asaas_env').notNull().default('sandbox'), // 'sandbox' | 'production'
  asaasApiKeyEnc: text('asaas_api_key_enc'),
  asaasApiKeyLast4: text('asaas_api_key_last4'),
  asaasWebhookTokenEnc: text('asaas_webhook_token_enc'),
  asaasWalletId: text('asaas_wallet_id'),
  receivingPixKeyType: text('receiving_pix_key_type'), // 'CPF' | 'CNPJ' | 'EMAIL' | 'PHONE' | 'EVP'
  receivingPixKey: text('receiving_pix_key'),
  receivingBankName: text('receiving_bank_name'),
  receivingBankBranch: text('receiving_bank_branch'),
  receivingBankAccount: text('receiving_bank_account'),
  receivingBankAccountType: text('receiving_bank_account_type'), // 'checking' | 'savings' | 'payment'
  receivingAccountHolder: text('receiving_account_holder'),
  receivingAccountDocument: text('receiving_account_document'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 3. Assinaturas SaaS das Imobiliárias
export const saasSubscriptions = pgTable('saas_subscriptions', {
  id: serial('id').primaryKey(),
  agencyId: integer('agency_id')
    .references(() => agencies.id, { onDelete: 'cascade' })
    .notNull(),
  planId: integer('plan_id')
    .references(() => plans.id)
    .notNull(),
  status: text('status').notNull().default('active'), // 'trial' | 'active' | 'past_due' | 'cancelled'
  amountCents: integer('amount_cents').notNull(),
  currentPeriodStart: timestamp('current_period_start').defaultNow().notNull(),
  currentPeriodEnd: timestamp('current_period_end').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 4. Usuários Autenticados (Firebase UID ou E-mail/Senha)
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull(),
  avatarUrl: text('avatar_url'),
  passwordHash: text('password_hash'),
  isSaasAdmin: boolean('is_saas_admin').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 5. Vínculo Usuário x Imobiliária e Perfis RBAC
export const agencyMembers = pgTable(
  'agency_members',
  {
    id: serial('id').primaryKey(),
    agencyId: integer('agency_id')
      .references(() => agencies.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('admin'), // 'admin' | 'manager' | 'broker' | 'financial' | 'assistant' | 'viewer'
    permissionsJson: jsonb('permissions_json').$type<Record<string, boolean>>().notNull().default({}),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('agency_members_agency_user_uidx').on(table.agencyId, table.userId)],
);

// 6. Pessoas (Banco Centralizado Multi-Papel)
export const people = pgTable(
  'people',
  {
    id: serial('id').primaryKey(),
    agencyId: integer('agency_id')
      .references(() => agencies.id, { onDelete: 'cascade' })
      .notNull(),
    fullName: text('full_name').notNull(),
    documentNumber: text('document_number'), // CPF ou CNPJ normalizado (somente dígitos)
    personType: text('person_type').notNull().default('PF'), // 'PF' | 'PJ'
    birthDate: text('birth_date'),
    phone: text('phone'),
    whatsapp: text('whatsapp'),
    email: text('email'),
    zipCode: text('zip_code'),
    street: text('street'),
    number: text('number'),
    complement: text('complement'),
    neighborhood: text('neighborhood'),
    city: text('city'),
    state: text('state'),
    maritalStatus: text('marital_status'),
    profession: text('profession'),
    internalNotes: text('internal_notes'),
    asaasCustomerId: text('asaas_customer_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('people_agency_idx').on(table.agencyId),
    uniqueIndex('people_agency_document_uidx')
      .on(table.agencyId, table.documentNumber)
      .where(sql`${table.documentNumber} is not null and ${table.documentNumber} <> ''`),
  ],
);

// 7. Papéis das Pessoas (uma mesma pessoa pode ter múltiplos papéis)
export const personRoles = pgTable(
  'person_roles',
  {
    id: serial('id').primaryKey(),
    agencyId: integer('agency_id')
      .references(() => agencies.id, { onDelete: 'cascade' })
      .notNull(),
    personId: integer('person_id')
      .references(() => people.id, { onDelete: 'cascade' })
      .notNull(),
    roleType: text('role_type').notNull(), // 'owner' | 'tenant' | 'buyer' | 'seller' | 'guarantor' | 'broker' | 'employee' | 'provider'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('person_roles_unique_uidx').on(table.agencyId, table.personId, table.roleType),
  ],
);

// 8. Imóveis
export const properties = pgTable(
  'properties',
  {
    id: serial('id').primaryKey(),
    agencyId: integer('agency_id')
      .references(() => agencies.id, { onDelete: 'cascade' })
      .notNull(),
    internalCode: text('internal_code').notNull(),
    title: text('title').notNull(),
    propertyType: text('property_type').notNull(), // 'Apartamento' | 'Casa' | 'Sala Comercial' | 'Terreno' | 'Galpão' | 'Cobertura'
    purpose: text('purpose').notNull().default('rent'), // 'sale' | 'rent' | 'both'
    status: text('status').notNull().default('available'), // 'available' | 'negotiating' | 'reserved' | 'rented' | 'sold' | 'inactive'
    zipCode: text('zip_code'),
    street: text('street').notNull(),
    number: text('number'),
    complement: text('complement'),
    neighborhood: text('neighborhood').notNull(),
    city: text('city').notNull(),
    state: text('state').notNull(),
    totalArea: numeric('total_area', { precision: 10, scale: 2 }),
    builtArea: numeric('built_area', { precision: 10, scale: 2 }),
    bedrooms: integer('bedrooms').notNull().default(0),
    bathrooms: integer('bathrooms').notNull().default(0),
    parkingSpaces: integer('parking_spaces').notNull().default(0),
    description: text('description'),
    salePriceCents: bigint('sale_price_cents', { mode: 'number' }).notNull().default(0),
    rentPriceCents: bigint('rent_price_cents', { mode: 'number' }).notNull().default(0),
    condoFeeCents: bigint('condo_fee_cents', { mode: 'number' }).notNull().default(0),
    iptuCents: bigint('iptu_cents', { mode: 'number' }).notNull().default(0),
    ownerPersonId: integer('owner_person_id').references(() => people.id, { onDelete: 'set null' }),
    brokerPersonId: integer('broker_person_id').references(() => people.id, { onDelete: 'set null' }),
    archivedAt: timestamp('archived_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('properties_agency_idx').on(table.agencyId),
    uniqueIndex('properties_agency_code_uidx').on(table.agencyId, table.internalCode),
  ],
);

// 9. Galeria de Fotos do Imóvel
export const propertyPhotos = pgTable('property_photos', {
  id: serial('id').primaryKey(),
  agencyId: integer('agency_id')
    .references(() => agencies.id, { onDelete: 'cascade' })
    .notNull(),
  propertyId: integer('property_id')
    .references(() => properties.id, { onDelete: 'cascade' })
    .notNull(),
  url: text('url').notNull(),
  caption: text('caption'),
  sortOrder: integer('sort_order').notNull().default(0),
  isCover: boolean('is_cover').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 10. Histórico do Imóvel
export const propertyHistory = pgTable('property_history', {
  id: serial('id').primaryKey(),
  agencyId: integer('agency_id')
    .references(() => agencies.id, { onDelete: 'cascade' })
    .notNull(),
  propertyId: integer('property_id')
    .references(() => properties.id, { onDelete: 'cascade' })
    .notNull(),
  actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  eventType: text('event_type').notNull(),
  description: text('description').notNull(),
  changesJson: jsonb('changes_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 11. Negociações (Fase 2)
export const negotiations = pgTable(
  'negotiations',
  {
    id: serial('id').primaryKey(),
    agencyId: integer('agency_id')
      .references(() => agencies.id, { onDelete: 'cascade' })
      .notNull(),
    code: text('code').notNull(),
    propertyId: integer('property_id')
      .references(() => properties.id, { onDelete: 'cascade' })
      .notNull(),
    clientPersonId: integer('client_person_id')
      .references(() => people.id, { onDelete: 'cascade' })
      .notNull(),
    brokerPersonId: integer('broker_person_id').references(() => people.id, { onDelete: 'set null' }),
    type: text('type').notNull().default('rent'), // 'rent' | 'sale'
    stage: text('stage').notNull().default('lead'), // 'lead' | 'visit' | 'proposal' | 'analysis' | 'approved' | 'closed' | 'lost'
    proposedValueCents: bigint('proposed_value_cents', { mode: 'number' }).notNull().default(0),
    expectedCloseDate: text('expected_close_date'),
    convertedContractId: integer('converted_contract_id'),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('negotiations_agency_idx').on(table.agencyId),
    uniqueIndex('negotiations_agency_code_uidx').on(table.agencyId, table.code),
  ],
);

// 12. Contratos (Fase 2)
export const contracts = pgTable(
  'contracts',
  {
    id: serial('id').primaryKey(),
    agencyId: integer('agency_id')
      .references(() => agencies.id, { onDelete: 'cascade' })
      .notNull(),
    code: text('code').notNull(),
    type: text('type').notNull().default('rent'), // 'rent' | 'sale'
    status: text('status').notNull().default('draft'), // 'draft' | 'awaiting_docs' | 'awaiting_signature' | 'active' | 'suspended' | 'ended' | 'cancelled'
    propertyId: integer('property_id')
      .references(() => properties.id, { onDelete: 'restrict' })
      .notNull(),
    ownerPersonId: integer('owner_person_id').references(() => people.id, { onDelete: 'set null' }),
    clientPersonId: integer('client_person_id')
      .references(() => people.id, { onDelete: 'restrict' })
      .notNull(),
    guarantorPersonId: integer('guarantor_person_id').references(() => people.id, { onDelete: 'set null' }),
    brokerPersonId: integer('broker_person_id').references(() => people.id, { onDelete: 'set null' }),
    startDate: text('start_date').notNull(),
    endDate: text('end_date'),
    negotiatedValueCents: bigint('negotiated_value_cents', { mode: 'number' }).notNull().default(0),
    monthlyRentCents: bigint('monthly_rent_cents', { mode: 'number' }).notNull().default(0),
    dueDay: integer('due_day').notNull().default(10),
    condoFeeCents: bigint('condo_fee_cents', { mode: 'number' }).notNull().default(0),
    iptuCents: bigint('iptu_cents', { mode: 'number' }).notNull().default(0),
    lateFeePercent: numeric('late_fee_percent', { precision: 5, scale: 2 }).notNull().default('2.00'),
    dailyInterestPercent: numeric('daily_interest_percent', { precision: 5, scale: 3 })
      .notNull()
      .default('0.033'),
    readjustmentIndex: text('readjustment_index').notNull().default('IGPM'), // 'IGPM' | 'IPCA' | 'INPC' | 'FIXED' | 'NONE'
    readjustmentConditions: text('readjustment_conditions'),
    readjustmentBaseMonth: text('readjustment_base_month'),
    agencyCommissionPercent: numeric('agency_commission_percent', { precision: 5, scale: 2 })
      .notNull()
      .default('10.00'),
    brokerCommissionPercent: numeric('broker_commission_percent', { precision: 5, scale: 2 })
      .notNull()
      .default('0.00'),
    autoGenerateBilling: boolean('auto_generate_billing').notNull().default(false),
    billingDaysBeforeDue: integer('billing_days_before_due').notNull().default(10),
    billingPaymentMethod: text('billing_payment_method').notNull().default('BOLETO'), // 'BOLETO' | 'PIX'
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('contracts_agency_idx').on(table.agencyId),
    uniqueIndex('contracts_agency_code_uidx').on(table.agencyId, table.code),
  ],
);

// 12b. Histórico de Alterações do Contrato
export const contractHistory = pgTable('contract_history', {
  id: serial('id').primaryKey(),
  agencyId: integer('agency_id')
    .references(() => agencies.id, { onDelete: 'cascade' })
    .notNull(),
  contractId: integer('contract_id')
    .references(() => contracts.id, { onDelete: 'cascade' })
    .notNull(),
  actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  eventType: text('event_type').notNull(),
  description: text('description').notNull(),
  changesJson: jsonb('changes_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 12c. Etapas Configuráveis de Processos Administrativos
export const processStages = pgTable(
  'process_stages',
  {
    id: serial('id').primaryKey(),
    agencyId: integer('agency_id')
      .references(() => agencies.id, { onDelete: 'cascade' })
      .notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    isSystem: boolean('is_system').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('process_stages_agency_code_uidx').on(table.agencyId, table.code),
  ],
);

// 12d. Processos Administrativos (Tabela e Kanban)
export interface ChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export const processes = pgTable(
  'processes',
  {
    id: serial('id').primaryKey(),
    agencyId: integer('agency_id')
      .references(() => agencies.id, { onDelete: 'cascade' })
      .notNull(),
    processNumber: text('process_number').notNull(),
    type: text('type').notNull(), // 'Locação' | 'Venda' | 'Análise Cadastral' | 'Análise Documental' | 'Aprovação de Proposta' | 'Elaboração de Contrato' | 'Renovação Contratual' | 'Encerramento de Contrato'
    title: text('title').notNull(),
    personId: integer('person_id').references(() => people.id, { onDelete: 'set null' }),
    propertyId: integer('property_id').references(() => properties.id, { onDelete: 'set null' }),
    contractId: integer('contract_id').references(() => contracts.id, { onDelete: 'set null' }),
    assigneePersonId: integer('assignee_person_id').references(() => people.id, { onDelete: 'set null' }),
    openedAt: text('opened_at').notNull(),
    dueDate: text('due_date'),
    stageCode: text('stage_code').notNull().default('triage'),
    status: text('status').notNull().default('open'), // 'open' | 'in_progress' | 'blocked' | 'completed' | 'cancelled'
    priority: text('priority').notNull().default('medium'), // 'low' | 'medium' | 'high' | 'urgent'
    checklistJson: jsonb('checklist_json').$type<ChecklistItem[]>().notNull().default([]),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('processes_agency_idx').on(table.agencyId),
    uniqueIndex('processes_agency_number_uidx').on(table.agencyId, table.processNumber),
  ],
);

export const processComments = pgTable('process_comments', {
  id: serial('id').primaryKey(),
  agencyId: integer('agency_id')
    .references(() => agencies.id, { onDelete: 'cascade' })
    .notNull(),
  processId: integer('process_id')
    .references(() => processes.id, { onDelete: 'cascade' })
    .notNull(),
  authorUserId: integer('author_user_id').references(() => users.id, { onDelete: 'set null' }),
  comment: text('comment').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const processHistory = pgTable('process_history', {
  id: serial('id').primaryKey(),
  agencyId: integer('agency_id')
    .references(() => agencies.id, { onDelete: 'cascade' })
    .notNull(),
  processId: integer('process_id')
    .references(() => processes.id, { onDelete: 'cascade' })
    .notNull(),
  actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  eventType: text('event_type').notNull(),
  description: text('description').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 12e. Repositório Digital de Documentos
export const documents = pgTable(
  'documents',
  {
    id: serial('id').primaryKey(),
    agencyId: integer('agency_id')
      .references(() => agencies.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    category: text('category').notNull(), // 'rg_cnh' | 'cpf' | 'address_proof' | 'income_proof' | 'registry' | 'deed' | 'contract' | 'proxy' | 'inspection' | 'property_doc' | 'other'
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull(),
    contentBase64: text('content_base64').notNull(),
    expiresAt: text('expires_at'),
    accessLevel: text('access_level').notNull().default('all'), // 'all' | 'staff_only' | 'managers_only' | 'financial_only'
    personId: integer('person_id').references(() => people.id, { onDelete: 'set null' }),
    propertyId: integer('property_id').references(() => properties.id, { onDelete: 'set null' }),
    contractId: integer('contract_id').references(() => contracts.id, { onDelete: 'set null' }),
    processId: integer('process_id').references(() => processes.id, { onDelete: 'set null' }),
    notes: text('notes'),
    uploadedByUserId: integer('uploaded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('documents_agency_idx').on(table.agencyId)],
);

// 13. Categorias, Cobranças Asaas, Lançamentos Financeiros, Comissões e Webhooks (Fase 3)
export interface ChargeSplitBreakdown {
  rentCents: number;
  condoFeeCents: number;
  iptuCents: number;
  agencyFeeCents: number;
  agencyFeePercent: number;
  brokerCommissionCents: number;
  brokerCommissionPercent: number;
  ownerPayoutCents: number;
}

export const financialCategories = pgTable('financial_categories', {
  id: serial('id').primaryKey(),
  agencyId: integer('agency_id')
    .references(() => agencies.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  kind: text('kind').notNull(), // 'income' | 'expense'
  isSystem: boolean('is_system').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const charges = pgTable(
  'charges',
  {
    id: serial('id').primaryKey(),
    agencyId: integer('agency_id')
      .references(() => agencies.id, { onDelete: 'cascade' })
      .notNull(),
    contractId: integer('contract_id').references(() => contracts.id, { onDelete: 'set null' }),
    payerPersonId: integer('payer_person_id')
      .references(() => people.id, { onDelete: 'restrict' })
      .notNull(),
    propertyId: integer('property_id').references(() => properties.id, { onDelete: 'set null' }),
    ownerPersonId: integer('owner_person_id').references(() => people.id, { onDelete: 'set null' }),
    referenceMonth: text('reference_month'), // 'YYYY-MM'
    description: text('description').notNull(),
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull().default(0),
    finePercent: numeric('fine_percent', { precision: 5, scale: 2 }).notNull().default('2.00'),
    interestPercent: numeric('interest_percent', { precision: 5, scale: 3 })
      .notNull()
      .default('0.033'),
    issueDate: text('issue_date').notNull(),
    dueDate: text('due_date').notNull(),
    paymentMethod: text('payment_method').notNull().default('PIX'), // 'PIX'
    billingChannel: text('billing_channel').notNull().default('direct'), // 'direct'
    asaasPaymentId: text('asaas_payment_id'),
    asaasCustomerId: text('asaas_customer_id'),
    barcode: text('barcode'),
    digitableLine: text('digitable_line'),
    bankSlipUrl: text('bank_slip_url'),
    invoiceUrl: text('invoice_url'),
    pixQrCodeBase64: text('pix_qr_code_base64'),
    pixCopyPaste: text('pix_copy_paste'),
    status: text('status').notNull().default('pending'), // 'pending' | 'received' | 'confirmed' | 'overdue' | 'cancelled' | 'refunded' | 'failed'
    paidAt: timestamp('paid_at'),
    paidAmountCents: bigint('paid_amount_cents', { mode: 'number' }).notNull().default(0),
    splitBreakdownJson: jsonb('split_breakdown_json').$type<ChargeSplitBreakdown | null>(),
    lastError: text('last_error'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('charges_agency_idx').on(table.agencyId),
    index('charges_asaas_payment_idx').on(table.asaasPaymentId),
    uniqueIndex('charges_contract_month_uidx')
      .on(table.agencyId, table.contractId, table.referenceMonth)
      .where(
        sql`${table.contractId} is not null and ${table.referenceMonth} is not null and ${table.status} <> 'cancelled'`,
      ),
  ],
);

export const financialTransactions = pgTable(
  'financial_transactions',
  {
    id: serial('id').primaryKey(),
    agencyId: integer('agency_id')
      .references(() => agencies.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(), // 'receivable' | 'payable'
    categoryId: integer('category_id').references(() => financialCategories.id, {
      onDelete: 'set null',
    }),
    description: text('description').notNull(),
    contractId: integer('contract_id').references(() => contracts.id, { onDelete: 'set null' }),
    propertyId: integer('property_id').references(() => properties.id, { onDelete: 'set null' }),
    personId: integer('person_id').references(() => people.id, { onDelete: 'set null' }),
    chargeId: integer('charge_id').references(() => charges.id, { onDelete: 'set null' }),
    referenceMonth: text('reference_month'),
    paymentMethod: text('payment_method'),
    dueDate: text('due_date').notNull(),
    paidAt: timestamp('paid_at'),
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull().default(0),
    paidAmountCents: bigint('paid_amount_cents', { mode: 'number' }).notNull().default(0),
    status: text('status').notNull().default('pending'), // 'pending' | 'paid' | 'overdue' | 'cancelled'
    receivingAccountInfo: text('receiving_account_info'),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('financial_transactions_agency_idx').on(table.agencyId)],
);

export const commissions = pgTable(
  'commissions',
  {
    id: serial('id').primaryKey(),
    agencyId: integer('agency_id')
      .references(() => agencies.id, { onDelete: 'cascade' })
      .notNull(),
    contractId: integer('contract_id').references(() => contracts.id, { onDelete: 'set null' }),
    chargeId: integer('charge_id').references(() => charges.id, { onDelete: 'set null' }),
    transactionId: integer('transaction_id').references(() => financialTransactions.id, {
      onDelete: 'set null',
    }),
    recipientType: text('recipient_type').notNull(), // 'agency' | 'broker' | 'owner_payout'
    personId: integer('person_id').references(() => people.id, { onDelete: 'set null' }),
    referenceMonth: text('reference_month'),
    description: text('description').notNull(),
    grossAmountCents: bigint('gross_amount_cents', { mode: 'number' }).notNull().default(0),
    adminFeeCents: bigint('admin_fee_cents', { mode: 'number' }).notNull().default(0),
    netAmountCents: bigint('net_amount_cents', { mode: 'number' }).notNull().default(0),
    percentage: numeric('percentage', { precision: 5, scale: 2 }).notNull().default('0.00'),
    status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'paid' | 'cancelled'
    paidAt: timestamp('paid_at'),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('commissions_agency_idx').on(table.agencyId)],
);

export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: serial('id').primaryKey(),
    agencyId: integer('agency_id').references(() => agencies.id, { onDelete: 'set null' }),
    provider: text('provider').notNull().default('asaas'),
    externalEventId: text('external_event_id').notNull(),
    eventType: text('event_type').notNull(),
    asaasPaymentId: text('asaas_payment_id'),
    payloadJson: jsonb('payload_json'),
    status: text('status').notNull().default('processed'), // 'processed' | 'ignored' | 'rejected' | 'error'
    errorMessage: text('error_message'),
    processedAt: timestamp('processed_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('webhook_events_provider_ext_uidx').on(table.provider, table.externalEventId),
  ],
);

// 14. Auditoria de Ações (Segurança & LGPD)
export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  agencyId: integer('agency_id')
    .references(() => agencies.id, { onDelete: 'cascade' })
    .notNull(),
  actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id'),
  summary: text('summary').notNull(),
  beforeJson: jsonb('before_json'),
  afterJson: jsonb('after_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 15. Reajustes Anuais de Contrato (Fase 4)
export const contractReadjustments = pgTable(
  'contract_readjustments',
  {
    id: serial('id').primaryKey(),
    agencyId: integer('agency_id')
      .references(() => agencies.id, { onDelete: 'cascade' })
      .notNull(),
    contractId: integer('contract_id')
      .references(() => contracts.id, { onDelete: 'cascade' })
      .notNull(),
    indexName: text('index_name').notNull(), // 'IGPM' | 'IPCA' | 'INPC' | 'FIXED'
    percentage: numeric('percentage', { precision: 6, scale: 3 }).notNull(),
    previousRentCents: bigint('previous_rent_cents', { mode: 'number' }).notNull(),
    newRentCents: bigint('new_rent_cents', { mode: 'number' }).notNull(),
    notes: text('notes'),
    appliedByUserId: integer('applied_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    appliedAt: timestamp('applied_at').defaultNow().notNull(),
  },
  (table) => [index('contract_readjustments_agency_idx').on(table.agencyId)],
);

// 16. Central de Notificações In-App (Fase 4)
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    agencyId: integer('agency_id')
      .references(() => agencies.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(), // 'charge_due' | 'charge_overdue' | 'contract_expiring' | 'readjustment' | 'billing_auto' | 'payment_received'
    level: text('level').notNull().default('info'), // 'info' | 'warning' | 'danger' | 'success'
    title: text('title').notNull(),
    message: text('message').notNull(),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    dedupKey: text('dedup_key'),
    readAt: timestamp('read_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('notifications_agency_idx').on(table.agencyId),
    uniqueIndex('notifications_agency_dedup_uidx')
      .on(table.agencyId, table.dedupKey)
      .where(sql`${table.dedupKey} is not null`),
  ],
);

// 17. Configurações de Envio Automático (E-mail e WhatsApp + Comprovante na Baixa)
export const agencyNotificationSettings = pgTable('agency_notification_settings', {
  id: serial('id').primaryKey(),
  agencyId: integer('agency_id')
    .references(() => agencies.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  autoSendEmail: boolean('auto_send_email').notNull().default(false),
  autoSendWhatsapp: boolean('auto_send_whatsapp').notNull().default(false),
  sendOnGenerate: boolean('send_on_generate').notNull().default(true),
  sendReminderDaysBefore: integer('send_reminder_days_before').notNull().default(3),
  sendOverdueReminder: boolean('send_overdue_reminder').notNull().default(false),
  sendReceiptOnPaid: boolean('send_receipt_on_paid').notNull().default(true),
  emailSubjectTemplate: text('email_subject_template'),
  emailBodyTemplate: text('email_body_template'),
  whatsappMessageTemplate: text('whatsapp_message_template'),
  receiptEmailSubjectTemplate: text('receipt_email_subject_template'),
  receiptEmailBodyTemplate: text('receipt_email_body_template'),
  receiptWhatsappMessageTemplate: text('receipt_whatsapp_message_template'),
  smtpHost: text('smtp_host'),
  smtpPort: integer('smtp_port').notNull().default(587),
  smtpSecure: boolean('smtp_secure').notNull().default(false),
  smtpUser: text('smtp_user'),
  smtpPassEnc: text('smtp_pass_enc'),
  smtpFromName: text('smtp_from_name'),
  smtpFromEmail: text('smtp_from_email'),
  whatsappProvider: text('whatsapp_provider').notNull().default('none'), // 'none' | 'webhook' | 'evolution' | 'zapi'
  whatsappApiUrl: text('whatsapp_api_url'),
  whatsappApiTokenEnc: text('whatsapp_api_token_enc'),
  whatsappInstanceName: text('whatsapp_instance_name'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 18. Histórico de Envios de Cobranças e Comprovantes (E-mail / WhatsApp)
export const chargeDispatches = pgTable(
  'charge_dispatches',
  {
    id: serial('id').primaryKey(),
    agencyId: integer('agency_id')
      .references(() => agencies.id, { onDelete: 'cascade' })
      .notNull(),
    chargeId: integer('charge_id')
      .references(() => charges.id, { onDelete: 'cascade' })
      .notNull(),
    channel: text('channel').notNull(), // 'email' | 'whatsapp'
    triggerType: text('trigger_type').notNull(), // 'auto_monthly' | 'reminder' | 'overdue' | 'manual' | 'receipt' | 'receipt_manual'
    recipient: text('recipient').notNull(),
    status: text('status').notNull().default('sent'), // 'sent' | 'failed' | 'skipped'
    errorMessage: text('error_message'),
    sentAt: timestamp('sent_at').defaultNow().notNull(),
  },
  (table) => [
    index('charge_dispatches_agency_idx').on(table.agencyId),
    index('charge_dispatches_charge_idx').on(table.chargeId),
  ],
);

// Relações Drizzle
export const agenciesRelations = relations(agencies, ({ many }) => ({
  members: many(agencyMembers),
  people: many(people),
  properties: many(properties),
  contracts: many(contracts),
}));

export const agencyMembersRelations = relations(agencyMembers, ({ one }) => ({
  agency: one(agencies, { fields: [agencyMembers.agencyId], references: [agencies.id] }),
  user: one(users, { fields: [agencyMembers.userId], references: [users.id] }),
}));

export const peopleRelations = relations(people, ({ one, many }) => ({
  agency: one(agencies, { fields: [people.agencyId], references: [agencies.id] }),
  roles: many(personRoles),
  ownedProperties: many(properties, { relationName: 'propertyOwner' }),
}));

export const personRolesRelations = relations(personRoles, ({ one }) => ({
  person: one(people, { fields: [personRoles.personId], references: [people.id] }),
}));

export const propertiesRelations = relations(properties, ({ one, many }) => ({
  agency: one(agencies, { fields: [properties.agencyId], references: [agencies.id] }),
  owner: one(people, {
    fields: [properties.ownerPersonId],
    references: [people.id],
    relationName: 'propertyOwner',
  }),
  broker: one(people, {
    fields: [properties.brokerPersonId],
    references: [people.id],
  }),
  photos: many(propertyPhotos),
  history: many(propertyHistory),
}));

export const propertyPhotosRelations = relations(propertyPhotos, ({ one }) => ({
  property: one(properties, { fields: [propertyPhotos.propertyId], references: [properties.id] }),
}));

export const propertyHistoryRelations = relations(propertyHistory, ({ one }) => ({
  property: one(properties, { fields: [propertyHistory.propertyId], references: [properties.id] }),
  actor: one(users, { fields: [propertyHistory.actorUserId], references: [users.id] }),
}));
