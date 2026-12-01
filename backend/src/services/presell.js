'use strict';

/**
 * Presell — a página de link na bio / pré-venda montada no painel.
 *
 * O MESMO renderizador monta a prévia do painel (via /presell/preview) e a
 * página publicada no domínio do Nexora (/p/<endereço>). Tudo que vem da
 * configuração passa por aqui escapado: texto como texto, link só http(s),
 * cor só #hex, imagem só data URL de imagem. Os botões levam exatamente para
 * onde dizem — por um redirecionamento que só conta o clique e segue para o
 * destino real (nada de contador falso nem link disfarçado).
 *
 * Versão enxuta (3 modelos, layout de perfil). Dá para crescer: os campos
 * extras que não forem usados simplesmente não aparecem.
 */

const TEMPLATES = ['clean', 'telegram_privacy', 'vip'];
const TIPOS_CARD = {
  telegram: { rotulo: 'Telegram', cor: '#2AABEE', emoji: '✈️' },
  privacy:  { rotulo: 'Privacy',  cor: '#F2711C', emoji: '🔒' },
  vip:      { rotulo: 'VIP',      cor: '#8B5CF6', emoji: '👑' },
  whatsapp: { rotulo: 'WhatsApp', cor: '#25D366', emoji: '💬' },
  link:     { rotulo: 'Link',     cor: '#64748B', emoji: '🔗' },
};
const FONTES = {
  sans:    "'Plus Jakarta Sans', system-ui, sans-serif",
  serif:   "'Georgia', 'Times New Roman', serif",
  rounded: "'Quicksand', 'Plus Jakarta Sans', system-ui, sans-serif",
  display: "'Plus Jakarta Sans', system-ui, sans-serif",
};

const uid = () => Math.random().toString(36).slice(2, 10);

/** Um botão (card) da página. */
function card(kind, title, subtitle, badge = '', highlight = false) {
  return { id: uid(), kind, title, subtitle, url: '', badge, highlight };
}

/** A configuração de um modelo. */
function doModelo(template) {
  const comum = {
    pageTitle: 'Meus links', name: 'Seu nome aqui', bio: 'Conteúdo exclusivo todo dia ✨',
    avatar: null, verified: true,
    theme: { bg: '#0b0b12', bg2: '#1c1030', accent: '#ff3b6b', dark: true, font: 'sans', buttons: 'solid' },
    status: { enabled: false, text: '🟢 Online agora' },
    banner: { enabled: false, text: '' },
    cards: [],
    ageGate: { enabled: false, title: 'Conteúdo para maiores de 18 anos', text: 'Ao continuar, você confirma que tem 18 anos ou mais.' },
    footer: '',
  };
  if (template === 'telegram_privacy') {
    return { ...comum, theme: { ...comum.theme, bg: '#06131f', bg2: '#0c2a44', accent: '#2AABEE' },
      cards: [card('telegram', 'Grupo VIP no Telegram', 'Entre agora — conteúdo novo todo dia', 'GRÁTIS', true), card('privacy', 'Meu Privacy', 'Fotos e vídeos completos')] };
  }
  if (template === 'vip') {
    return { ...comum, theme: { ...comum.theme, bg: '#12051f', bg2: '#3b0f6b', accent: '#a855f7', buttons: 'gradient' },
      status: { enabled: true, text: '🟢 Respondo rápido' },
      cards: [card('vip', 'Acesso VIP', 'Tudo liberado, sem censura', '👑 VIP', true), card('telegram', 'Prévia no Telegram', 'Veja antes de assinar')] };
  }
  // clean
  return { ...comum, name: 'Seu nome', bio: 'Meus links',
    theme: { bg: '#fafafa', bg2: '#f1f1f4', accent: '#111827', dark: false, font: 'serif', buttons: 'solid' }, verified: false,
    cards: [card('link', 'Meu site', 'Conheça o trabalho completo'), card('telegram', 'Canal no Telegram', 'Novidades primeiro por lá'), card('whatsapp', 'Fale comigo', 'Atendimento pelo WhatsApp')] };
}

/* ── Saneamento ──────────────────────────────────────────────────────────── */

const texto = (v, max = 200) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max);
const corHex = v => (/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(String(v || '')) ? String(v) : null);

/** Só http(s). Qualquer outra coisa (javascript:, data:, vazio) vira ''. */
function urlSegura(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  try { const u = new URL(s); return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : ''; } catch { return ''; }
}

/** Só data URL de imagem (as imagens são embutidas, reduzidas no navegador). */
function imagemSegura(v) {
  const s = String(v || '');
  return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/.test(s) ? s : null;
}

/** A configuração que vale, a partir do que veio da tela. Nada entra cru. */
function normalizarConfig(bruta = {}) {
  const c = bruta && typeof bruta === 'object' ? bruta : {};
  const t = c.theme || {};
  const cards = Array.isArray(c.cards) ? c.cards.slice(0, 12).map(x => ({
    id: /^[a-z0-9]{1,16}$/i.test(String(x?.id || '')) ? String(x.id) : uid(),
    kind: TIPOS_CARD[x?.kind] ? x.kind : 'link',
    title: texto(x?.title, 80), subtitle: texto(x?.subtitle, 120),
    url: urlSegura(x?.url), badge: texto(x?.badge, 24), highlight: x?.highlight === true,
  })) : [];
  return {
    pageTitle: texto(c.pageTitle, 70) || 'Meus links',
    name: texto(c.name, 60), bio: texto(c.bio, 200),
    avatar: imagemSegura(c.avatar), verified: c.verified === true,
    theme: {
      bg: corHex(t.bg) || '#0b0b12', bg2: corHex(t.bg2) || '#1c1030', accent: corHex(t.accent) || '#ff3b6b',
      dark: t.dark !== false, font: FONTES[t.font] ? t.font : 'sans', buttons: ['solid', 'gradient', 'glass'].includes(t.buttons) ? t.buttons : 'solid',
    },
    status: { enabled: c.status?.enabled === true, text: texto(c.status?.text, 60) },
    banner: { enabled: c.banner?.enabled === true, text: texto(c.banner?.text, 80) },
    cards,
    ageGate: { enabled: c.ageGate?.enabled === true, title: texto(c.ageGate?.title, 80), text: texto(c.ageGate?.text, 200) },
    footer: texto(c.footer, 160),
  };
}

/* ── Renderização da página ──────────────────────────────────────────────── */

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

function botaoHtml(card, cfg, linkDe) {
  const tipo = TIPOS_CARD[card.kind] || TIPOS_CARD.link;
  const href = card.url ? linkDe(card) : '#';
  const fundo = cfg.theme.buttons === 'gradient'
    ? `background:linear-gradient(135deg, ${esc(cfg.theme.accent)}, ${esc(tipo.cor)});`
    : cfg.theme.buttons === 'glass'
      ? `background:rgba(255,255,255,.08);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,.18);`
      : `background:${esc(card.highlight ? cfg.theme.accent : tipo.cor)};`;
  const classe = card.highlight ? 'btn destaque' : 'btn';
  return `<a class="${classe}" href="${esc(href)}" style="${fundo}" ${card.url ? 'rel="noopener noreferrer"' : ''}>
    <span class="btn-emoji">${esc(tipo.emoji)}</span>
    <span class="btn-txt"><b>${esc(card.title)}</b>${card.subtitle ? `<small>${esc(card.subtitle)}</small>` : ''}</span>
    ${card.badge ? `<span class="btn-badge">${esc(card.badge)}</span>` : ''}
  </a>`;
}

/**
 * O HTML completo da página.
 * @param {object} cfg       configuração JÁ normalizada
 * @param {object} opts      { linkDe?: (card)=>url, visita?: true }
 *   `linkDe` transforma cada botão num link de clique rastreado; sem ele, os
 *   botões vão direto ao destino (prévia/HTML baixado).
 */
function construirHtml(cfg, opts = {}) {
  const linkDe = opts.linkDe || (card => card.url || '#');
  const th = cfg.theme;
  const avatar = cfg.avatar
    ? `<img class="avatar" src="${esc(cfg.avatar)}" alt="">`
    : `<div class="avatar avatar-vazio">${esc((cfg.name || '?').trim().charAt(0).toUpperCase() || '?')}</div>`;
  const verificado = cfg.verified ? `<svg class="ver" viewBox="0 0 24 24" width="18" height="18" aria-label="verificado"><path fill="${esc(th.accent)}" d="M12 2l2.4 1.8 3 .2.9 2.8 2.3 1.9-1 2.8 1 2.8-2.3 1.9-.9 2.8-3 .2L12 22l-2.4-1.8-3-.2-.9-2.8L3.4 15.3l1-2.8-1-2.8 2.3-1.9.9-2.8 3-.2z"/><path fill="#fff" d="M10.6 14.6l-2.2-2.2-1.1 1.1 3.3 3.3 5.6-5.6-1.1-1.1z"/></svg>` : '';
  const botoes = cfg.cards.map(c => botaoHtml(c, cfg, linkDe)).join('\n');
  const banner = cfg.banner.enabled && cfg.banner.text ? `<div class="banner">${esc(cfg.banner.text)}</div>` : '';
  const status = cfg.status.enabled && cfg.status.text ? `<div class="status">${esc(cfg.status.text)}</div>` : '';
  const footer = cfg.footer ? `<div class="footer">${esc(cfg.footer)}</div>` : '';
  const ageGate = cfg.ageGate.enabled ? `<div id="age" class="age"><div class="age-box"><h2>${esc(cfg.ageGate.title)}</h2><p>${esc(cfg.ageGate.text)}</p><button onclick="document.getElementById('age').remove()">Tenho 18 anos ou mais</button></div></div>` : '';
  const textoCor = th.dark ? '#f5f5f7' : '#111827';
  const subCor = th.dark ? 'rgba(245,245,247,.62)' : 'rgba(17,24,39,.6)';

  return `<!doctype html><html lang="pt-BR"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(cfg.pageTitle)}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:${FONTES[th.font]};min-height:100vh;color:${textoCor};
    background:${esc(th.bg)};background:radial-gradient(1200px 600px at 50% -10%, ${esc(th.bg2)}, ${esc(th.bg)});
    display:flex;justify-content:center;padding:28px 16px 80px}
  .wrap{width:100%;max-width:440px;display:flex;flex-direction:column;align-items:center;gap:14px}
  .banner{width:100%;text-align:center;font-weight:800;font-size:14px;padding:10px 14px;border-radius:12px;
    background:${esc(th.accent)};color:#fff}
  .avatar{width:96px;height:96px;border-radius:50%;object-fit:cover;border:3px solid ${esc(th.accent)}}
  .avatar-vazio{display:grid;place-items:center;font-size:38px;font-weight:800;color:#fff;background:${esc(th.accent)}}
  .nome{display:flex;align-items:center;gap:6px;font-size:21px;font-weight:800;margin-top:4px}
  .bio{text-align:center;font-size:14px;color:${subCor};max-width:360px;line-height:1.5}
  .status{font-size:13px;color:${subCor};font-weight:600}
  .btns{width:100%;display:flex;flex-direction:column;gap:12px;margin-top:6px}
  .btn{display:flex;align-items:center;gap:12px;padding:15px 16px;border-radius:16px;color:#fff;text-decoration:none;
    font-weight:700;box-shadow:0 6px 20px -8px rgba(0,0,0,.6);transition:transform .12s}
  .btn:active{transform:scale(.98)}
  .btn.destaque{box-shadow:0 0 0 2px rgba(255,255,255,.12), 0 10px 30px -8px ${esc(th.accent)};animation:pulse 2.2s infinite}
  @keyframes pulse{0%,100%{box-shadow:0 0 0 2px rgba(255,255,255,.12),0 10px 30px -10px ${esc(th.accent)}}50%{box-shadow:0 0 0 2px rgba(255,255,255,.22),0 14px 40px -6px ${esc(th.accent)}}}
  .btn-emoji{font-size:22px;flex-shrink:0}
  .btn-txt{display:flex;flex-direction:column;flex:1;line-height:1.25}
  .btn-txt small{font-weight:500;opacity:.85;font-size:12px}
  .btn-badge{font-size:11px;font-weight:800;background:rgba(255,255,255,.22);padding:3px 8px;border-radius:999px}
  .footer{font-size:12px;color:${subCor};text-align:center;margin-top:10px}
  .marca{font-size:11px;color:${subCor};opacity:.7;margin-top:18px}
  .age{position:fixed;inset:0;background:rgba(0,0,0,.88);display:grid;place-items:center;padding:20px;z-index:50}
  .age-box{max-width:360px;text-align:center;background:#15151c;border:1px solid rgba(255,255,255,.12);border-radius:18px;padding:24px;color:#f5f5f7}
  .age-box h2{font-size:18px;margin-bottom:8px}.age-box p{font-size:14px;opacity:.75;margin-bottom:16px}
  .age-box button{background:${esc(th.accent)};color:#fff;border:0;border-radius:12px;padding:12px 18px;font-weight:800;font-size:14px;cursor:pointer}
</style></head><body>
<div class="wrap">
  ${banner}
  ${avatar}
  <div class="nome">${esc(cfg.name)}${verificado}</div>
  ${cfg.bio ? `<div class="bio">${esc(cfg.bio)}</div>` : ''}
  ${status}
  <div class="btns">${botoes || ''}</div>
  ${footer}
  <div class="marca">feito com Nexora</div>
</div>
${ageGate}
</body></html>`;
}

module.exports = { TEMPLATES, TIPOS_CARD, doModelo, normalizarConfig, construirHtml, urlSegura, imagemSegura };
