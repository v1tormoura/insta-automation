/** Uma configuração: ícone e nome à esquerda, controle à direita (embaixo, em cartão estreito). */
export default function Linha({ icone: Icone, titulo, sub, children }) {
  return (
    <div className="envio-linha">
      <div className="envio-linha__rotulo">
        <Icone size={15} aria-hidden="true" />
        <div>{titulo}{sub && <small>{sub}</small>}</div>
      </div>
      <div className="envio-linha__controle">{children}</div>
    </div>
  );
}
