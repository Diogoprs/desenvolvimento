# Agenda para barbearia

Agenda para a equipe e página para o cliente marcar o próprio horário. A barbearia, os nomes e os telefones são fictícios.

![Página do cliente](telas/cliente.png)

## O que faz

- Agendamento em etapas pelo cliente: serviço, profissional, dia e horário livre
- Horários calculados pela duração do serviço, expediente, almoço e bloqueios
- Sinal por Pix, com prazo para pagar e regra de desistência
- Fila de espera: quando alguém desiste, o sistema sugere quem encaixar
- Mensagens prontas de WhatsApp e imagem para divulgar vaga aberta
- Perfis para proprietário e profissionais, com PIN opcional

## Tecnologias

HTML, CSS e JavaScript sem framework, com os dados no próprio navegador. É uma demonstração: para o cliente marcar pelo celular dele, seria preciso ligar um banco de dados.

## Como experimentar

- Equipe: abra `index.html` e toque em **Rafael Souza**.
- Cliente: abra `index.html?agendar`.

## Testes

```bash
sh testar.sh
```

São 115 testes de regras e telas e um roteiro de ponta a ponta com 21 verificações, executados no Google Chrome.

A lógica fica separada das telas: `base`, `regras`, `agendamentos`, `fila` e `mensagens` não dependem da interface, que está nos arquivos `ui-*.js`.
