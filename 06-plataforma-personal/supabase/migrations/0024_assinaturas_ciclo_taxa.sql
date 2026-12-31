-- Etapa 15, revisão rodada 2: a taxa de troca só vale no ciclo em que foi criada.
-- ciclo_valido_ate = assinaturas.valido_ate no momento em que a cobrança "troca" foi criada.
-- Novos status usados pelo webhook (sem restrição de valores na coluna): CANCELADA (taxa em aberto
-- cancelada na renovação) e PAGA_FORA_DO_CICLO (taxa paga depois da renovação: estorno manual, Task 16).
alter table public.cobrancas add column if not exists ciclo_valido_ate date;

comment on column public.cobrancas.ciclo_valido_ate is
  'Para tipo troca: valido_ate da assinatura quando a taxa foi criada. A taxa só aplica o plano se ainda for o valido_ate atual.';

create index if not exists cobrancas_fora_do_ciclo_idx
  on public.cobrancas (pago_em)
  where status = 'PAGA_FORA_DO_CICLO';
