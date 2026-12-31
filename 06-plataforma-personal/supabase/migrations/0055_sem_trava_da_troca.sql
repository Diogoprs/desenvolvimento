-- 0055_sem_trava_da_troca.sql
-- As regras da troca de plano serão refeitas numa tarefa própria (16l: subida sem taxa, descida com taxa
-- fixa). A trava e o plano de origem da taxa de troca, criados na 0054, saem antes de serem usados.
-- O resto da 0054 (pendencias_asaas, as RPCs e expurgos.pendencias_resolvidas) continua.
alter table public.assinaturas drop column if exists troca_reservada_em;
alter table public.cobrancas drop column if exists plano_origem;
