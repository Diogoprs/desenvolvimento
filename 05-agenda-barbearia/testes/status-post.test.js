(() => {
  teste('textosPost usa texto editado', () => {
    const f = fx(); const cfg = f.db.config();
    cfg.posts.desistencia = { titulo: 'VAGA!', texto: 'Às {hora} com {cabeleireiro}' }; f.db.salvarConfig(cfg);
    const t = textosPost(f.db, 'desistencia', { hora: '10:00', cabeleireiro: 'Rafael' });
    igual(t.titulo, 'VAGA!'); igual(t.linhas, ['Às 10:00 com Rafael']);
    igual(textosPost(f.db, 'agenda_aberta', {}).titulo, POSTS_PADRAO.agenda_aberta.titulo);
  });
  teste('todos os tipos de post existem', () => {
    ['agenda_aberta', 'agenda_fechada', 'vaga_disponivel', 'desistencia', 'aviso'].forEach(k => verdade(POSTS_PADRAO[k], k));
  });
  teste('quebra de linha não passa de 900px', () => {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = 'bold 64px Arial';
    const linhas = quebrarLinhas(ctx, 'Surgiu uma vaga amanhã às dez horas com o Rafael Souza, corre que é por ordem de chegada e acaba rápido', 900);
    verdade(linhas.length > 1);
    linhas.forEach(l => verdade(ctx.measureText(l).width <= 900, l));
  });
  teste('gerarPost devolve PNG 1080x1920', async () => {
    const f = fx();
    const blob = await gerarPost(f.db, 'desistencia', { data: '02/12', hora: '10:00', cabeleireiro: 'Rafael Souza' });
    igual(blob.type, 'image/png');
    const img = new Image();
    await new Promise((ok, erro) => { img.onload = ok; img.onerror = erro; img.src = URL.createObjectURL(blob); });
    igual([img.width, img.height], [1080, 1920]);
  });
})();
