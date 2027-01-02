import { useEffect, useState } from 'react';

/**
 * Miniatura e duração de um arquivo escolhido no computador ou no celular,
 * lidas aqui mesmo, antes de subir. Três por vez: abrir cem vídeos juntos
 * estourava o tempo de todos e a grade ficava só com ícones.
 */

const MAIOR_LADO = 480;
const AO_MESMO_TEMPO = 3;
const lidos = new WeakMap();
const fila = [];
let abertos = 0;

function desenhar(fonte, w, h) {
  try {
    const canvas = document.createElement('canvas');
    const escala = MAIOR_LADO / Math.max(w, h);
    canvas.width = Math.round(w * escala); canvas.height = Math.round(h * escala);
    canvas.getContext('2d').drawImage(fonte, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.75);
  } catch { return null; }
}

function lerImagem(url) {
  return new Promise(pronto => {
    const img = new Image();
    img.onload = () => pronto({ miniatura: desenhar(img, img.naturalWidth, img.naturalHeight), duracao: null });
    img.onerror = () => pronto({ miniatura: null, duracao: null });
    img.src = url;
  });
}

function lerVideo(url) {
  return new Promise(pronto => {
    const video = document.createElement('video');
    /* O Safari do iPhone só decodifica o vídeo que está na página (e não com
       `display: none`), e confere `muted`/`playsinline` como atributo. */
    for (const a of ['muted', 'playsinline', 'webkit-playsinline']) video.setAttribute(a, '');
    video.muted = true;
    video.preload = 'metadata';
    Object.assign(video.style, { position: 'fixed', left: '-9999px', top: '0', width: '1px', height: '1px', opacity: '0' });
    document.body.appendChild(video);
    let miniatura = null;
    const fim = () => {
      clearTimeout(prazo);
      const duracao = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null;
      video.onloadeddata = video.onseeked = video.onerror = null;
      video.removeAttribute('src');
      video.remove();
      pronto({ miniatura, duracao });
    };
    const prazo = setTimeout(fim, 6000);
    video.onloadeddata = () => { video.currentTime = Math.min(1, (video.duration || 0) * 0.05); };
    video.onseeked = () => { miniatura = desenhar(video, video.videoWidth, video.videoHeight); fim(); };
    video.onerror = fim;
    video.src = url;
    video.load();
  });
}

function andar() {
  while (abertos < AO_MESMO_TEMPO && fila.length) {
    const { arquivo, pronto } = fila.shift();
    abertos++;
    const url = URL.createObjectURL(arquivo);
    (arquivo.type?.startsWith('video/') ? lerVideo(url) : lerImagem(url)).then(r => {
      URL.revokeObjectURL(url);
      abertos--;
      pronto(r);
      andar();
    });
  }
}

/** @returns {Promise<{miniatura: string|null, duracao: number|null}>} */
function ler(arquivo) {
  if (!lidos.has(arquivo)) {
    lidos.set(arquivo, new Promise(pronto => fila.push({ arquivo, pronto })));
    andar();
  }
  return lidos.get(arquivo);
}

/** Map de arquivo → leitura, que vai enchendo conforme cada um fica pronto. */
export function useLeituraLocal(arquivos) {
  const [leituras, setLeituras] = useState(() => new Map());
  useEffect(() => {
    let vivo = true;
    for (const a of arquivos) ler(a).then(r => vivo && setLeituras(m => (m.get(a) === r ? m : new Map(m).set(a, r))));
    return () => { vivo = false; };
  }, [arquivos]);
  return leituras;
}
