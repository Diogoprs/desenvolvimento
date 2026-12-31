/* Os testes usam datas fixas de dezembro de 2026. Este relógio começa em 30/11/2026 e continua andando. */
function fixarRelogio(janela) {
  const Real = janela.Date, inicio = Real.now(), base = new Real(2026, 10, 30, 8, 0).getTime();
  janela.Date = class extends Real {
    constructor(...a) { if (a.length) super(...a); else super(janela.Date.now()); }
    static now() { return base + Real.now() - inicio; }
  };
}
