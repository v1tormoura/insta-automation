/** Uma escolha entre poucas opções, em botões que quebram linha em vez de cortar o texto. */
export default function Fichas({ opcoes, valor, onChange, rotulo }) {
  return (
    <div className="fichas" role="group" aria-label={rotulo}>
      {opcoes.map(o => (
        <button key={o.id} type="button" aria-pressed={o.id === valor} onClick={() => onChange(o.id)}>{o.rotulo}</button>
      ))}
    </div>
  );
}
