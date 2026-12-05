export type MemberRole = 'admin' | 'manager' | 'broker' | 'financial' | 'assistant' | 'viewer';

export type PersonRoleType =
  | 'owner'
  | 'tenant'
  | 'buyer'
  | 'seller'
  | 'guarantor'
  | 'broker'
  | 'employee'
  | 'provider';

export type PropertyPurpose = 'sale' | 'rent' | 'both';

export type PropertyStatus =
  | 'available'
  | 'negotiating'
  | 'reserved'
  | 'rented'
  | 'sold'
  | 'inactive';

export type ModuleKey =
  | 'dashboard'
  | 'properties'
  | 'people'
  | 'owners'
  | 'tenants'
  | 'buyers'
  | 'brokers'
  | 'employees'
  | 'negotiations'
  | 'contracts'
  | 'processes'
  | 'documents'
  | 'financial'
  | 'charges'
  | 'receivables'
  | 'commissions'
  | 'reports'
  | 'settings'
  | 'superadmin';

export interface PlanRecord {
  id: number;
  code: string;
  name: string;
  description: string;
  monthlyPriceCents: number;
  maxUsers: number;
  maxProperties: number;
  featuresJson: string[];
}

export interface ReceivingAccountInfo {
  pixKeyType: string | null;
  pixKey: string | null;
  bankName: string | null;
  bankBranch: string | null;
  bankAccount: string | null;
  bankAccountType: string | null;
  accountHolder: string | null;
  accountDocument: string | null;
}

export interface AgencySummary {
  id: number;
  name: string;
  legalName: string | null;
  cnpj: string | null;
  email: string | null;
  phone: string | null;
  creci: string | null;
  city: string | null;
  state: string | null;
  primaryColor: string;
  status: string;
  role: MemberRole;
  permissions?: Record<string, boolean>;
  receivingAccount?: ReceivingAccountInfo;
}

export interface ErpUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  isSaasAdmin: boolean;
  hasPassword?: boolean;
}

export interface TeamMemberRecord {
  memberId: number;
  userId: number;
  fullName: string;
  email: string;
  role: MemberRole;
  permissionsJson: Record<string, boolean>;
  isActive: boolean;
  hasPassword: boolean;
  createdAt: string;
}

export interface PersonRecord {
  id: number;
  agencyId: number;
  fullName: string;
  documentNumber: string | null;
  personType: 'PF' | 'PJ';
  birthDate: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  zipCode: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  maritalStatus: string | null;
  profession: string | null;
  internalNotes: string | null;
  roles: PersonRoleType[];
  createdAt: string;
  updatedAt: string;
}

export interface PropertyPhotoRecord {
  id?: number;
  url: string;
  caption?: string | null;
  sortOrder?: number;
  isCover?: boolean;
}

export interface PropertyRecord {
  id: number;
  agencyId: number;
  internalCode: string;
  title: string;
  propertyType: string;
  purpose: PropertyPurpose;
  status: PropertyStatus;
  zipCode: string | null;
  street: string;
  number: string | null;
  complement: string | null;
  neighborhood: string;
  city: string;
  state: string;
  totalArea: string | null;
  builtArea: string | null;
  bedrooms: number;
  bathrooms: number;
  parkingSpaces: number;
  description: string | null;
  salePriceCents: number;
  rentPriceCents: number;
  condoFeeCents: number;
  iptuCents: number;
  ownerPersonId: number | null;
  brokerPersonId: number | null;
  ownerName?: string | null;
  brokerName?: string | null;
  coverPhotoUrl?: string | null;
  photoCount?: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type NegotiationStage =
  | 'lead'
  | 'visit'
  | 'proposal'
  | 'analysis'
  | 'approved'
  | 'closed'
  | 'lost';

export interface NegotiationRecord {
  id: number;
  agencyId: number;
  code: string;
  propertyId: number;
  clientPersonId: number;
  brokerPersonId: number | null;
  type: 'rent' | 'sale';
  stage: NegotiationStage;
  proposedValueCents: number;
  expectedCloseDate: string | null;
  convertedContractId: number | null;
  notes: string | null;
  propertyCode?: string | null;
  propertyTitle?: string | null;
  propertyLocation?: string | null;
  clientName?: string | null;
  clientPhone?: string | null;
  brokerName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ContractStatus =
  | 'draft'
  | 'awaiting_docs'
  | 'awaiting_signature'
  | 'active'
  | 'suspended'
  | 'ended'
  | 'cancelled';

export interface ContractAlert {
  code: string;
  level: 'warning' | 'danger' | 'info';
  message: string;
}

export interface ContractRecord {
  id: number;
  agencyId: number;
  code: string;
  type: 'rent' | 'sale';
  status: ContractStatus;
  propertyId: number;
  ownerPersonId: number | null;
  clientPersonId: number;
  guarantorPersonId: number | null;
  brokerPersonId: number | null;
  startDate: string;
  endDate: string | null;
  negotiatedValueCents: number;
  monthlyRentCents: number;
  dueDay: number;
  condoFeeCents: number;
  iptuCents: number;
  lateFeePercent: string;
  dailyInterestPercent: string;
  readjustmentIndex: string;
  readjustmentConditions: string | null;
  readjustmentBaseMonth: string | null;
  agencyCommissionPercent: string;
  brokerCommissionPercent: string;
  autoGenerateBilling: boolean;
  billingDaysBeforeDue: number;
  billingPaymentMethod: 'PIX';
  notes: string | null;
  propertyCode?: string | null;
  propertyTitle?: string | null;
  ownerName?: string | null;
  clientName?: string | null;
  guarantorName?: string | null;
  brokerName?: string | null;
  alerts?: ContractAlert[];
  createdAt: string;
  updatedAt: string;
}

export interface ProcessStageRecord {
  id: number;
  code: string;
  name: string;
  sortOrder: number;
  isSystem: boolean;
}

export interface ProcessChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface ProcessRecord {
  id: number;
  agencyId: number;
  processNumber: string;
  type: string;
  title: string;
  personId: number | null;
  propertyId: number | null;
  contractId: number | null;
  assigneePersonId: number | null;
  openedAt: string;
  dueDate: string | null;
  stageCode: string;
  status: 'open' | 'in_progress' | 'blocked' | 'completed' | 'cancelled';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  checklistJson: ProcessChecklistItem[];
  notes: string | null;
  personName?: string | null;
  assigneeName?: string | null;
  propertyCode?: string | null;
  propertyTitle?: string | null;
  contractCode?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentRecord {
  id: number;
  agencyId: number;
  title: string;
  category: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  expiresAt: string | null;
  accessLevel: 'all' | 'staff_only' | 'managers_only' | 'financial_only';
  personId: number | null;
  propertyId: number | null;
  contractId: number | null;
  processId: number | null;
  notes: string | null;
  uploadedByName?: string | null;
  personName?: string | null;
  propertyCode?: string | null;
  contractCode?: string | null;
  processNumber?: string | null;
  isExpired?: boolean;
  isExpiringSoon?: boolean;
  createdAt: string;
}

export interface FinancialCategoryRecord {
  id: number;
  agencyId: number;
  name: string;
  kind: 'income' | 'expense';
  isSystem: boolean;
}

export interface FinancialTransactionRecord {
  id: number;
  agencyId: number;
  type: 'receivable' | 'payable';
  categoryId: number | null;
  description: string;
  contractId: number | null;
  propertyId: number | null;
  personId: number | null;
  chargeId: number | null;
  referenceMonth: string | null;
  paymentMethod: string | null;
  dueDate: string;
  paidAt: string | null;
  amountCents: number;
  paidAmountCents: number;
  status: 'pending' | 'paid' | 'overdue' | 'cancelled';
  effectiveStatus: 'pending' | 'paid' | 'overdue' | 'cancelled';
  receivingAccountInfo?: string | null;
  notes: string | null;
  categoryName?: string | null;
  propertyCode?: string | null;
  propertyTitle?: string | null;
  personName?: string | null;
  contractCode?: string | null;
  chargeStatus?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FinancialTransactionDetails {
  agency: {
    id: number;
    name: string;
    legalName: string | null;
    cnpj: string | null;
    creci: string | null;
    email: string | null;
    phone: string | null;
    city: string | null;
    state: string | null;
    primaryColor: string;
    receivingAccount?: ReceivingAccountInfo;
  };
  transaction: FinancialTransactionRecord;
  person: {
    id: number;
    fullName: string;
    documentNumber: string | null;
    personType: 'PF' | 'PJ';
    phone: string | null;
    whatsapp: string | null;
    email: string | null;
    zipCode: string | null;
    street: string | null;
    number: string | null;
    complement: string | null;
    neighborhood: string | null;
    city: string | null;
    state: string | null;
  } | null;
  property: {
    id: number;
    internalCode: string;
    title: string;
    propertyType: string;
    purpose: string;
    zipCode: string | null;
    street: string;
    number: string | null;
    complement: string | null;
    neighborhood: string;
    city: string;
    state: string;
    ownerName: string | null;
  } | null;
  contract: {
    id: number;
    code: string;
    type: string;
    status: string;
    startDate: string;
    endDate: string | null;
    dueDay: number;
    monthlyRentCents: number;
    negotiatedValueCents: number;
    condoFeeCents: number;
    iptuCents: number;
    agencyCommissionPercent: string;
    brokerCommissionPercent: string;
    ownerName: string | null;
    clientName: string | null;
    brokerName: string | null;
  } | null;
  charge: ChargeRecord | null;
  commissions: CommissionRecord[];
}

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

export interface ChargeRecord {
  id: number;
  agencyId: number;
  contractId: number | null;
  payerPersonId: number;
  propertyId: number | null;
  ownerPersonId: number | null;
  referenceMonth: string | null;
  description: string;
  amountCents: number;
  finePercent: string;
  interestPercent: string;
  issueDate: string;
  dueDate: string;
  paymentMethod: 'PIX';
  billingChannel?: 'direct';
  invoiceUrl: string | null;
  pixQrCodeBase64: string | null;
  pixCopyPaste: string | null;
  status: string;
  effectiveStatus?: string;
  paidAt: string | null;
  paidAmountCents: number;
  splitBreakdownJson: ChargeSplitBreakdown | null;
  lastError: string | null;
  payerName?: string | null;
  payerDocument?: string | null;
  payerEmail?: string | null;
  payerPhone?: string | null;
  payerWhatsapp?: string | null;
  ownerName?: string | null;
  propertyCode?: string | null;
  propertyTitle?: string | null;
  contractCode?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationSettingsPayload {
  autoSendWhatsapp: boolean;
  sendOnGenerate: boolean;
  sendReminderDaysBefore: number;
  sendOverdueReminder: boolean;
  sendReceiptOnPaid: boolean;
  whatsappMessageTemplate: string;
  receiptWhatsappMessageTemplate: string;
  whatsappProvider: 'none' | 'webhook' | 'evolution' | 'zapi';
  whatsappApiUrl: string;
  whatsappApiTokenConfigured: boolean;
  whatsappInstanceName: string;
  updatedAt?: string | null;
}

export interface ChargeDispatchLogRecord {
  id: number;
  chargeId: number;
  channel: 'whatsapp';
  triggerType: 'auto_monthly' | 'reminder' | 'overdue' | 'manual' | 'receipt' | 'receipt_manual';
  recipient: string;
  status: 'sent' | 'failed' | 'skipped';
  errorMessage: string | null;
  sentAt: string;
  chargeDescription: string | null;
}

export interface CommissionRecord {
  id: number;
  agencyId: number;
  contractId: number | null;
  chargeId: number | null;
  transactionId: number | null;
  recipientType: 'agency' | 'broker' | 'owner_payout';
  personId: number | null;
  referenceMonth: string | null;
  description: string;
  grossAmountCents: number;
  adminFeeCents: number;
  netAmountCents: number;
  percentage: string;
  status: 'pending' | 'approved' | 'paid' | 'cancelled';
  paidAt: string | null;
  notes: string | null;
  personName?: string | null;
  contractCode?: string | null;
  createdAt: string;
}

export interface ContractReadjustmentRecord {
  id: number;
  agencyId: number;
  contractId: number;
  indexName: 'IGPM' | 'IPCA' | 'INPC' | 'FIXED';
  percentage: string;
  previousRentCents: number;
  newRentCents: number;
  notes: string | null;
  appliedByName?: string | null;
  appliedAt: string;
}

export interface NotificationRecord {
  id: number;
  agencyId: number;
  userId: number | null;
  type: string;
  level: 'info' | 'warning' | 'danger' | 'success';
  title: string;
  message: string;
  entityType: string | null;
  entityId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface ReadyChargeContractItem {
  id: number;
  code: string;
  type: 'rent' | 'sale';
  status: string;
  dueDay: number;
  dueDate: string;
  billingPaymentMethod: 'PIX';
  autoGenerateBilling: boolean;
  totalCents: number;
  propertyCode: string | null;
  propertyTitle: string | null;
  clientName: string | null;
  clientDocument: string | null;
}

export interface ReportsOverviewPayload {
  fromDate: string;
  toDate: string;
  dre: {
    receivedCents: number;
    pendingReceivableCents: number;
    overdueReceivableCents: number;
    paidExpensesCents: number;
    pendingPayableCents: number;
    overduePayableCents: number;
    netResultCents: number;
    delinquencyRate: number;
  };
  byOwner: {
    ownerId: number | null;
    ownerName: string;
    propertiesCount: number;
    grossReceivedCents: number;
    adminFeeCents: number;
    payoutPaidCents: number;
    payoutPendingCents: number;
  }[];
  delinquency: {
    id: number;
    source: 'charge' | 'transaction';
    description: string;
    clientName: string;
    propertyCode: string | null;
    contractCode: string | null;
    dueDate: string;
    daysOverdue: number;
    amountCents: number;
  }[];
  brokerPerformance: {
    brokerId: number;
    brokerName: string;
    propertiesCount: number;
    negotiationsCount: number;
    contractsCount: number;
    commissionTotalCents: number;
  }[];
}

export interface DashboardPayload {
  period: string;
  currentMonth: string;
  kpis: {
    totalProperties: number;
    availableProperties: number;
    rentedProperties: number;
    soldProperties: number;
    negotiatingProperties: number;
    activeContracts: number;
    expiringContracts: number;
    totalPeople: number;
    ongoingNegotiations: number;
    expectedRentThisMonthCents: number;
    receivedCents: number;
    pendingCents: number;
    overdueCents: number;
    expensesCents: number;
    financialResultCents: number;
  };
  roleBreakdown: {
    owners: number;
    tenants: number;
    buyers: number;
    brokers: number;
    employees: number;
  };
  monthlySeries: {
    month: string;
    label: string;
    revenueCents: number;
    expenseCents: number;
    rentalsCount: number;
    salesCount: number;
    delinquencyRate: number;
  }[];
  brokerPerformance: {
    id: number;
    name: string;
    assignedProperties: number;
    activeNegotiations: number;
    closedContracts: number;
  }[];
  alerts: {
    id: string;
    level: 'warning' | 'danger' | 'info';
    title: string;
    detail: string;
  }[];
  recentActivity: {
    id: number;
    action: string;
    entityType: string;
    summary: string;
    createdAt: string;
    actorName: string | null;
  }[];
}
