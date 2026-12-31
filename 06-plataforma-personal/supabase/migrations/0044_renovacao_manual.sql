-- 0044_renovacao_manual.sql
-- Renovação manual por padrão e automática opcional.
--
-- * assinaturas.renovacao_automatica: coluna gerada, verdadeira quando existe assinatura recorrente no
--   Asaas (asaas_subscription_id). Sem renovação automática não existe assinatura no Asaas, só cobranças
--   avulsas de 1 mês; então a coluna nunca fica fora de sincronia com o Asaas. Quem já tinha assinatura
--   fica com true; quem não tem (ou cancelou), false (o padrão).
-- * cobrancas.tipo ganha 'renovacao': a cobrança avulsa de 1 mês (renovação manual, inclusive a primeira
--   contratação sem renovação automática). externalReference no Asaas: renovacao:<personal_id>:<plano_id>.
-- * cobrancas.fatura_url: link da fatura do Asaas, para reaproveitar a cobrança de renovação em aberto.
-- * Uma cobrança de renovação em aberto (PENDENTE ou VENCIDA) por personal, garantida por índice único.
-- Nenhuma tabela nova: as barreiras de conta encerrada (0043) já cobrem assinaturas e cobrancas.

alter table public.assinaturas
  add column if not exists renovacao_automatica boolean
  generated always as (asaas_subscription_id is not null) stored;

comment on column public.assinaturas.renovacao_automatica is
  'Renovação automática (spec 6.16): true quando há assinatura recorrente no Asaas. Sem ela, o personal renova com cobrança avulsa de 1 mês.';

alter table public.cobrancas drop constraint if exists cobrancas_tipo_check;
alter table public.cobrancas add constraint cobrancas_tipo_check
  check (tipo in ('assinatura', 'troca', 'renovacao'));

alter table public.cobrancas add column if not exists fatura_url text;

create unique index if not exists cobrancas_renovacao_aberta_unq
  on public.cobrancas (personal_id)
  where tipo = 'renovacao' and status in ('PENDENTE', 'VENCIDA');
