/**
 * Presell — contas da tela, sem React (testáveis sozinhas).
 *
 * A renderização da página (prévia e publicada) é feita no servidor
 * (POST /presell/preview e GET /p/<slug>): aqui ficam só os modelos, os tipos
 * de botão, o endereço (slug) e o encolhimento de imagem antes de enviar.
 */

export const MODELOS = [
  { id: 'clean', label: 'Clean', desc: 'Fundo claro, minimalista — estilo link na bio.' },
  { id: 'telegram_privacy', label: 'Telegram + Privacy', desc: 'Dois botões grandes: grupo no Telegram e Privacy.' },
  { id: 'vip', label: 'VIP roxo', desc: 'Visual premium em roxo, com destaque de acesso VIP.' },
];

export const TIPOS_CARD = [
  { id: 'telegram', label: 'Telegram', cor: '#2AABEE', emoji: '✈️' },
  { id: 'privacy', label: 'Privacy', cor: '#F2711C', emoji: '🔒' },
  { id: 'vip', label: 'VIP', cor: '#8B5CF6', emoji: '👑' },
  { id: 'whatsapp', label: 'WhatsApp', cor: '#25D366', emoji: '💬' },
  { id: 'link', label: 'Link', cor: '#64748B', emoji: '🔗' },
];

export const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])?$/;

/** Normaliza o que a pessoa digita no endereço (sem publicar ainda). */
export function limparSlug(v) {
  return String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9-]+/g, '-').replace(/-{2,}/g, '-').replace(/^-+/, '').replace(/-+$/, '').slice(0, 48);
}

/** O problema do endereço, ou '' se está bom. */
export function problemaSlug(slug) {
  if (!slug) return 'Escolha um endereço para publicar.';
  if (slug.length < 3) return 'Pelo menos 3 caracteres.';
  if (!SLUG.test(slug)) return 'Só letras minúsculas, números e hífen (sem começar/terminar com hífen).';
  return '';
}

/** Id curto para um botão novo. */
export function novoId() {
  return Math.random().toString(36).slice(2, 10);
}

/** Um botão novo, do tipo escolhido. */
export function novoCard(kind = 'link') {
  const t = TIPOS_CARD.find(c => c.id === kind) || TIPOS_CARD[4];
  return { id: novoId(), kind: t.id, title: t.label, subtitle: '', url: '', badge: '', highlight: false };
}

/**
 * Reduz uma imagem no navegador (lado maior `max` px) e devolve data URL
 * (WebP quando dá). As imagens vão embutidas na página — por isso pequenas.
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
