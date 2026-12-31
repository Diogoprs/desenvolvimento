-- 0048_arrependimento_troca.sql
-- Desistir de uma troca de plano paga desfaz SÓ a troca (decisão de 2026-12-12, revisão da Task 16e):
-- a taxa de troca é estornada, o plano e o preço de antes voltam, valido_ate (o mês já pago) e a
-- renovação automática continuam. Desistir da contratação (arrependimento_desde, 0046) segue igual.
--
-- * assinaturas.troca_arrependimento_desde: dia em que a taxa de troca foi paga (prazo de 7 dias).
-- * assinaturas.troca_plano_anterior / troca_preco_anterior: plano e preço de antes da troca,
--   guardados pelo webhook quando a troca é aplicada.
-- * assinaturas.troca_cobranca: id (Asaas) da taxa de troca, que é a cobrança estornada.
-- O servidor limpa as quatro colunas ao desfazer a troca, ao desistir da contratação e numa contratação
-- nova. Só colunas novas em assinaturas: a RLS e a barreira de conta encerrada (0043) já valem para ela.

alter table public.assinaturas
  add column if not exists troca_arrependimento_desde date,
  add column if not exists troca_plano_anterior text,
  add column if not exists troca_preco_anterior numeric(10, 2) check (troca_preco_anterior is null or troca_preco_anterior >= 0),
  add column if not exists troca_cobranca text;

comment on column public.assinaturas.troca_arrependimento_desde is
  'Início do prazo de 7 dias para desistir da troca de plano paga (desfaz só a troca).';
comment on column public.assinaturas.troca_plano_anterior is 'Plano de antes da troca paga (volta se o personal desistir da troca).';
comment on column public.assinaturas.troca_preco_anterior is 'Preço contratado de antes da troca paga (volta se o personal desistir da troca).';
comment on column public.assinaturas.troca_cobranca is 'Id da taxa de troca paga (estornada se o personal desistir da troca).';
