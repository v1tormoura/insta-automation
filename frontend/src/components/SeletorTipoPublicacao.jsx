import { CircleDashed, Film, Image as Imagem } from 'lucide-react';

const TIPOS = [
  { id: 'reel', titulo: 'Reel', desc: 'Vídeo de 3 s a 15 min', icone: Film },
  { id: 'post', titulo: 'Post', desc: 'Foto no feed', icone: Imagem },
  { id: 'story', titulo: 'Story', desc: 'Some em 24 horas', icone: CircleDashed },
];

/** O tipo decide o formato do arquivo, se existe capa e legenda e o caminho de publicação: é a primeira escolha da tela. */
export default function SeletorTipoPublicacao({ valor, onChange }) {
  return (
    <div className="tipos" role="radiogroup" aria-label="Tipo de publicação">
      {TIPOS.map(({ id, titulo, desc, icone: Icone }) => (
        <button key={id} type="button" role="radio" aria-checked={valor === id} onClick={() => onChange(id)}>
          <span className="tipos__ico"><Icone size={18} aria-hidden="true" /></span>
          <span className="tipos__txt"><strong>{titulo}</strong><small>{desc}</small></span>
        </button>
      ))}
    </div>
  );
}
