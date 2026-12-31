/** "Cancelamentos livres: N de 3 neste mês" (N = quantos ainda restam). Depois deles, cancelar conta como alteração. */
export default function ContadorCancelamentos({ usados, livres }: { usados: number; livres: number }) {
  const restam = Math.max(0, livres - usados);
  return (
    <div data-testid="contador-cancelamentos">
      <p className="font-medium">
        Cancelamentos livres: {restam} de {livres} neste mês
      </p>
      {restam === 0 && <p className="text-sm text-zinc-600">Os próximos cancelamentos deste mês contam como alteração de agenda.</p>}
    </div>
  );
}
