# Contador de visitas sem cookies

Mostra quantas pessoas chegaram ao site, por qual página e de onde vieram, sem identificar ninguém. O banco guarda apenas totais por dia, página e origem.

| Arquivo | Função |
|---|---|
| `visitas.mjs` | Regras: reconhece a origem, separa entrada de navegação e ignora robôs |
| `visitas.sql` | Tabela e função no PostgreSQL (Supabase), com acesso só pelo servidor |

## Decisões

- **Sem cookie, IP ou identificação do aparelho.** Em troca, não dá para saber se a mesma pessoa voltou.
- **Soma no banco:** o `on conflict do update` evita perder contagem quando duas visitas chegam juntas.
- **Acesso fechado:** a tabela tem RLS ligado e nenhuma permissão para o navegador.
