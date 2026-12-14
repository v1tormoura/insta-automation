/**
 * A marca GhostReels: o fantasma com o play e o nome "Ghost" + "Reels" (este
 * em lilás) — o mesmo desenho do repositório ghostreels (apps/web/app/brand.tsx).
 *
 * Desenhada em código, não em imagem: fica nítida em qualquer tamanho e o
 * "Reels" troca de tom no tema claro (ver .gr-marca no index.css).
 *
 *   <MarcaGhostReels tamanho={32} />           ícone + nome
 *   <MarcaGhostReels tamanho={28} soIcone />   só o ícone
 */
export default function MarcaGhostReels({ tamanho = 32, soIcone = false, className = '', style }) {
  return (
    <span className={`gr-marca ${className}`.trim()} style={{ gap: Math.round(tamanho * 0.26), ...style }}>
      <img src="/ghostreels.svg" alt={soIcone ? 'GhostReels' : ''} width={tamanho} height={tamanho} className="gr-marca__icone" />
      {!soIcone && (
        <span className="gr-marca__nome" style={{ fontSize: Math.round(tamanho * 0.62) }}>
          Ghost<span className="gr-marca__reels">Reels</span>
        </span>
      )}
    </span>
  );
}
