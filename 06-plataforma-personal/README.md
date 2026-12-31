# Plataforma para personal trainers

Aplicação em que o personal cria sua página pública e organiza alunos, agenda e treinos, com planos pagos. Projeto em desenvolvimento: a área do aluno ainda não existe.

## O que faz

- Cadastro com verificação em duas etapas por e-mail e entrada com Google
- Página pública do personal, com fotos, serviços e treinos
- Painel com alunos, agenda e treinos
- Planos e cobranças integrados ao Asaas, em ambiente de testes
- Administração: conferência de registro profissional, planos e assinaturas
- Direitos do titular (LGPD): ver os dados, encerrar a conta e apagar depois do prazo

## Tecnologias

Next.js, React, TypeScript, Tailwind CSS, Zod e PostgreSQL no Supabase, com regras de acesso por linha (RLS). Testes com Vitest e Playwright.

## Como rodar

```bash
npm install
cp .env.example .env.local   # preencha com as chaves do seu projeto Supabase de testes
npm run dev
```

O banco é criado pelos arquivos de `supabase/migrations/`, na ordem dos números.

## Testes

| Comando | O que confere | Precisa de |
|---|---|---|
| `npm test` | Regras do sistema | Nada |
| `npm run lint` | Padrão do código | Nada |
| `npx next typegen && npm run typecheck` | Tipos | Nada |
| `npm run test:db` | Permissões e regras no banco | Projeto Supabase de testes |
| `npm run e2e` | Fluxos completos no navegador | Supabase de testes e Chrome |

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `src/app/` | Páginas, painel, administração e rotas de API |
| `src/lib/` | Regras de negócio, separadas das telas |
| `supabase/migrations/` | Tabelas, funções e permissões |
| `tests/` e `e2e/` | Testes de regras, de banco e de ponta a ponta |

Empresa, CNPJ e pessoas citados no código são fictícios.
