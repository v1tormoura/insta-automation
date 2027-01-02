import { useState } from 'react';
import { AlertTriangle, Film, FolderOpen, Image as Imagem, Plus, UploadCloud, X } from 'lucide-react';
import { Button } from '../../design/components';
import { plural } from '../../utils/fila';

const relogio = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function Cartao({ item, n, motivo, naPrevia, onVer, onRemover }) {
  const [falhou, setFalhou] = useState(null);
  const Icone = item.video ? Film : Imagem;
  return (
    <li className="midia-envio" data-problema={motivo ? '' : undefined} data-na-previa={naPrevia || undefined}>
      <button type="button" className="midia-envio__ver" onClick={() => onVer(item.key)} title={motivo || item.rotulo} aria-label={`Ver a mídia ${n} na prévia: ${item.rotulo}`}>
        {item.miniatura && falhou !== item.miniatura
          ? <img src={item.miniatura} alt="" loading="lazy" onError={() => setFalhou(item.miniatura)} />
          : <Icone size={22} aria-hidden="true" />}
        <span className="midia-envio__pe"><b>{n}</b><span className="mf-trunc">{item.rotulo}</span></span>
      </button>
      {motivo ? <span className="midia-envio__selo" role="img" aria-label="O Instagram recusaria"><AlertTriangle size={13} aria-hidden="true" /></span>
        : item.duracao ? <span className="midia-envio__selo">{relogio(item.duracao)}</span> : null}
      <button type="button" className="midia-envio__tirar" onClick={() => onRemover(item.key)} aria-label={`Tirar a mídia ${n}`}><X size={12} strokeWidth={3} /></button>
    </li>
  );
}

/** As mídias do envio. Vazio, é a área de soltar; com mídias, vira a grade com um "+" no fim. */
export default function MidiasDoEnvio({ itens, motivos, naPrevia, doUpload, onArquivos, onEscolherArquivos, onAbrirBiblioteca, onVer, onRemover, onLimpar }) {
  const [porCima, setPorCima] = useState(false);
  const adicionar = doUpload ? onEscolherArquivos : onAbrirBiblioteca;
  const ruins = itens.filter(it => motivos[it.key]);

  const soltar = e => {
    e.preventDefault(); setPorCima(false);
    const arquivos = Array.from(e.dataTransfer.files).filter(f => /^(video|image)\//.test(f.type));
    if (arquivos.length) onArquivos(arquivos);
  };
  const alvo = {
    onDragOver: e => { e.preventDefault(); setPorCima(true); },
    onDragLeave: e => { if (!e.currentTarget.contains(e.relatedTarget)) setPorCima(false); },
    onDrop: soltar,
  };

  if (!itens.length) {
    return (
      <div className="soltar" data-por-cima={porCima || undefined} {...alvo}>
        <span className="soltar__ico">{doUpload ? <UploadCloud size={22} /> : <FolderOpen size={22} />}</span>
        <div>
          <strong>{doUpload ? 'Arraste seus vídeos e fotos' : 'Escolha da sua biblioteca'}</strong>
          <span>{doUpload ? 'MP4, MOV, JPG ou PNG, quantos quiser' : 'Mídias que você já enviou ou preparou'}</span>
        </div>
        <Button variant="primary" onClick={adicionar}>{doUpload ? 'Selecionar arquivos' : 'Abrir biblioteca'}</Button>
      </div>
    );
  }

  return (
    <div className="midias-envio" data-por-cima={porCima || undefined} {...alvo}>
      <div className="midias-envio__topo">
        <strong>{plural(itens.length, 'mídia', 'mídias')}</strong>
        {ruins.length > 0 && <Button variant="danger" size="sm" onClick={() => onLimpar(ruins.map(it => it.key))}>Tirar {plural(ruins.length, 'recusada', 'recusadas')}</Button>}
        {itens.length > 1 && <Button variant="ghost" size="sm" onClick={() => onLimpar()}>Tirar todas</Button>}
      </div>
      <ul>
        {itens.map((it, i) => (
          <Cartao key={it.key} item={it} n={i + 1} motivo={motivos[it.key]} naPrevia={it.key === naPrevia} onVer={onVer} onRemover={onRemover} />
        ))}
        <li><button type="button" className="midia-envio__mais" onClick={adicionar}><Plus size={18} aria-hidden="true" />Adicionar</button></li>
      </ul>
    </div>
  );
}
