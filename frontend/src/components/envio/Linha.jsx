/** Um ajuste: ícone e nome à esquerda, controle à direita e, se precisar, um detalhe embaixo. */
export default function Linha({ icone: Icone, titulo, sub, children, detalhe }) {
  return (
    <div className="ajuste">
      <span className="ajuste__ico"><Icone size={15} aria-hidden="true" /></span>
      <div className="ajuste__nome">{titulo}{sub && <small>{sub}</small>}</div>
      <div className="ajuste__controle">{children}</div>
      {detalhe && <div className="ajuste__detalhe">{detalhe}</div>}
    </div>
  );
}
