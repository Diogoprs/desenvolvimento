// Gera exemplo.svg com dados fictícios. Uso: node exemplo.mjs
import { writeFileSync } from 'node:fs';
import { codigoPix } from './pix.mjs';
import { qrSvg } from './qrcode.mjs';

const pix = codigoPix({ chave: 'pix@exemplo.test', nome: 'Loja Exemplo', cidade: 'São Paulo', valor: 25, identificador: 'PEDIDO001' });
writeFileSync(new URL('exemplo.svg', import.meta.url), qrSvg(pix));
console.log(pix);
