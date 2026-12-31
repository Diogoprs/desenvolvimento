# Entregas de água e gás

Sistema web para revendas de água e gás: do pedido do cliente à entrega, com estoque e faturamento.

![Tela do dia, com pedidos e entregas](telas/10-hoje.png)

## O que faz

- Cadastro de clientes e previsão da próxima compra, pela média ou pelo número de pessoas na casa
- Página de pedidos para o cliente final, sem login
- Mensagens prontas de WhatsApp e rota do dia no Google Maps
- Estoque de água, gás e outros produtos, com inventário e notas de entrada
- Vendas, fiado, faturamento, custo e lucro
- Acesso separado para proprietário e funcionários
- Funciona sem internet e sincroniza com o banco quando a conexão volta

## Tecnologias

HTML, CSS e JavaScript sem framework. PostgreSQL no Supabase é opcional, com regras de acesso por linha (RLS) e uma Edge Function para gerenciar usuários.

## Como experimentar

1. Abra `index.html` no Chrome ou no Edge. Não precisa instalar nada.
2. Entre como proprietário e use **Ajustes → Carregar exemplo** para preencher com dados fictícios.

Para usar em mais de um aparelho, siga o [passo a passo do Supabase](PASSO_A_PASSO_SUPABASE.md). As chaves são informadas na tela e não ficam no código.

| Arquivo | Conteúdo |
|---|---|
| `index.html` | Telas e regras do sistema |
| `supabase/` | Criação do banco, consultas úteis e função de usuários |
| `vendor/` | Biblioteca do Supabase em versão fixa, para abrir sem internet |
