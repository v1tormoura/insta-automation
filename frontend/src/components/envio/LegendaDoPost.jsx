import { useRef } from 'react';
import { Dices } from 'lucide-react';
import Segmentado from '../Segmentado';
import { Button, Select, Switch } from '../../design/components';
import { LIMITE_DE_HASHTAGS, contarHashtags } from '../../services/conferenciaDoEnvio';

const LIMITE = 2200;
const INSERIR = [
  ['{username}', '@ da conta', 'Vira o @ de cada conta'],
  ['{nome}', 'Nome', 'Vira o nome de cada conta'],
  ['{data}', 'Data', 'Vira a data em que sair'],
  ['{hora}', 'Hora', 'Vira a hora em que sair'],
  ['{Bom dia|Oi|E aí}', 'Texto variado', 'Cada conta recebe uma das opções separadas por |'],
];

/** Escrever a legenda ou sortear uma da biblioteca para cada post. */
export default function LegendaDoPost({ texto, onTexto, completa, legendas, categorias, sorteio, onSorteio, noSorteio, sufixo, onSufixo, aoGerenciar }) {
  const caixa = useRef(null);
  const hashtags = contarHashtags(completa);
  const salva = legendas.find(l => l.text === texto)?.id || '';

  const inserir = trecho => {
    const el = caixa.current;
    const de = el?.selectionStart ?? texto.length, ate = el?.selectionEnd ?? texto.length;
    onTexto((texto.slice(0, de) + trecho + texto.slice(ate)).slice(0, LIMITE));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(de + trecho.length, de + trecho.length); });
  };
  const sortearUma = () => {
    const outras = legendas.filter(l => l.text !== texto);
    if (outras.length) onTexto(outras[Math.floor(Math.random() * outras.length)].text);
  };

  return (
    <div className="legenda-post">
      <Segmentado rotulo="De onde vem a legenda" valor={sorteio.ativa ? 'sortear' : 'escrever'}
        onChange={v => onSorteio({ ...sorteio, ativa: v === 'sortear' })}
        opcoes={[{ value: 'escrever', label: 'Escrever' }, { value: 'sortear', label: 'Sortear da biblioteca' }]} />

      {sorteio.ativa ? (
        <div className="legenda-post__sorteio">
          <span className="legenda-post__n"><strong>{noSorteio}</strong> {noSorteio === 1 ? 'legenda no sorteio' : 'legendas no sorteio'}</span>
          {categorias.length > 1 && (
            <Select value={sorteio.categoria || '_todas'} aria-label="Categoria das legendas sorteadas"
              onValueChange={v => onSorteio({ ...sorteio, categoria: v === '_todas' ? '' : v })}
              options={[{ value: '_todas', label: 'Todas as categorias' }, ...categorias.map(([nome, n]) => ({ value: nome, label: `${nome} (${n})` }))]} />
          )}
          <Button variant="ghost" size="sm" onClick={aoGerenciar}>{noSorteio ? 'Gerenciar' : 'Cadastrar legendas'}</Button>
        </div>
      ) : (
        <>
          <div className="legenda-post__caixa">
            <textarea ref={caixa} aria-label="Legenda" placeholder="Escreva a legenda…" rows={5} maxLength={LIMITE} value={texto} onChange={e => onTexto(e.target.value)} />
            <div className="legenda-post__pe">
              <div className="atalhos" role="group" aria-label="Inserir na legenda">
                {INSERIR.map(([trecho, rotulo, dica]) => <button key={trecho} type="button" title={dica} onClick={() => inserir(trecho)}>+ {rotulo}</button>)}
              </div>
              <span className="legenda-post__conta">
                <span data-testid="contador-hashtags" data-passou={hashtags > LIMITE_DE_HASHTAGS || undefined}>{hashtags}/{LIMITE_DE_HASHTAGS} #</span>
                <span>{texto.length}/{LIMITE}</span>
              </span>
            </div>
          </div>
          {legendas.length > 0 && (
            <div className="legenda-post__salvas">
              <Select value={salva} placeholder="Usar uma legenda salva" aria-label="Legenda salva" className="mf-select-trigger--cheio"
                options={legendas.map(l => ({ value: l.id, label: l.title }))}
                onValueChange={id => onTexto(legendas.find(l => l.id === id)?.text || '')} />
              <Button onClick={sortearUma} disabled={legendas.length < 2} title="Pegar uma legenda salva ao acaso"><Dices size={14} /> Uma ao acaso</Button>
              <Button variant="ghost" onClick={aoGerenciar}>Gerenciar</Button>
            </div>
          )}
        </>
      )}

      <div className="legenda-post__final">
        <label>
          <Switch size="sm" checked={sufixo.enabled} onChange={v => onSufixo({ enabled: v })} label="Final fixo" />
          <span>Final fixo <small>entra no fim de toda legenda</small></span>
        </label>
        {sufixo.enabled && <textarea aria-label="Texto do final fixo" rows={2} placeholder="🔗 Link na bio" value={sufixo.text} onChange={e => onSufixo({ text: e.target.value })} />}
      </div>
      {sorteio.ativa && !noSorteio && texto.trim() && <p className="envio-nota">Nenhuma legenda para sortear: sai o texto que você tinha escrito.</p>}
    </div>
  );
}
