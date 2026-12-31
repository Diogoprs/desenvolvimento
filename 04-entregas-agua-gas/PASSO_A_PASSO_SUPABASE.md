# Passo a passo: ligar o sistema ao banco de dados (Supabase)

São cerca de 20 minutos, uma vez só. Siga na ordem.
Os nomes dos botões podem mudar um pouco no site do Supabase; procure pelo nome parecido.

---

## Antes de começar
No sistema, vá em **🔧 Ajustes → ⬇️ Baixar cópia** e guarde o arquivo. É a sua garantia.

---

## Parte 1: criar o projeto (no site do Supabase)

1. Acesse **supabase.com** e clique em **Start your project**. Crie a conta (pode ser com o Google ou o GitHub).
2. Clique em **New project** e preencha:
   - **Name:** por exemplo `entregas-agua-gas`
   - **Database Password:** crie uma senha forte e **guarde**. Você não vai precisar dela no dia a dia, mas não a perca.
   - **Region:** **South America (São Paulo)**
   - Plano **Free**
3. Clique em **Create new project** e espere uns 2 minutos até ficar pronto.

## Parte 2: criar as tabelas (copiar e colar)

4. No menu da esquerda, clique em **SQL Editor** e depois em **New query**.
5. Abra o arquivo **`supabase/01_criar_banco.sql`** (está na pasta do sistema), copie **todo** o conteúdo e cole lá.
6. Clique em **Run**. Deve aparecer **"Success. No rows returned"**.

## Parte 3: segurança de cadastro

7. Vá em **Authentication → Sign In / Providers** (em algumas versões, **Authentication → Settings**).
8. **Desligue** a opção **"Allow new users to sign up"** e salve. Assim, só entra quem você cadastrar.

## Parte 4: criar os logins

> ⚠️ **Importante:** a **primeira pessoa que entrar no sistema** vira a **proprietária**. Por isso, crie o seu login e **entre você primeiro**, antes de qualquer funcionário.

9. Vá em **Authentication → Users → Add user → Create new user**.
10. Informe **o seu e-mail** e uma **senha**, marque **Auto Confirm User** e clique em **Create user**.

## Parte 5: ligar o sistema ao banco

11. No Supabase, vá em **Project Settings** (engrenagem) → **API Keys** (ou **Data API**). Copie:
    - a **Project URL**, que é parecida com `https://abcdefgh.supabase.co`;
    - a chave **anon public**, que começa com `eyJ...` (ou a **publishable**, que começa com `sb_publishable_...`).

    > ⛔ **Nunca** copie a chave **service_role** nem a **secret**. Ela dá acesso total ao banco. O sistema recusa essa chave se você colar por engano.

12. No sistema, vá em **⚙️ Configurações → ☁️ Banco de dados**, cole a URL e a chave e clique em **Conectar ao banco de dados**.
13. A página recarrega e pede **e-mail e senha**. Entre com o login criado no passo 10.
14. O sistema pergunta se quer **enviar os dados deste aparelho para o banco**. Clique em **OK**.
15. Pronto! No topo deve aparecer **☁️ Sincronizado**.

## Parte 6: instalar a função de usuários (feita pelo responsável técnico)

Com ela, o proprietário **cria os acessos e define senhas pelo próprio sistema**, sem usar o painel do Supabase. Ela fica em `supabase/functions/gerenciar-usuarios` e precisa do Supabase CLI:

```powershell
supabase functions deploy gerenciar-usuarios --use-api --remote=<referência-do-projeto>
```

## Parte 7: criar o acesso do funcionário (o proprietário faz, no sistema)

16. No sistema: **⚙️ Configurações → ☁️ Banco de dados → ➕ Criar acesso para uma pessoa**.
17. Informe o **usuário** (ex.: `carlos`), o **nome** (ex.: Carlos Silva), uma **senha inicial** e o tipo **Funcionário**, e clique em **Criar acesso**.
18. O sistema mostra o link, o usuário e a senha, para você passar à pessoa. Ela pode trocar a senha depois, tocando no próprio nome.
19. **Esqueceu a senha?** Na lista de pessoas, use **🔑 Nova senha**. **Saiu da empresa?** Use **Bloquear**.
20. O que o funcionário pode ver continua sendo marcado em **⚙️ Configurações → Proprietário e funcionário**.

## Parte 8: usar no celular do funcionário

Hoje o sistema é um arquivo no seu computador, e o celular do funcionário não consegue abrir esse arquivo. Para usar em outros aparelhos, o sistema precisa ser **publicado na internet**. Isso é gratuito, por exemplo com o **Netlify**.
**Peça para fazer esse passo junto.** Depois de publicado:
- o sistema ganha um endereço (ex.: `zedaagua.netlify.app`) que abre em qualquer celular ou computador;
- todos os aparelhos já entram conectados ao banco, só pedindo e-mail e senha.

---

## Como funciona no dia a dia

| No topo da tela | O que significa |
|---|---|
| ☁️ **Sincronizado** | Tudo salvo no banco |
| ⏳ **Salvando…** | Enviando uma alteração (leva cerca de 1 segundo) |
| 📴 **Sem internet · 2 pendentes** | Sem conexão. As alterações ficam guardadas no aparelho e são enviadas sozinhas quando a internet voltar |
| ⚠️ **Erro ao salvar** | Algo foi recusado pelo banco (ex.: falta de permissão). O sistema recarrega os dados do banco |

- O que um aparelho registra **aparece sozinho** nos outros, em poucos segundos.
- **Sair:** toque no seu nome, no canto superior direito.
- **Esqueceu a senha?** O proprietário define uma nova em **⚙️ Configurações → ☁️ Banco de dados → 🔑 Nova senha**, ao lado do nome da pessoa.
- **Funcionário saiu da empresa?** Em **⚙️ Configurações → ☁️ Banco de dados**, clique em **Bloquear** ao lado do nome dele.
- **Cópia de segurança:** o plano grátis **não faz backup automático**. Continue usando **🔧 Ajustes → ⬇️ Baixar cópia** toda semana.
- **Projeto pausado?** Se o sistema ficar cerca de 1 semana sem uso, o Supabase pausa o projeto. Entre no supabase.com e clique em **Restore project**.

## Se algo der errado
- **"Erro ao ler o banco… confira se o script foi rodado":** repita a Parte 2.
- **"Acesso ainda não liberado":** o proprietário precisa criar ou liberar o acesso dessa pessoa (Parte 7).
- **"A função gerenciar-usuarios não está instalada":** falta a Parte 6.
- **"E-mail ou senha incorretos":** confira no Supabase se o usuário existe e se está confirmado (passo 10).
- **Quer voltar a usar sem banco?** Em **⚙️ Configurações → ☁️ Banco de dados**, clique em **Desconectar este aparelho**. Nada é apagado do banco.
