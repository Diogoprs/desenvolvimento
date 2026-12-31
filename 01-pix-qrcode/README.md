# Pix com QR code, sem dependências

Gera o Pix copia e cola e o QR code em SVG. Não usa biblioteca nem envia o valor para outro serviço.

```js
import { codigoPix } from './pix.mjs';
import { qrSvg } from './qrcode.mjs';

const pix = codigoPix({ chave: 'pix@exemplo.test', nome: 'Loja Exemplo', cidade: 'São Paulo', valor: 25, identificador: 'PEDIDO001' });
const svg = qrSvg(pix);
```

Para ver um exemplo com dados fictícios: `node exemplo.mjs`.

## Limites

- Gera a cobrança, mas **não confirma o pagamento**. A confirmação vem do extrato ou da API do banco.
- QR code nas versões 1 a 10, com correção M (até 213 bytes de texto).
- Antes de usar, teste com um valor pequeno no aplicativo do seu banco.
