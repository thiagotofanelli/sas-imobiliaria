# ImobCore ERP — Plataforma SaaS de Gestão Imobiliária e Financeira

Arquitetura completa, estrutura relacional de banco de dados PostgreSQL e planejamento técnico em etapas para o desenvolvimento de um ERP imobiliário multiempresa de alto padrão, com módulo financeiro integrado à API do Asaas e motor próprio de cobranças recorrentes.

---

## Revisão e Decisões Confirmadas

> [!IMPORTANT]
> Decisões arquiteturais alinhadas antes do início da codificação. A aprovação deste plano libera o provisionamento do Cloud SQL PostgreSQL e a execução imediata da **Fase 1**.

- **Stack de Infraestrutura**: React, Vite, Express no backend único e **Cloud SQL PostgreSQL** gerenciado com Drizzle ORM e Firebase Authentication (Google Sign-In).
- **Identidade Visual e Tema**: Alternância nativa entre **modo claro corporativo** e **modo escuro sofisticado**, mantendo a barra lateral em azul-marinho profundo e acentos em azul corporativo.
- **Integração Financeira (Asaas)**: Estrutura pronta no backend para credenciais configuráveis posteriormente pela tela de **Configurações** da imobiliária (armazenadas de forma cifrada no servidor, com suporte a Sandbox e Produção).
- **Estratégia de Entrega**: Arquitetura e modelo de dados projetados para os **20 módulos**, com implementação incremental iniciando pela **Fase 1** completa e funcional antes de avançar para a Fase 2.

---

## 1. Visão Geral e Conceito Central

- **O que entrega**: Plataforma administrativa interna (back-office) para operação completa de imobiliárias — integrando em uma mesma base de dados imóveis, cadastro único de pessoas, contratos, negociações, processos internos, documentos, agenda e um motor financeiro com emissão automática de boletos bancários e cobranças Pix.
- **Público-alvo**: Gestores de imobiliárias, diretores financeiros, corretores, assistentes administrativos e o administrador global da plataforma SaaS.
- **Diferencial Central**: Acoplamento real entre **Contratos de Locação**, **Recorrência Agendada** e **API Asaas v3**, eliminando lançamentos manuais mensais e atualizando contas a receber, repasses a proprietários, multas e inadimplência mediante confirmação oficial via webhooks autenticados.

---

## 2. Experiência do Usuário e Design System

### Diretriz Estética (SaaS Corporativo Premium)
- **Atmosfera**: Sobriedade executiva inspirada em ERPs financeiros modernos — superfícies planas com bordas sutis de `1px`, contraste controlado, zero poluição visual, sem gradientes chamativos e sem "cartões dentro de cartões".
- **Paleta e Sistema Claro/Escuro (60-30-10)**:
  - **Modo Claro**: Canvas em cinza frio suave (`#F8FAFC`), superfícies estruturais em branco (`#FFFFFF`), bordas `#E2E8F0`, sidebar em azul-marinho profundo (`#0B1528`), texto principal `#0F172A` e acento primário azul (`#2563EB`).
  - **Modo Escuro**: Canvas em azul-ardósia profundo (`#090E1A`), superfícies em `#111827`, bordas `#1F2937`, texto `#F1F5F9` com compensação óptica e acento azul luminoso (`#3B82F6`).
  - **Semântica Financeira**: Verde (`#16A34A`) para recebimentos e contratos ativos, Âmbar (`#D97706`) para vencimentos próximos e pendências, Carmesim (`#DC2626`) para inadimplência e alertas críticos — sempre acompanhados de rótulo textual explícito.
- **Tipografia e Disciplina Numérica**:
  - Títulos e navegação em **Plus Jakarta Sans**; corpo e tabelas densas em **DM Sans**; valores monetários, datas, códigos de contrato, CPF/CNPJ e linhas digitáveis em **JetBrains Mono** com `tabular-nums` para alinhamento vertical perfeito.
- **Layout Estrutural**:
  - **Sidebar Lateral Retrátil (`256px`)** agrupada por domínio (Visão Geral, Carteira & Pessoas, Comercial & Operação, Financeiro & Cobranças, Gestão & Sistema) com busca rápida e seletor de tema claro/escuro.
  - **Barra Superior Enxuta**: Trilha de navegação (breadcrumb) à esquerda, seletor de período/imobiliária e no máximo 1–2 botões de ação primária à direita.
  - **Tabelas de Alta Densidade**: Linhas de `40px`, ordenação por coluna, filtros combinados, pesquisa instantânea, paginação real no servidor e painéis laterais (drawers) ou fichas completas sem perder o contexto.
  - **Estados Completos**: Esqueletos estruturais no carregamento, estados vazios orientados à ação ("Cadastrar primeiro imóvel"), notificações toast discretas e micro-interações abaixo de `200ms`.

---

## 3. Decisões de Produto e Trade-offs Técnicos

1. **Banco Relacional Gerenciado (Cloud SQL PostgreSQL + Drizzle ORM)**
   - *Escolha*: PostgreSQL no Cloud SQL com schema tipado em Drizzle ORM.
   - *Por quê*: Transações financeiras, conciliação bancária, unicidade de cobranças por contrato/competência e isolamento multiempresa exigem integridade referencial estrita (chaves estrangeiras, constraints compostas e bloqueio otimista/transacional).
   - *Alternativa descartada*: Armazenamento NoSQL ou local no navegador, que não garantem consistência ACID nem atomicidade contra cobranças duplicadas.

2. **Isolamento Multiempresa em Camada Única de Autorização**
   - *Escolha*: Coluna `agency_id` obrigatória em todas as tabelas de negócio, injetada exclusivamente no servidor após verificação do token Firebase Auth e validação de vínculo/perfil do usuário na tabela de membros.
   - *Por quê*: Garante que nenhuma imobiliária acesse registros de outra, mesmo diante de manipulação de parâmetros na requisição HTTP, e permite que o painel do administrador do SaaS gerencie assinaturas sem exposição irrestrita de documentos privados das imobiliárias.

3. **Cofre de Credenciais Asaas no Servidor**
   - *Escolha*: Chaves de API do Asaas e tokens de webhook configuráveis na tela de Configurações da imobiliária, cifrados em repouso no backend (AES-256-GCM) e nunca devolvidos em texto claro ao frontend (exibindo apenas ambiente ativo e final mascarado da chave).
   - *Por quê*: Atende simultaneamente à comercialização multiempresa (cada imobiliária com sua própria conta Asaas) e às regras estritas de segurança contra vazamento de credenciais no cliente.

4. **Recorrência Controlada pelo Próprio Sistema + Idempotência**
   - *Escolha*: Motor de agendamento próprio no servidor com tabela de execuções (`billing_schedules` + chave única `(contract_id, reference_month)` na tabela de cobranças), aliado à distinção explícita entre **Pix Convencional** (QR Code mensal pagável) e **Pix Automático** (mediante autorização prévia do pagador quando habilitado na conta Asaas).
   - *Por quê*: Evita dependência de navegador aberto, impede emissão dupla no mesmo mês e registra falhas para retentativa segura.

---

## 4. Arquitetura Técnica e Estrutura do Banco de Dados

### Arquitetura do Sistema

```text
┌───────────────────────────────────────────────────────────────────────────┐
│                         CAMADA DE APRESENTAÇÃO (SPA)                      │
│  React + TypeScript + Tailwind CSS (Claro/Escuro) + Gráficos Interativos  │
│  ┌─────────────┐  ┌──────────────┐  ┌───────────────┐  ┌───────────────┐  │
│  │ AuthContext │  │ Tenant/RBAC  │  │ 20 Módulos UI │  │ Toast/Modais  │  │
│  └──────┬──────┘  └──────┬───────┘  └───────┬───────┘  └───────────────┘  │
└─────────┼────────────────┼──────────────────┼─────────────────────────────┘
          │ Firebase ID Token (Bearer)        │ HTTPS JSON / Multipart
┌─────────▼────────────────▼──────────────────▼─────────────────────────────┐
│                    CAMADA DE API E SERVIÇOS (Node / Express)              │
│  ┌──────────────────┐  ┌──────────────────┐  ┌─────────────────────────┐  │
│  │ Middleware Auth  │  │ Middleware RBAC  │  │ Validação & Auditoria   │  │
│  │ (Firebase Admin) │  │ & Tenant Guard   │  │ (LGPD + Logs de Ação)   │  │
│  └────────┬─────────┘  └────────┬─────────┘  └────────────┬────────────┘  │
│           │                     │                         │               │
│  ┌────────▼─────────────────────▼─────────────────────────▼────────────┐  │
│  │   Domínios: Imóveis · Pessoas · Contratos · Processos · Documentos  │  │
│  │   Financeiro · Motor de Recorrência (Cron) · Notificações · SaaS    │  │
│  └────────┬───────────────────────────────────────────────┬────────────┘  │
└───────────┼───────────────────────────────────────────────┼───────────────┘
            │ Drizzle ORM (Pool pg)                         │ HTTPS (Backend)
┌───────────▼───────────────────────────┐   ┌───────────────▼───────────────┐
│     Cloud SQL PostgreSQL (ACID)       │   │     Integrações Externas      │
│  · Isolamento por agency_id           │   │  · Asaas API v3 (Boletos/Pix) │
│  · Constraints únicas de idempotência │   │  · Webhooks Asaas (Validados) │
│  · Auditoria e Soft Delete / LGPD     │   │  · E-mail / WhatsApp (Fase 4) │
└───────────────────────────────────────┘   └───────────────────────────────┘
```

### Salvaguardas de Segurança e LGPD Integradas
- **Segredos restritos ao servidor**: Chaves do Asaas, segredos de webhook e credenciais de banco permanecem exclusivamente no backend (variáveis de ambiente e cofre cifrado no servidor), nunca trafegando para o navegador.
- **Consultas parametrizadas e autenticação obrigatória**: Todas as rotas protegidas validam o token JWT do Firebase no servidor, aplicam autorização por perfil (RBAC) e utilizam consultas tipadas via Drizzle ORM para eliminar injeção SQL e acesso entre empresas.
- **Integridade de webhooks e conformidade LGPD**: Confirmações de pagamento só atualizam o financeiro após validação de token do webhook e controle de idempotência de eventos, enquanto ações sensíveis geram trilha imutável na tabela de auditoria.

---

### Estrutura Completa do Banco de Dados (PostgreSQL)

```text
[plans] 1──N [saas_subscriptions] N──1 [agencies] 1──N [agency_members] N──1 [users]
                                            │
         ┌──────────────┬───────────────────┼───────────────────┬────────────────┐
         ▼              ▼                   ▼                   ▼                ▼
    [people]      [properties]         [contracts]        [processes]      [documents]
  (multi-papel)   (fotos/histórico)  (locação/venda)    (kanban/etapas)  (anexos/validade)
         │              │                   │
         └──────┬───────┴─────────┬─────────┘
                ▼                 ▼
         [negotiations]    [billing_recurrences]
                                  │ (1:N idempotente por competência)
                                  ▼
           [financial_transactions] ◄──► [charges] (Asaas Boleto/Pix + Split)
                                            ▲
                                            │ (eventos validados)
                                    [webhook_events]
```

#### Tabelas por Domínio (Todas com `id`, `agency_id` quando multiempresa, `created_at`, `updated_at`)

1. **Núcleo SaaS, Multiempresa e Autenticação**
   - `plans`: `id`, `code` (`basic`, `pro`, `enterprise`), `name`, `monthly_price_cents`, `max_users`, `max_properties`, `features_json`, `is_active`.
   - `agencies`: `id`, `name`, `legal_name`, `cnpj`, `email`, `phone`, `logo_url`, `primary_color`, `status` (`active`, `suspended`, `cancelled`), `asaas_env` (`sandbox`, `production`), `asaas_api_key_enc`, `asaas_webhook_token_enc`, `asaas_wallet_id`.
   - `saas_subscriptions`: `id`, `agency_id`, `plan_id`, `status` (`trial`, `active`, `past_due`, `cancelled`), `current_period_start`, `current_period_end`, `amount_cents`, `external_subscription_id`.
   - `users`: `id`, `uid` (Firebase UID único), `email`, `full_name`, `avatar_url`, `is_saas_admin`.
   - `agency_members`: `id`, `agency_id`, `user_id`, `role` (`admin`, `manager`, `broker`, `financial`, `assistant`, `viewer`), `permissions_json`, `is_active`, `person_id` (vínculo opcional com cadastro de corretor/funcionário).
   - `audit_logs`: `id`, `agency_id`, `actor_user_id`, `action`, `entity_type`, `entity_id`, `before_json`, `after_json`, `ip_address`, `created_at`.

2. **Pessoas e Imóveis (Fase 1)**
   - `people`: `id`, `agency_id`, `full_name`, `document_number` (CPF/CNPJ único por `agency_id`), `person_type` (`PF`, `PJ`), `birth_date`, `phone`, `whatsapp`, `email`, `address_json`, `marital_status`, `profession`, `internal_notes`, `asaas_customer_id`, `lgpd_anonymized_at`.
   - `person_roles`: `id`, `agency_id`, `person_id`, `role_type` (`owner`, `tenant`, `buyer`, `seller`, `guarantor`, `broker`, `employee`, `provider`) — permite múltiplos papéis sem duplicar CPF/CNPJ.
   - `properties`: `id`, `agency_id`, `internal_code` (único por agência), `property_type`, `purpose` (`sale`, `rent`, `both`), `status` (`available`, `negotiating`, `reserved`, `rented`, `sold`, `inactive`), `zip_code`, `street`, `number`, `complement`, `neighborhood`, `city`, `state`, `total_area`, `built_area`, `bedrooms`, `bathrooms`, `parking_spaces`, `description`, `sale_price_cents`, `rent_price_cents`, `condo_fee_cents`, `iptu_cents`, `owner_person_id`, `broker_member_id`, `archived_at`.
   - `property_photos`: `id`, `agency_id`, `property_id`, `url`, `caption`, `sort_order`, `is_cover`.
   - `property_history`: `id`, `agency_id`, `property_id`, `actor_user_id`, `event_type`, `description`, `changes_json`, `created_at`.

3. **Contratos, Negociações, Processos e Documentos (Fase 2)**
   - `negotiations`: `id`, `agency_id`, `code`, `property_id`, `client_person_id`, `broker_member_id`, `type` (`rent`, `sale`), `stage` (`lead`, `visit`, `proposal`, `analysis`, `approved`, `lost`, `closed`), `proposed_value_cents`, `notes`, `expected_close_date`.
   - `contracts`: `id`, `agency_id`, `code` (único por agência), `type` (`rent`, `sale`), `status` (`draft`, `awaiting_docs`, `awaiting_signature`, `active`, `suspended`, `ended`, `cancelled`), `property_id`, `owner_person_id`, `client_person_id`, `guarantor_person_id`, `broker_member_id`, `start_date`, `end_date`, `negotiated_value_cents`, `monthly_rent_cents`, `due_day`, `condo_fee_cents`, `iptu_cents`, `late_fee_percent`, `daily_interest_percent`, `readjustment_index` (`IGPM`, `IPCA`, `INPC`, `FIXED`), `readjustment_base_month`, `agency_commission_percent`, `broker_commission_percent`, `notes`.
   - `contract_readjustments`: `id`, `agency_id`, `contract_id`, `applied_at`, `index_name`, `percentage`, `previous_rent_cents`, `new_rent_cents`, `applied_by_user_id`.
   - `processes`: `id`, `agency_id`, `process_number`, `type`, `title`, `person_id`, `property_id`, `contract_id`, `assignee_member_id`, `opened_at`, `due_date`, `stage`, `status` (`open`, `in_progress`, `blocked`, `completed`, `cancelled`), `priority` (`low`, `medium`, `high`, `urgent`), `checklist_json`.
   - `process_comments`: `id`, `agency_id`, `process_id`, `author_user_id`, `comment`, `created_at`.
   - `documents`: `id`, `agency_id`, `title`, `category` (`rg_cnh`, `cpf`, `address_proof`, `income_proof`, `deed`, `registry`, `contract`, `proxy`, `inspection`, `other`), `file_name`, `mime_type`, `file_size`, `storage_key`, `expires_at`, `access_level`, `person_id`, `property_id`, `contract_id`, `process_id`, `uploaded_by_user_id`.

4. **Financeiro, Cobranças Asaas, Recorrência e Agenda (Fases 3 e 4)**
   - `financial_categories`: `id`, `agency_id`, `name`, `kind` (`income`, `expense`), `is_system`.
   - `billing_recurrences`: `id`, `agency_id`, `contract_id` (único), `enabled`, `monthly_amount_cents`, `due_day`, `days_before_due`, `payment_method` (`BOLETO`, `PIX`, `PIX_AUTOMATIC`), `fine_percent`, `interest_percent`, `recipient_person_id`, `frequency` (`MONTHLY`), `start_date`, `end_date`, `status` (`active`, `paused`, `finished`), `last_generated_month`, `last_error`.
   - `charges`: `id`, `agency_id`, `contract_id`, `recurrence_id`, `payer_person_id`, `property_id`, `reference_month` (`YYYY-MM`, com constraint única `(contract_id, reference_month)`), `amount_cents`, `issue_date`, `due_date`, `payment_method` (`BOLETO`, `PIX`, `PIX_AUTOMATIC`), `asaas_payment_id`, `barcode`, `digitable_line`, `pix_qr_code_base64`, `pix_copy_paste`, `payment_link`, `status` (`pending`, `received`, `overdue`, `cancelled`, `refunded`, `processing`, `failed`), `paid_at`, `split_breakdown_json`.
   - `financial_transactions`: `id`, `agency_id`, `type` (`receivable`, `payable`), `category_id`, `description`, `contract_id`, `property_id`, `person_id`, `charge_id`, `due_date`, `paid_at`, `amount_cents`, `paid_amount_cents`, `status` (`pending`, `paid`, `overdue`, `cancelled`), `notes`.
   - `commissions`: `id`, `agency_id`, `contract_id`, `transaction_id`, `recipient_type` (`agency`, `broker`, `owner_payout`), `person_id`, `gross_amount_cents`, `admin_fee_cents`, `net_amount_cents`, `status` (`pending`, `paid`).
   - `webhook_events`: `id`, `provider` (`asaas`), `external_event_id` (único), `event_type`, `payload_json`, `processed_at`, `status`.
   - `appointments`: `id`, `agency_id`, `title`, `type` (`visit`, `signing`, `inspection`, `meeting`, `deadline`), `starts_at`, `ends_at`, `property_id`, `person_id`, `assignee_member_id`, `status`, `notes`.
   - `notifications`: `id`, `agency_id`, `user_id`, `type`, `title`, `message`, `entity_type`, `entity_id`, `read_at`, `channel` (`in_app`, `email`, `whatsapp`), `created_at`.

---

## 5. Planejamento Técnico por Fases

### Fase 1 — Núcleo Visual, Autenticação, Multiempresa, Dashboard, Pessoas e Imóveis *(Execução Imediata após Aprovação)*
- Provisionamento do Cloud SQL PostgreSQL, configuração de Drizzle ORM, criação das tabelas da Fase 1 e seed inicial dos planos SaaS (`Básico`, `Profissional`, `Empresarial`) e categorias financeiras padrão.
- Fluxo de autenticação via Firebase Auth (Google Sign-In), onboarding de criação/seleção de imobiliária (tenant) com isolamento no backend e controle inicial de membros/perfis.
- Shell visual completo do ERP com sidebar azul-marinho, barra superior com breadcrumb, alternância claro/escuro e navegação preparada para os 20 módulos.
- **Módulo de Pessoas**: Cadastro unificado com validação de CPF/CNPJ anti-duplicidade, múltiplos papéis (Proprietários, Inquilinos, Compradores, Corretores, Funcionários, Fiadores, Prestadores), filtros por categoria e **Ficha Individual da Pessoa** com abas de relacionamentos.
- **Módulo de Imóveis**: Cadastro completo, códigos internos únicos, valores (venda, aluguel, condomínio, IPTU), galeria de fotos, status operacionais, histórico de alterações, arquivamento/exclusão e **Página Individual do Imóvel**.
- **Dashboard Principal**: Indicadores e gráficos alimentados exclusivamente por consultas reais ao PostgreSQL, com filtros por período e visão de atividades recentes.

### Fase 2 — Contratos, Negociações, Processos Administrativos e Documentos
- Funil comercial de negociações com conversão direta em contrato.
- Gestão completa de contratos de locação e venda, alertas de vencimento/reajuste e histórico.
- Processos administrativos com visualização dupla (**Tabela** e **Kanban**), checklists, prazos e responsáveis.
- Repositório digital de documentos com controle de acesso, categorias, datas de validade e vinculação cruzada.

### Fase 3 — Financeiro Completo e Integração Real Asaas (Boletos e Pix)
- Contas a receber, contas a pagar, comissões, fluxo de caixa e conciliação com exportação CSV/Excel/PDF.
- Cofre cifrado de credenciais Asaas por imobiliária na tela de Configurações.
- Integração real com API Asaas v3 (`/v3/customers`, `/v3/payments`, `identificationField`, `pixQrCode`), cálculo de divisão de recebimentos (taxa administrativa, repasse líquido ao proprietário e comissão do corretor) e endpoint seguro de **Webhooks Asaas** com idempotência por evento.

### Fase 4 — Recorrência Mensal Automática, Reajustes, Agenda, Notificações e Relatórios
- Motor agendado no servidor para verificação diária de contratos ativos, emissão automática de boletos/Pix com proteção por `(contract_id, reference_month)`, fila de retentativa e suporte estruturado a Pix Automático.
- Reajuste anual de aluguel (IGP-M, IPCA, INPC ou percentual fixo) com histórico e atualização das próximas parcelas.
- Central de notificações (in-app e ganchos para e-mail/WhatsApp), Agenda operacional e Relatórios gerenciais.

### Fase 5 — Painel do Administrador SaaS, Planos, Permissões Avançadas, Auditoria e LGPD
- Console administrativo SaaS isolado para gestão de imobiliárias, assinaturas, MRR, planos configuráveis, suspensão/reativação e acesso de suporte auditado.
- Matriz granular de permissões por perfil, trilha completa de auditoria e fluxos de anonimização/exportação LGPD.
