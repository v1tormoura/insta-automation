import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '../../design/components';
import { DISTRIBUICOES, contasDeCadaMidia, semearPersonalizada } from '../../services/planoDeEnvio';

const PAGINA = 30;
const PARTIDAS = ['todas', 'rodizio', 'blocos'].map(id => DISTRIBUICOES.find(d => d.id === id));

/** "Eu escolho": as contas de cada mídia, uma a uma. */
export default function EditorDeDistribuicao({ itens, contas, personalizadas, onChange }) {
  const [pagina, setPagina] = useState(0);
  const ids = contas.map(c => String(c.id));
  const resolvidas = contasDeCadaMidia(itens, ids, 'personalizada', personalizadas);
  const paginas = Math.max(1, Math.ceil(itens.length / PAGINA));
  const atual = Math.min(pagina, paginas - 1);

  const alternar = (i, id) => {
    const l = resolvidas[i];
    onChange({ ...personalizadas, [itens[i].key]: l.includes(id) ? l.filter(x => x !== id) : [...l, id] });
  };
  const alternarEmTodas = id => {
    const tirar = resolvidas.every(l => l.includes(id));
    onChange(Object.fromEntries(itens.map((it, i) => {
      const sem = resolvidas[i].filter(x => x !== id);
      return [it.key, tirar ? sem : [...sem, id]];
    })));
  };

  return (
    <div className="editor-dist" data-testid="distribuicao-personalizada">
      <div className="editor-dist__linha">
        <span>Começar de</span>
        {PARTIDAS.map(d => <button key={d.id} type="button" onClick={() => onChange(semearPersonalizada(itens, ids, d.id))}>{d.rotulo}</button>)}
      </div>
      <div className="editor-dist__linha">
        <span>Em todas as mídias</span>
        {contas.map(c => {
          const quantas = resolvidas.filter(l => l.includes(String(c.id))).length;
          return (
            <button key={c.id} type="button" aria-pressed={quantas === itens.length} title="Pôr ou tirar esta conta de todas as mídias"
              onClick={() => alternarEmTodas(String(c.id))}>@{c.username} <strong>{quantas}</strong></button>
          );
        })}
      </div>
      <ul>
        {itens.slice(atual * PAGINA, (atual + 1) * PAGINA).map((it, j) => {
          const i = atual * PAGINA + j;
          return (
            <li key={it.key} data-sem-conta={!resolvidas[i].length || undefined}>
              <span className="editor-dist__midia"><b>{i + 1}</b><span className="mf-trunc" title={it.rotulo}>{it.rotulo}</span></span>
              <div className="editor-dist__linha">
                {contas.map(c => (
                  <button key={c.id} type="button" aria-pressed={resolvidas[i].includes(String(c.id))}
                    aria-label={`Mídia ${i + 1} em @${c.username}`} onClick={() => alternar(i, String(c.id))}>@{c.username}</button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      {paginas > 1 && (
        <div className="editor-dist__paginas">
          <Button variant="ghost" size="sm" icon disabled={!atual} onClick={() => setPagina(atual - 1)} aria-label="Página anterior"><ChevronLeft size={14} /></Button>
          {atual + 1} de {paginas}
          <Button variant="ghost" size="sm" icon disabled={atual === paginas - 1} onClick={() => setPagina(atual + 1)} aria-label="Próxima página"><ChevronRight size={14} /></Button>
        </div>
      )}
    </div>
  );
}
