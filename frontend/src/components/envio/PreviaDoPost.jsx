import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, CircleDashed, Film, Heart, Image as Imagem, MessageCircle, MoreHorizontal, Play, Send } from 'lucide-react';
import { Avatar, Select } from '../../design/components';
import { FRACAO_LOGO } from '../../services/variacoes';
import { urlDoAvatar } from '../../utils/avatar';

/* Onde o servidor desenha o logo: espelha `partesDoLogo` em backend/src/services/marcaDagua.js. */
const MARGEM = { lado: '4.5%', topo: `${(150 / 1920) * 100}%`, base: `${(270 / 1920) * 100}%` };
const lugarDoLogo = ({ canto, tamanho, opacidade }) => ({
  width: `${FRACAO_LOGO[tamanho] * 100}%`, opacity: opacidade / 100,
  [canto.endsWith('esq') ? 'left' : 'right']: MARGEM.lado,
  [canto.startsWith('sup') ? 'top' : 'bottom']: canto.startsWith('sup') ? MARGEM.topo : MARGEM.base,
});

const VAZIO = { reel: Film, post: Imagem, story: CircleDashed };

/** O endereço de um arquivo do aparelho, só enquanto ele está na tela. */
function useEndereco(item) {
  const [local, setLocal] = useState(null);
  const arquivo = item?.arquivo;
  useEffect(() => {
    if (!arquivo) { setLocal(null); return undefined; }
    const url = URL.createObjectURL(arquivo);
    setLocal({ arquivo, url });
    return () => URL.revokeObjectURL(url);
  }, [arquivo]);
  return arquivo ? (local?.arquivo === arquivo ? local.url : null) : item?.src;
}

function Midia({ item, capa }) {
  const src = useEndereco(item);
  const [tocando, setTocando] = useState(false);
  const [falhou, setFalhou] = useState(null);

  if (item.video) {
    /* A miniatura da biblioteca já vem cortada em 9:16: ali quem mostra o
       enquadramento de verdade é o primeiro quadro do próprio vídeo. */
    const parado = capa || (item.arquivo ? item.miniatura : null);
    const quadro = !parado && !item.arquivo && src && falhou !== src;
    return (
      <>
        {tocando && src
          ? <video src={src} poster={parado || undefined} autoPlay loop playsInline controls data-tocando="" onError={() => setTocando(false)} />
          : quadro ? <video src={`${src}#t=0.1`} preload="metadata" muted playsInline onError={() => setFalhou(src)} />
            : parado && falhou !== parado ? <img src={parado} alt="" onError={() => setFalhou(parado)} data-capa={capa ? '' : undefined} /> : <Film size={28} aria-hidden="true" />}
        {!tocando && <button type="button" className="previa__tocar" onClick={() => setTocando(true)} aria-label="Tocar o vídeo"><Play size={18} fill="currentColor" /></button>}
      </>
    );
  }
  return src && falhou !== src ? <img src={src} alt="" onError={() => setFalhou(src)} /> : <Imagem size={28} aria-hidden="true" />;
}

/**
 * Como o post vai aparecer: a mídia inteira (o servidor completa com preto em
 * vez de cortar), o logo no lugar em que ele é desenhado e a legenda da conta.
 */
export default function PreviaDoPost({ itens, atual, onAtual, postType, contas, legendaDe, sorteada, capaDe, logo }) {
  const [contaId, setContaId] = useState('');
  const [aberta, setAberta] = useState(false);
  const indice = Math.max(0, itens.findIndex(it => it.key === atual));
  const item = itens[indice];
  const conta = contas.find(c => String(c.id) === contaId) || contas[0];
  const formato = postType === 'story' ? 'story' : item ? (item.video ? 'reel' : 'post') : postType;
  const Icone = VAZIO[formato] || Film;
  const legenda = formato === 'story' ? '' : legendaDe(conta || {});
  const andar = passo => onAtual(itens[(indice + passo + itens.length) % itens.length].key);

  const quem = <span className="previa__quem"><Avatar src={urlDoAvatar(conta?.avatar)} name={conta?.username || '?'} size="sm" /><b className="mf-trunc">{conta?.username || 'suaconta'}</b></span>;
  const texto = formato !== 'story' && (
    <button type="button" className="previa__legenda" data-aberta={aberta || undefined} onClick={() => setAberta(a => !a)} title={aberta ? 'Recolher' : 'Ver a legenda inteira'}>
      {legenda ? <span>{legenda}</span> : <em>Sem legenda</em>}
      {sorteada && legenda && <small>Exemplo: cada post sorteia uma</small>}
    </button>
  );
  const acoes = <><Heart size={17} /><MessageCircle size={17} /><Send size={17} />{formato === 'reel' && <MoreHorizontal size={17} />}</>;

  return (
    <div className="previa">
      <div className="previa__palco">
        <div className="previa__tela" data-formato={formato}>
          {formato === 'post' && <div className="previa__topo">{quem}</div>}
          <div className="previa__midia">
            {item ? <Midia key={item.key} item={item} capa={item.video && formato === 'reel' ? capaDe(conta) : null} /> : <span className="previa__vazia"><Icone size={26} aria-hidden="true" />A prévia aparece aqui</span>}
            {item && logo && <img className="previa__logo" src={logo.url} alt="" style={lugarDoLogo(logo)} />}
          </div>
          {formato === 'story' && <><span className="previa__barra" />{quem}</>}
          {formato === 'reel' && <><span className="previa__acoes" aria-hidden="true">{acoes}</span><div className="previa__rodape">{quem}{texto}</div></>}
          {formato === 'post' && <div className="previa__embaixo"><span className="previa__acoes" aria-hidden="true">{acoes}</span>{texto}</div>}
        </div>
        {itens.length > 1 && (
          <>
            <button type="button" className="previa__seta" data-lado="esq" onClick={() => andar(-1)} aria-label="Mídia anterior"><ChevronLeft size={18} /></button>
            <button type="button" className="previa__seta" data-lado="dir" onClick={() => andar(1)} aria-label="Próxima mídia"><ChevronRight size={18} /></button>
          </>
        )}
      </div>
      {(itens.length > 1 || contas.length > 1) && (
        <div className="previa__pe">
          {itens.length > 1 && <span>{indice + 1} de {itens.length}</span>}
          {contas.length > 1 && (
            <Select value={String(conta.id)} onValueChange={setContaId} aria-label="Ver a prévia como"
              options={contas.map(c => ({ value: String(c.id), label: `@${c.username}` }))} />
          )}
        </div>
      )}
    </div>
  );
}
