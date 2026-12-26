import { useEffect, useState } from 'react';

/**
 * Avatar — foto, ou as iniciais do nome quando não há uma. Existia copiado
 * (com o mesmo cálculo de iniciais, às vezes letra por letra diferente) em
 * mais de dez arquivos — usuários, contas, perfis, Smart Activity. Cada
 * cópia já acertava o essencial (`overflow: hidden` pro círculo nunca
 * mostrar uma foto retangular, `object-fit: cover`); o que faltava era UM
 * lugar para ajustar os três juntos, não dez.
 *
 * `src` ausente, vazio ou que falha ao carregar caem nas iniciais — uma foto
 * quebrada nunca deveria virar um círculo vazio. O estado de falha reseta
 * quando `src` muda: trocar de conta não deveria herdar o erro da anterior.
 *
 * Sem `mod`, a cor das iniciais HERDA o `--mf-mod` de quem está em volta
 * (o mesmo `--mf-mod` que `PageShell`/`CabecalhoDePagina` já definem a
 * partir do `accent` da página) — é assim que o avatar de usuário, por
 * exemplo, sai na cor da página onde está, sem cada tela repetir qual é.
 * Só passa `mod` quem precisa de uma cor fixa, independente do contexto.
 */
const TAMANHOS = { sm: 28, md: 40, lg: 56 };

function iniciaisDe(nome) {
  return String(nome || '?').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase();
}

export default function Avatar({ src, name, size = 'md', mod, className = '' }) {
  const [falhou, setFalhou] = useState(false);
  useEffect(() => setFalhou(false), [src]);
  const px = TAMANHOS[size] || TAMANHOS.md;
  return (
    <span className={`mf-avatar ${className}`.trim()} style={{
      ...(mod ? { '--mf-mod': `var(--mf-mod-${mod})` } : null),
      width: px, height: px, fontSize: px <= 28 ? 'var(--mf-t-nano)' : 'var(--mf-t-sm)',
    }}>
      {src && !falhou ? <img src={src} alt="" onError={() => setFalhou(true)} /> : iniciaisDe(name)}
    </span>
  );
}
