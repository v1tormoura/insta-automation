/**
 * Presell — contas da tela, sem React (testáveis sozinhas).
 *
 * A página (prévia, HTML baixado e publicada) é montada no servidor
 * (POST /presell/preview e GET /p/<endereço>), pelo mesmo código. Aqui ficam
 * os tipos de botão, as paletas, o endereço (slug), o encolhimento de imagem e
 * a troca das imagens por marcadores na prévia (para não reenviar fotos a
 * cada letra digitada).
 */

export const TIPOS_CARD = [
  { id: 'telegram', label: 'Telegram', cor: '#2AABEE' },
  { id: 'privacy', label: 'Privacy', cor: '#F2711C' },
  { id: 'vip', label: 'VIP', cor: '#8B5CF6' },
  { id: 'whatsapp', label: 'WhatsApp', cor: '#25D366' },
  { id: 'instagram', label: 'Instagram', cor: '#E1306C' },
  { id: 'tiktok', label: 'TikTok', cor: '#FE2C55' },
  { id: 'youtube', label: 'YouTube', cor: '#FF0000' },
  { id: 'loja', label: 'Loja', cor: '#F59E0B' },
  { id: 'link', label: 'Link', cor: '#64748B' },
];

export const LIMITES = { cards: 10, highlights: 4, gallery: 6, testimonials: 6, faq: 8 };
export const MAX_BYTES = 3 * 1024 * 1024;

export const LAYOUTS_BOTAO = [
  { id: 'card', label: 'Cartão com capa' },
  { id: 'classic', label: 'Lista branca' },
  { id: 'pill', label: 'Cápsula' },
  { id: 'outline', label: 'Contorno' },
];

export const EFEITOS = [
  { id: 'pulse', label: 'Pulsar' },
  { id: 'glow', label: 'Brilho fixo' },
  { id: 'shake', label: 'Tremidinha' },
  { id: 'none', label: 'Nenhum' },
];

export const FONTES = [
  { id: 'sans', label: 'Moderna' },
  { id: 'display', label: 'Forte' },
  { id: 'rounded', label: 'Arredondada' },
  { id: 'serif', label: 'Elegante' },
];

/** Paletas prontas: fundo, brilho, destaque e se é escura. Um toque troca as três cores. */
export const PALETAS = [
  { id: 'rubi', label: 'Rubi', bg: '#0d0609', bg2: '#3a0d1d', accent: '#ff3b6b', dark: true },
  { id: 'oceano', label: 'Oceano', bg: '#06131f', bg2: '#0c2a44', accent: '#2aabee', dark: true },
  { id: 'roxo', label: 'Roxo VIP', bg: '#12051f', bg2: '#3b0f6b', accent: '#a855f7', dark: true },
  { id: 'rosa', label: 'Rosa', bg: '#1b0716', bg2: '#7a1f5c', accent: '#f472b6', dark: true },
  { id: 'ouro', label: 'Ouro', bg: '#0a0806', bg2: '#2b2112', accent: '#d4a64a', dark: true },
  { id: 'neon', label: 'Neon', bg: '#03060a', bg2: '#06303a', accent: '#22d3ee', dark: true },
  { id: 'fogo', label: 'Fogo', bg: '#1a0505', bg2: '#4a0a0a', accent: '#ef4444', dark: true },
  { id: 'mata', label: 'Mata', bg: '#04110a', bg2: '#0d3a22', accent: '#22c55e', dark: true },
  { id: 'por-do-sol', label: 'Pôr do sol', bg: '#c2185b', bg2: '#ff8a65', accent: '#ffb300', dark: true },
  { id: 'papel', label: 'Papel', bg: '#fafafa', bg2: '#f1f1f4', accent: '#111827', dark: false },
  { id: 'algodao', label: 'Algodão', bg: '#fff7fb', bg2: '#ffe1ef', accent: '#db2777', dark: false },
  { id: 'ceu', label: 'Céu', bg: '#f5fbff', bg2: '#dbeefe', accent: '#0284c7', dark: false },
];

export const REDES = [
  { id: 'instagram', label: 'Instagram', exemplo: 'https://instagram.com/seuperfil' },
  { id: 'tiktok', label: 'TikTok', exemplo: 'https://tiktok.com/@seuperfil' },
  { id: 'x', label: 'X (Twitter)', exemplo: 'https://x.com/seuperfil' },
  { id: 'youtube', label: 'YouTube', exemplo: 'https://youtube.com/@seucanal' },
  { id: 'telegram', label: 'Telegram', exemplo: 'https://t.me/seucanal' },
  { id: 'whatsapp', label: 'WhatsApp', exemplo: 'https://wa.me/5511999999999' },
];

/** Nome e cor de cada origem das visitas (gráficos de desempenho). */
export const ORIGENS = {
  instagram: { nome: 'Instagram', cor: '#E1306C' },
  tiktok: { nome: 'TikTok', cor: '#FE2C55' },
  facebook: { nome: 'Facebook', cor: '#1877F2' },
  whatsapp: { nome: 'WhatsApp', cor: '#25D366' },
  telegram: { nome: 'Telegram', cor: '#2AABEE' },
  x: { nome: 'X / Twitter', cor: '#94a3b8' },
  youtube: { nome: 'YouTube', cor: '#FF0000' },
  google: { nome: 'Google', cor: '#FBBC05' },
  qrcode: { nome: 'QR Code', cor: '#a855f7' },
  direto: { nome: 'Direto / app', cor: '#64748B' },
  outro: { nome: 'Outros sites', cor: '#0ea5e9' },
};

/** De 3 a 48: letras minúsculas, números e hífen (sem hífen no começo/fim). */
export const SLUG = /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/;

/** Normaliza o que a pessoa digita no endereço ("Minha Página!" → "minha-pagina"). */
export function limparSlug(v) {
  return String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9-]+/g, '-').replace(/-{2,}/g, '-').replace(/^-+/, '').slice(0, 48);
}

/** O problema do endereço, ou '' se está bom. */
export function problemaSlug(slug) {
  if (!slug) return 'Escolha um endereço para publicar.';
  if (slug.length < 3) return 'Pelo menos 3 caracteres.';
  if (!SLUG.test(slug)) return 'Só letras minúsculas, números e hífen (sem começar/terminar com hífen).';
  return '';
}

/** Só http(s) — igual ao servidor: sem protocolo, entende https:// ("t.me/seubot" vale). */
export function urlSegura(u) {
  const v = String(u == null ? '' : u).trim();
  if (!v) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes('.') ? url.href : null;
  } catch {
    return null;
  }
}

/** Id curto para um botão novo. */
export function novoId() {
  return Math.random().toString(36).slice(2, 10);
}

/** Um botão novo, do tipo escolhido. */
export function novoCard(kind = 'link') {
  const t = TIPOS_CARD.find(c => c.id === kind) || TIPOS_CARD[TIPOS_CARD.length - 1];
  return { id: novoId(), kind: t.id, title: t.label, subtitle: '', url: '', badge: '', image: null, highlight: false, buttonLayout: null };
}

/** Troca o item `i` de lugar com o vizinho (d = -1 sobe, 1 desce). */
export function mover(lista, i, d) {
  const j = i + d;
  if (j < 0 || j >= lista.length) return lista;
  const nova = [...lista];
  [nova[i], nova[j]] = [nova[j], nova[i]];
  return nova;
}

/** Nome do arquivo baixado: "Minha Página VIP" → "minha-pagina-vip.html". */
export function nomeDoArquivo(nome) {
  const s = String(nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${s || 'pagina'}.html`;
}

/** Tamanho da configuração como o servidor conta (JSON). */
export function tamanhoDaConfig(config) {
  return JSON.stringify(config || {}).length;
}

const DATA_IMAGEM = /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;

/**
 * A prévia não reenvia as fotos a cada letra: cada imagem vira um marcador
 * pequeno (que o servidor aceita como imagem) e volta no HTML devolvido.
 * Devolve { config, trocar(html) }.
 */
export function comMarcadores(config) {
  const imagens = [];
  const marcador = d => {
    if (typeof d !== 'string' || !DATA_IMAGEM.test(d)) return d;
    let i = imagens.indexOf(d);
    if (i < 0) { imagens.push(d); i = imagens.length - 1; }
    return `data:image/png;base64,NXIMG${i}Z`;
  };
  const c = config || {};
  const leve = {
    ...c,
    avatar: marcador(c.avatar),
    cover: marcador(c.cover),
    cards: (c.cards || []).map(k => ({ ...k, image: marcador(k.image) })),
    gallery: c.gallery ? { ...c.gallery, images: (c.gallery.images || []).map(marcador) } : c.gallery,
  };
  const trocar = html => imagens.reduce((h, d, i) => h.split(`data:image/png;base64,NXIMG${i}Z`).join(d), String(html || ''));
  return { config: leve, trocar };
}

/** Converte "2026-12-08T02:59:00.000Z" para o valor de um campo datetime-local (hora daqui). */
export function paraCampoDeData(iso) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** O contrário: o valor do campo (hora daqui) em ISO, igual para todo mundo. */
export function doCampoDeData(valor) {
  const d = new Date(valor);
  return Number.isFinite(d.getTime()) ? d.toISOString() : '';
}

/** Variação de um período para o outro, em %, ou null sem base. */
export function variacao(agora, antes) {
  if (!antes) return agora ? null : 0;
  return ((agora - antes) / antes) * 100;
}

/**
 * Reduz uma imagem no navegador (lado maior `max` px) e devolve data URL
 * (WebP quando dá). As imagens vão embutidas na configuração — por isso pequenas.
 */
export async function encolherImagem(file, max = 400, quality = 0.82) {
  if (!file || !file.type?.startsWith('image/')) throw new Error('Escolha uma imagem (JPG, PNG ou WebP).');
  const bitmap = await createImageBitmap(file);
  const escala = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Seu navegador não conseguiu preparar a imagem.');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const webp = canvas.toDataURL('image/webp', quality);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', quality);
}
