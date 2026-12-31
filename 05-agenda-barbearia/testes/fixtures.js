/* Ajudantes dos testes: um banco semeado em memória e atalhos para achar serviços. */
function fx() {
  const db = criarDb(memStorage(), 't');
  semear(db);
  const cfg = db.config();
  const cab = db.lista('cabeleireiros')[0];
  const sv = nome => db.lista('servicos').find(s => s.nome === nome);
  return { db, cfg, cab, sv };
}
