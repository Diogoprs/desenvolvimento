# Combinação de vagas e candidatos

Compara uma vaga com vários perfis e devolve os que mais combinam, **com o motivo de cada um**.

```js
combinar(vaga, candidatos);
// [{ id: 1, motivos: ['nível', 'contrato', 'local de trabalho'], palavras: ['pyspark'], pontos: 6 }]
```

## Regras

1. Área e tipo de contrato são obrigatórios.
2. Depois, precisa haver nível ou palavra-chave em comum.
3. Os pontos servem só para ordenar: nível 3, local 2, prazo 1 e até 5 pelas palavras-chave.

## Decisões

- **Resultado explicado:** quem lê vê os motivos e decide. O código não descarta ninguém por conta própria.
- **Palavras inteiras:** "C" não combina com "C#", e acentos e maiúsculas não atrapalham.
- **Sem dados pessoais:** nome, idade e gênero não entram na comparação.
