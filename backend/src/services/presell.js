'use strict';

/**
 * Presell — a página de link na bio / pré-venda montada no painel (porte do
 * Nexora antigo: packages/shared/src/presellPage.ts, com extras).
 *
 * O MESMO renderizador monta a prévia do painel (POST /presell/preview), o HTML
 * baixado e a página publicada no domínio (/p/<endereço>). Tudo que vem da
 * configuração passa por aqui: texto escapado, link só http(s), cor só #hex,
 * imagem só data URL de imagem. Nada de contador falso nem link disfarçado: os
 * botões levam exatamente para onde dizem (na página publicada, por um
 * redirecionamento que só conta o clique e segue para o destino real).
 */

/* ── Tipos de botão, limites e fontes ────────────────────────────────────── */

const TIPOS_CARD = {
  telegram:  { rotulo: 'Telegram',  cor: '#2AABEE' },
  privacy:   { rotulo: 'Privacy',   cor: '#F2711C' },
  vip:       { rotulo: 'VIP',       cor: '#8B5CF6' },
  whatsapp:  { rotulo: 'WhatsApp',  cor: '#25D366' },
  instagram: { rotulo: 'Instagram', cor: '#E1306C' },
  tiktok:    { rotulo: 'TikTok',    cor: '#FE2C55' },
  youtube:   { rotulo: 'YouTube',   cor: '#FF0000' },
  loja:      { rotulo: 'Loja',      cor: '#F59E0B' },
  link:      { rotulo: 'Link',      cor: '#64748B' },
};
const LAYOUTS_BOTAO = ['card', 'classic', 'pill', 'outline'];
const EFEITOS = ['pulse', 'glow', 'shake', 'none'];
const LIMITES = { cards: 10, highlights: 4, gallery: 6, testimonials: 6, faq: 8 };
const REDES = ['instagram', 'tiktok', 'x', 'youtube', 'telegram', 'whatsapp'];

const FONTES = {
  sans: "system-ui,-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif",
  serif: "'Iowan Old Style','Palatino Linotype',Palatino,Georgia,serif",
  rounded: "ui-rounded,'SF Pro Rounded','Nunito','Segoe UI',system-ui,sans-serif",
  display: "'Avenir Next','Montserrat','Segoe UI',system-ui,sans-serif",
};

/* ── Saneamento ──────────────────────────────────────────────────────────── */

const CONTROLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const str = (v, max, padrao = '') => (typeof v === 'string' ? v.replace(CONTROLE, '').slice(0, max) : padrao);
const bool = (v, padrao = false) => (typeof v === 'boolean' ? v : padrao);
const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const lista = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const escolha = (v, opcoes, padrao) => (opcoes.includes(v) ? v : padrao);

const DATA_IMAGEM = /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
/** Só data URL de imagem (as imagens são reduzidas no navegador e embutidas). */
const imagemSegura = v => (typeof v === 'string' && DATA_IMAGEM.test(v) ? v : null);

/** Sempre #rrggbb (os brilhos acrescentam a transparência no fim). */
function corSegura(c, padrao) {
  if (typeof c !== 'string' || !/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c)) return padrao;
  const h = c.slice(1);
  return `#${(h.length <= 4 ? h.slice(0, 3).replace(/./g, x => x + x) : h.slice(0, 6)).toLowerCase()}`;
}

/**
 * Só http(s) — e o link vai exatamente para onde diz. Sem protocolo, entende
 * https:// ("t.me/seubot" vale). javascript:, data: e afins viram null.
 */
function urlSegura(u) {
  const v = String(u == null ? '' : u).trim();
  if (!v) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes('.') ? url.href : null;
  } catch {
    return null;
  }
}

const ID_CARD = /^[\w-]{1,40}$/;

/** A configuração que vale, a partir do que veio da tela. Tudo tem padrão (páginas antigas e dados estranhos). */
function normalizarConfig(bruta) {
  const r = obj(bruta);
  const theme = obj(r.theme);
  const banner = obj(r.banner);
  const countdown = obj(r.countdown);
  const status = obj(r.status);
  const highlights = obj(r.highlights);
  const gallery = obj(r.gallery);
  const testimonials = obj(r.testimonials);
  const faq = obj(r.faq);
  const socials = obj(r.socials);
  const sticky = obj(r.sticky);
  const ageGate = obj(r.ageGate);
  const browserHint = obj(r.browserHint);
  const dark = bool(theme.dark, true);
  const vistos = new Set();
  return {
    pageTitle: str(r.pageTitle, 70, 'Meus links') || 'Meus links',
    name: str(r.name, 60),
    bio: str(r.bio, 240),
    avatar: imagemSegura(r.avatar),
    verified: bool(r.verified),
    layout: escolha(r.layout, ['profile', 'hero'], 'profile'),
    cover: imagemSegura(r.cover),
    theme: {
      bg: corSegura(theme.bg, dark ? '#0b0b12' : '#fafafa'),
      bg2: corSegura(theme.bg2, dark ? '#1c1030' : '#f1f1f4'),
      accent: corSegura(theme.accent, '#2aabee'),
      dark,
      font: escolha(theme.font, Object.keys(FONTES), 'sans'),
      buttons: escolha(theme.buttons, ['solid', 'gradient', 'glass'], 'solid'),
      buttonLayout: escolha(theme.buttonLayout, LAYOUTS_BOTAO, 'card'),
      animatedBg: bool(theme.animatedBg),
      highlightFx: escolha(theme.highlightFx, EFEITOS, 'pulse'),
    },
    status: { enabled: bool(status.enabled), text: str(status.text, 50) },
    banner: { enabled: bool(banner.enabled), text: str(banner.text, 60) },
    countdown: {
      enabled: bool(countdown.enabled),
      endsAt: str(countdown.endsAt, 40),
      label: str(countdown.label, 40, 'A oferta termina em'),
      endText: str(countdown.endText, 30, 'Encerrada') || 'Encerrada',
    },
    highlights: {
      enabled: bool(highlights.enabled),
      items: lista(highlights.items, LIMITES.highlights).map(i => ({ value: str(obj(i).value, 12), label: str(obj(i).label, 24) })),
    },
    cards: lista(r.cards, LIMITES.cards).map((c, n) => {
      const k = obj(c);
      let id = typeof k.id === 'string' && ID_CARD.test(k.id) ? k.id : `c${n}`;
      if (vistos.has(id)) id = `${id.slice(0, 36)}-${n}`;
      vistos.add(id);
      return {
        id,
        kind: escolha(k.kind, Object.keys(TIPOS_CARD), 'link'),
        title: str(k.title, 60),
        subtitle: str(k.subtitle, 80),
        url: str(k.url, 600).trim(),
        badge: str(k.badge, 14),
        image: imagemSegura(k.image),
        highlight: bool(k.highlight),
        buttonLayout: LAYOUTS_BOTAO.includes(k.buttonLayout) ? k.buttonLayout : null,
      };
    }),
    gallery: {
      enabled: bool(gallery.enabled),
      title: str(gallery.title, 50),
      images: lista(gallery.images, LIMITES.gallery).map(imagemSegura).filter(Boolean),
      blur: bool(gallery.blur, true),
      caption: str(gallery.caption, 80),
    },
    testimonials: {
      enabled: bool(testimonials.enabled),
      title: str(testimonials.title, 50),
      items: lista(testimonials.items, LIMITES.testimonials).map(i => {
        const t = obj(i);
        const stars = typeof t.stars === 'number' && Number.isFinite(t.stars) ? Math.min(5, Math.max(0, Math.round(t.stars))) : 5;
        return { name: str(t.name, 40), text: str(t.text, 240), stars };
      }),
    },
    faq: {
      enabled: bool(faq.enabled),
      title: str(faq.title, 50),
      items: lista(faq.items, LIMITES.faq).map(i => ({ q: str(obj(i).q, 120), a: str(obj(i).a, 400) })),
    },
    socials: Object.fromEntries(REDES.map(k => [k, str(socials[k], 200)])),
    sticky: { enabled: bool(sticky.enabled), text: str(sticky.text, 40), cardId: str(sticky.cardId, 40) },
    ageGate: {
      enabled: bool(ageGate.enabled),
      title: str(ageGate.title, 60, 'Conteúdo para maiores de 18 anos'),
      text: str(ageGate.text, 200, 'Ao continuar, você confirma que tem 18 anos ou mais.'),
    },
    browserHint: {
      enabled: bool(browserHint.enabled),
      text: str(browserHint.text, 90, 'Toque em ••• e escolha “Abrir no navegador” para entrar sem travar.'),
    },
    // Fora do Google por padrão: a página é para quem vem do link da bio.
    noindex: bool(r.noindex, true),
    footer: str(r.footer, 200),
  };
}

/** Imagens da configuração (para servir cada uma à parte na página publicada). */
function imagensDaConfig(c) {
  return [c.avatar, c.cover, ...c.cards.map(k => k.image), ...c.gallery.images].filter(Boolean);
}

/* ── HTML ────────────────────────────────────────────────────────────────── */

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

const ICONE = {
  telegram: '<path d="M21.5 4.5 2.9 11.7c-1 .4-1 1.8.1 2.1l4.6 1.4 1.8 5.5c.3.8 1.3 1 1.9.4l2.6-2.5 4.6 3.4c.7.5 1.7.1 1.9-.7l3.3-15.4c.2-1-.8-1.8-1.7-1.4Z" fill="currentColor"/>',
  privacy: '<path d="M7 10V8a5 5 0 0 1 10 0v2h1a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h1Zm2 0h6V8a3 3 0 0 0-6 0v2Z" fill="currentColor"/>',
  vip: '<path d="m3 8 4.5 4L12 5l4.5 7L21 8l-2 11H5L3 8Z" fill="currentColor"/>',
  whatsapp: '<path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3Zm4.3 12.6c-.2.5-1 1-1.5 1-.4.1-.9.1-1.5-.1-.3-.1-.8-.3-1.3-.5-2.3-1-3.8-3.3-3.9-3.5-.1-.1-.9-1.2-.9-2.3s.6-1.6.8-1.9c.2-.2.4-.3.6-.3h.4c.1 0 .3 0 .5.4l.7 1.6c.1.1.1.3 0 .4l-.3.5-.3.3c-.1.1-.2.3-.1.5.1.2.6 1 1.3 1.6.9.8 1.6 1 1.8 1.1.2.1.4.1.5-.1l.7-.8c.2-.2.3-.2.5-.1l1.6.8c.2.1.4.2.4.3.1.1.1.6-.1 1.2Z" fill="currentColor"/>',
  instagram: '<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.5" cy="6.5" r="1.3" fill="currentColor"/>',
  tiktok: '<path d="M15 3c.4 2.3 1.8 3.8 4 4v3c-1.5 0-2.9-.4-4-1.2V15a6 6 0 1 1-6-6v3.1A3 3 0 1 0 12 15V3h3Z" fill="currentColor"/>',
  youtube: '<path d="M21.6 7.2a2.6 2.6 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4a2.6 2.6 0 0 0-1.8 1.8C2 8.8 2 12 2 12s0 3.2.4 4.8a2.6 2.6 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.6 2.6 0 0 0 1.8-1.8c.4-1.6.4-4.8.4-4.8s0-3.2-.4-4.8ZM10 15V9l5.2 3L10 15Z" fill="currentColor"/>',
  loja: '<path d="M6 7V6a6 6 0 0 1 12 0v1h2.2a1 1 0 0 1 1 1.1l-1.1 11.2A3 3 0 0 1 17.1 22H6.9a3 3 0 0 1-3-2.7L2.8 8.1A1 1 0 0 1 3.8 7H6Zm2 0h8V6a4 4 0 0 0-8 0v1Z" fill="currentColor"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  x: '<path d="M4 4h4.5l3.6 5 4.2-5H19l-5.6 6.6L20 20h-4.5l-4-5.5L6.8 20H4.2l6-7.1L4 4Z" fill="currentColor"/>',
};
const ROTULO_REDE = { instagram: 'Instagram', tiktok: 'TikTok', x: 'X', youtube: 'YouTube', telegram: 'Telegram', whatsapp: 'WhatsApp' };

const VERIFICADO = cor =>
  `<svg viewBox="0 0 24 24" width="20" height="20" aria-label="verificado"><path fill="${cor}" d="m12 1 2.6 2.2 3.4-.3.9 3.3 3 1.6-1.2 3.2 1.2 3.2-3 1.6-.9 3.3-3.4-.3L12 23l-2.6-2.2-3.4.3-.9-3.3-3-1.6L3.3 13 2.1 9.8l3-1.6.9-3.3 3.4.3z"/><path fill="#fff" d="m10.6 15.6-3.2-3.2 1.4-1.4 1.8 1.8 4.6-4.6 1.4 1.4z"/></svg>`;
const CADEADO = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M7 10V8a5 5 0 0 1 10 0v2h1a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h1Zm2 0h6V8a3 3 0 0 0-6 0v2Z" fill="currentColor"/></svg>';

const p2 = n => String(n).padStart(2, '0');
/** "1d 02:03:04" (ou o texto do fim, quando já passou). */
function textoDaContagem(segundos, fim) {
  if (segundos <= 0) return fim;
  const d = Math.floor(segundos / 86400);
  return `${d ? `${d}d ` : ''}${p2(Math.floor((segundos % 86400) / 3600))}:${p2(Math.floor((segundos % 3600) / 60))}:${p2(segundos % 60)}`;
}

/**
 * O HTML completo da página.
 * @param {object} bruta  configuração (é normalizada aqui)
 * @param {object} opts
 *   image(dataUrl) → endereço de cada imagem (página publicada: arquivos à parte). Padrão: embutida.
 *   linkDe(card)   → href de cada botão (página publicada: o link que conta o clique). Padrão: o destino.
 *   now            → agora (valor inicial da contagem regressiva)
 *   ogImage        → endereço absoluto da imagem da prévia do link (WhatsApp, Instagram...)
 *   previa         → prévia do painel: mostra também os avisos que só aparecem no app do Instagram
 */
function construirHtml(bruta, opts = {}) {
  const c = normalizarConfig(bruta);
  const t = c.theme;
  const img = d => (d ? esc(opts.image ? opts.image(d) : d) : null);
  const { bg, bg2, accent } = t;
  const fg = t.dark ? '#ffffff' : '#111827';
  const muted = t.dark ? 'rgba(255,255,255,.68)' : 'rgba(17,24,39,.62)';
  const surface = t.dark ? 'rgba(255,255,255,.07)' : '#ffffff';
  const border = t.dark ? 'rgba(255,255,255,.12)' : 'rgba(17,24,39,.08)';
  const avatar = img(c.avatar);
  const cover = img(c.cover);
  const hero = c.layout === 'hero' && Boolean(cover);
  const iniciais = esc((c.name.trim() || '?').split(/\s+/).slice(0, 2).map(p => p[0].toUpperCase()).join(''));
  const corDo = kind => TIPOS_CARD[kind]?.cor || accent;
  const destinoDe = k => {
    const href = urlSegura(k.url);
    return href ? (opts.linkDe ? opts.linkDe(k) : href) : null;
  };

  const botao = k => {
    const cor = corDo(k.kind);
    const href = destinoDe(k);
    const imagem = img(k.image);
    const layout = k.buttonLayout || t.buttonLayout || 'card';
    const acabamento =
      t.buttons === 'gradient'
        ? ` style="background:linear-gradient(135deg,${cor}33,${surface});border-color:${cor}66"`
        : t.buttons === 'glass'
          ? ` style="background:${t.dark ? 'rgba(255,255,255,.09)' : 'rgba(255,255,255,.7)'};backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)"`
          : '';
    const capa = imagem && layout === 'card' ? `<img class="ci" src="${imagem}" alt="" loading="lazy">` : '';
    const simbolo = imagem && layout !== 'card'
      ? `<img src="${imagem}" alt="" loading="lazy">`
      : `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">${ICONE[k.kind] || ICONE.link}</svg>`;
    const classico = layout === 'classic';
    const sub = !classico && k.subtitle ? `<small>${esc(k.subtitle)}</small>` : '';
    const fim = !classico && k.badge
      ? `<em style="background:${cor}">${esc(k.badge)}</em>`
      : '<span class="ar" aria-hidden="true">›</span>';
    const dentro = `${capa}<span class="cr">
          <span class="ic" style="background:${cor}">${simbolo}</span>
          <span class="ct"><strong>${esc(k.title)}</strong>${sub}</span>
          ${fim}
        </span>${k.highlight && t.highlightFx !== 'none' ? '<span class="sh" aria-hidden="true"></span>' : ''}`;
    const cls = `c${layout === 'card' ? '' : ` c-${layout}`}${k.highlight ? ` hl fx-${t.highlightFx}` : ''}`;
    const estilo = classico || layout === 'outline' ? '' : acabamento;
    return href
      ? `<a class="${cls}" href="${esc(href)}" target="_blank" rel="noopener" data-k="${esc(k.id)}"${estilo}>${dentro}</a>`
      : `<div class="${cls}"${estilo}>${dentro}</div>`;
  };

  const fimMs = new Date(c.countdown.endsAt).getTime();
  const temFim = c.countdown.enabled && Number.isFinite(fimMs);
  // O valor de agora já vai no HTML (aparece antes do script rodar e na prévia).
  const inicial = temFim ? textoDaContagem(Math.round((fimMs - (opts.now ?? Date.now())) / 1000), c.countdown.endText) : '';

  const destaques = c.highlights.enabled ? c.highlights.items.filter(i => i.value || i.label) : [];
  const galeria = c.gallery.enabled ? c.gallery.images : [];
  const depoimentos = c.testimonials.enabled ? c.testimonials.items.filter(i => i.text.trim()) : [];
  const duvidas = c.faq.enabled ? c.faq.items.filter(i => i.q.trim() && i.a.trim()) : [];
  const redes = REDES.map(k => ({ k, href: urlSegura(c.socials[k]) })).filter(s => s.href);
  const fixo = c.sticky.enabled
    ? c.cards.find(k => k.id === c.sticky.cardId && urlSegura(k.url)) || c.cards.find(k => urlSegura(k.url))
    : undefined;
  const fixoHref = fixo ? destinoDe(fixo) : null;
  const titulo = esc(c.pageTitle || c.name || 'Links');
  const descricao = esc((c.bio || c.name).slice(0, 150));

  const scripts = [];
  if (temFim) {
    scripts.push(`(function(){var e=document.getElementById('cd'),end=${fimMs},fim=${JSON.stringify(c.countdown.endText).replace(/</g, '\\u003c')};function p(n){return String(n).padStart(2,'0')}function t(){var s=Math.round((end-Date.now())/1000);if(s<=0){e.textContent=fim;document.body.classList.add('acabou');return}var d=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60),x=s%60;e.textContent=(d?d+'d ':'')+p(h)+':'+p(m)+':'+p(x);setTimeout(t,1000)}t()})();`);
  }
  if (c.ageGate.enabled) {
    scripts.push(`(function(){var g=document.getElementById('ag');if(!g)return;try{if(sessionStorage.getItem('ag18')==='1'){g.remove();return}}catch(e){}document.body.classList.add('lk');document.getElementById('ag-ok').addEventListener('click',function(){try{sessionStorage.setItem('ag18','1')}catch(e){}g.remove();document.body.classList.remove('lk')})})();`);
  }
  if (fixoHref) {
    scripts.push(`(function(){var s=document.getElementById('st'),f=document.querySelector('.cs');if(!s||!f||!('IntersectionObserver' in window)){if(s)s.classList.add('on');return}new IntersectionObserver(function(e){s.classList.toggle('on',!e[0].isIntersecting)}).observe(f)})();`);
  }
  if (c.browserHint.enabled && !opts.previa) {
    // Só aparece dentro do navegador do Instagram/Facebook/TikTok (onde links de Telegram e pagamento costumam travar).
    scripts.push(`(function(){var b=document.getElementById('bh');if(b&&/Instagram|FBAN|FBAV|FB_IAB|musical_ly|BytedanceWebview|TikTok/i.test(navigator.userAgent||''))b.hidden=false})();`);
  }

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${titulo}</title>
<meta name="description" content="${descricao}">
${c.noindex ? '<meta name="robots" content="noindex">\n' : ''}<meta name="theme-color" content="${bg}">
<meta property="og:type" content="website">
<meta property="og:title" content="${titulo}">
<meta property="og:description" content="${descricao}">
${opts.ogImage ? `<meta property="og:image" content="${esc(opts.ogImage)}">\n<meta name="twitter:card" content="summary_large_image">\n` : ''}<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{min-height:100%}
body{font-family:${FONTES[t.font]};color:${fg};background:${bg};background-image:radial-gradient(120% 70% at 50% 0%,${bg2} 0%,${bg} 70%);background-attachment:fixed;-webkit-font-smoothing:antialiased;display:flex;justify-content:center;padding:${hero ? '0' : '28px'} 16px ${fixoHref ? '110px' : '40px'};-webkit-tap-highlight-color:transparent;touch-action:manipulation}
body.lk{overflow:hidden}
${t.animatedBg ? `body:before{content:"";position:fixed;inset:-30%;z-index:-1;background:radial-gradient(40% 35% at 30% 30%,${accent}40,transparent 70%),radial-gradient(35% 30% at 70% 60%,${bg2},transparent 70%);animation:fl 18s ease-in-out infinite alternate;pointer-events:none}@keyframes fl{to{transform:translate(6%,4%) rotate(8deg)}}` : ''}
main{width:100%;max-width:440px;display:flex;flex-direction:column;align-items:center;gap:14px}
main>*{animation:up .5s ease both}
main>:nth-child(2){animation-delay:.04s}main>:nth-child(3){animation-delay:.08s}main>:nth-child(4){animation-delay:.12s}main>:nth-child(n+5){animation-delay:.16s}
@keyframes up{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
#bh{width:100%;display:flex;gap:10px;align-items:center;padding:10px 12px;border-radius:14px;font-size:13px;line-height:1.35;font-weight:600;background:${surface};border:1px dashed ${accent};color:${fg}}
#bh[hidden]{display:none}
#bh b{flex:none;width:26px;height:26px;border-radius:50%;display:grid;place-items:center;background:${accent};color:#fff;font-size:15px}
.bn{width:100%;text-align:center;font-weight:800;letter-spacing:.02em;padding:10px 14px;border-radius:14px;background:${accent};color:#fff;box-shadow:0 10px 30px -10px ${accent}}
.hero{position:relative;width:calc(100% + 32px);margin:0 -16px;height:min(62vh,440px);overflow:hidden;border-radius:0 0 28px 28px}
.hero img{width:100%;height:100%;object-fit:cover;display:block}
.hero:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,transparent 45%,${bg} 100%)}
.av{width:104px;height:104px;border-radius:50%;padding:3px;background:linear-gradient(135deg,${accent},${bg2});box-shadow:0 12px 40px -12px ${accent};flex:none}
.hero+.av{margin-top:-64px;position:relative;z-index:1}
.av img,.av span{width:100%;height:100%;border-radius:50%;object-fit:cover;display:grid;place-items:center;background:${surface};font-size:34px;font-weight:800;border:3px solid ${bg}}
h1{font-size:23px;font-weight:800;display:flex;align-items:center;gap:6px;text-align:center;letter-spacing:-.01em}
h1 svg{flex:none}
.stt{font-size:12.5px;font-weight:600;padding:5px 12px;border-radius:999px;background:${surface};border:1px solid ${border}}
.bio{color:${muted};text-align:center;font-size:15px;line-height:1.5;max-width:360px;white-space:pre-line}
.cd{display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 18px;border-radius:14px;background:${surface};border:1px solid ${border}}
.cd small{color:${muted};font-size:12px;text-transform:uppercase;letter-spacing:.08em}
.cd b{font-variant-numeric:tabular-nums;font-size:26px;letter-spacing:.04em;color:${accent}}
.hs{width:100%;display:grid;grid-template-columns:repeat(${Math.max(1, Math.min(4, destaques.length))},1fr);gap:8px}
.hs div{padding:10px 6px;border-radius:14px;background:${surface};border:1px solid ${border};text-align:center}
.hs b{display:block;font-size:19px;font-weight:800;color:${accent}}
.hs small{display:block;font-size:11.5px;color:${muted};margin-top:2px}
.cs{width:100%;display:flex;flex-direction:column;gap:12px;margin-top:4px}
.c{position:relative;display:block;text-decoration:none;color:inherit;border-radius:18px;overflow:hidden;background:${surface};border:1px solid ${border};box-shadow:0 10px 30px -18px rgba(0,0,0,.6);transition:transform .15s ease}
a.c:active{transform:scale(.98)}
.c.hl{border-color:${accent}}
.c.hl .cr{padding:18px 16px}
.c.hl .ct strong{font-size:17.5px}
.fx-pulse{animation:pu 2.4s ease-in-out infinite}
.fx-glow{box-shadow:0 0 0 1px ${accent},0 0 28px -4px ${accent}}
.fx-shake{animation:tr 3.6s ease-in-out infinite}
@keyframes pu{0%,100%{box-shadow:0 0 0 0 ${accent}55,0 10px 30px -18px rgba(0,0,0,.6)}50%{box-shadow:0 0 0 7px ${accent}00,0 14px 36px -14px ${accent}88}}
@keyframes tr{0%,82%,100%{transform:none}85%{transform:rotate(-1.6deg) scale(1.02)}88%{transform:rotate(1.6deg) scale(1.02)}91%{transform:rotate(-1deg)}94%{transform:rotate(1deg)}}
.sh{position:absolute;top:0;left:-60%;width:40%;height:100%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.28),transparent);transform:skewX(-20deg);animation:sh 3.2s ease-in-out infinite;pointer-events:none}
@keyframes sh{0%,55%{left:-60%}100%{left:130%}}
.ci{display:block;width:100%;max-height:220px;object-fit:cover}
.cr{display:flex;align-items:center;gap:12px;padding:14px}
.ic{width:44px;height:44px;border-radius:12px;display:grid;place-items:center;color:#fff;flex:none}
.ct{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.ct strong{font-size:16px;line-height:1.2}
.ct small{color:${muted};font-size:13px}
em{font-style:normal;font-weight:800;font-size:12px;color:#fff;padding:6px 10px;border-radius:999px;flex:none}
.ar{font-size:26px;color:${muted};flex:none}
.ic img{width:100%;height:100%;display:block;object-fit:cover;border-radius:inherit}
.ct strong,.ct small,em{overflow-wrap:anywhere}
a.c:focus-visible{outline:3px solid currentColor;outline-offset:3px}
.c-classic{color:#171717;background:#fff;border-color:rgba(0,0,0,.09);border-radius:6px;box-shadow:0 2px 8px rgba(0,0,0,.1)}
.c-classic .cr{display:grid;grid-template-columns:36px minmax(0,1fr) 36px;gap:10px;min-height:68px;padding:12px 16px}
.c-classic .ic,.c-pill .ic,.c-outline .ic{width:36px;height:36px;border-radius:50%;overflow:hidden}
.c-classic .ct{text-align:center}
.c-classic .ct strong{font-size:15px}
.c-classic .ar{justify-self:end;color:#737373;font-size:23px}
.c-pill{border-radius:999px}
.c-pill .cr{min-height:54px;padding:9px 16px 9px 10px}
.c-outline{border:1.5px solid ${fg};background:transparent;border-radius:12px;box-shadow:none}
.c-outline .cr{min-height:58px;padding:10px 14px}
.c-pill em,.c-outline em{max-width:30%;text-align:center}
section{width:100%;display:flex;flex-direction:column;gap:10px;margin-top:10px}
h2{font-size:15px;font-weight:800;text-align:center;letter-spacing:.01em}
.gl{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.gl figure{position:relative;aspect-ratio:3/4;border-radius:12px;overflow:hidden;background:${surface}}
.gl img{width:100%;height:100%;object-fit:cover;display:block}
.gl.bl img{filter:blur(14px) saturate(1.2);transform:scale(1.15)}
.gl.bl figure:after{content:"";position:absolute;inset:0;background:rgba(0,0,0,.18)}
.gl .lk{position:absolute;inset:0;display:grid;place-items:center;color:#fff;z-index:1;filter:drop-shadow(0 2px 6px rgba(0,0,0,.5))}
.gc{font-size:12.5px;color:${muted};text-align:center}
.ts{display:flex;flex-direction:column;gap:8px}
.ts blockquote{padding:12px 14px;border-radius:14px;background:${surface};border:1px solid ${border};font-size:14px;line-height:1.45}
.ts .st{color:#f5b301;letter-spacing:2px;font-size:13px}
.ts cite{display:block;margin-top:6px;font-style:normal;font-size:12.5px;color:${muted};font-weight:600}
details{border-radius:14px;background:${surface};border:1px solid ${border};padding:0 14px}
summary{cursor:pointer;list-style:none;padding:13px 0;font-weight:700;font-size:14.5px;display:flex;justify-content:space-between;gap:10px}
summary::-webkit-details-marker{display:none}
summary:after{content:"+";color:${accent};font-size:18px;line-height:1}
details[open] summary:after{content:"–"}
details p{padding:0 0 13px;color:${muted};font-size:14px;line-height:1.5;white-space:pre-line}
.so{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:8px}
.so a{width:42px;height:42px;border-radius:50%;display:grid;place-items:center;color:${fg};background:${surface};border:1px solid ${border};transition:transform .15s ease}
footer{margin-top:14px;color:${muted};font-size:12px;text-align:center;white-space:pre-line}
#st{position:fixed;left:50%;bottom:calc(14px + env(safe-area-inset-bottom));transform:translate(-50%,140%);width:calc(100% - 32px);max-width:420px;display:block;text-align:center;text-decoration:none;font-weight:800;font-size:16px;color:#fff;padding:16px;border-radius:16px;background:${accent};box-shadow:0 14px 40px -10px ${accent};transition:transform .3s ease;z-index:5}
#st.on{transform:translate(-50%,0)}
#ag{position:fixed;inset:0;z-index:10;display:grid;place-items:center;padding:24px;background:${t.dark ? 'rgba(5,5,10,.86)' : 'rgba(250,250,250,.9)'};backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px)}
#ag div{max-width:360px;text-align:center;display:flex;flex-direction:column;gap:12px;padding:24px;border-radius:22px;background:${surface};border:1px solid ${border}}
#ag b{font-size:19px}
#ag p{color:${muted};font-size:14px;line-height:1.45}
#ag button,#ag a{font:inherit;font-weight:800;border:0;border-radius:14px;padding:14px;cursor:pointer;text-decoration:none}
#ag button{background:${accent};color:#fff}
#ag a{color:${muted};font-weight:600;padding:6px}
@media (hover:hover){a.c:hover{transform:translateY(-2px)}.so a:hover{transform:translateY(-2px)}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style>
</head>
<body>
<main>
${c.browserHint.enabled ? `<div id="bh"${opts.previa ? '' : ' hidden'}><b aria-hidden="true">↗</b><span>${esc(c.browserHint.text)}</span></div>` : ''}
${c.banner.enabled && c.banner.text ? `<div class="bn">${esc(c.banner.text)}</div>` : ''}
${hero ? `<div class="hero"><img src="${cover}" alt=""></div>` : ''}
<div class="av">${avatar ? `<img src="${avatar}" alt="">` : `<span>${iniciais}</span>`}</div>
<h1>${esc(c.name)}${c.verified ? VERIFICADO(accent) : ''}</h1>
${c.status.enabled && c.status.text ? `<span class="stt">${esc(c.status.text)}</span>` : ''}
${c.bio ? `<p class="bio">${esc(c.bio)}</p>` : ''}
${temFim ? `<div class="cd"><small>${esc(c.countdown.label)}</small><b id="cd">${esc(inicial)}</b></div>` : ''}
${destaques.length ? `<div class="hs">${destaques.map(h => `<div><b>${esc(h.value)}</b><small>${esc(h.label)}</small></div>`).join('')}</div>` : ''}
<div class="cs">${c.cards.map(botao).join('')}</div>
${galeria.length
    ? `<section>${c.gallery.title ? `<h2>${esc(c.gallery.title)}</h2>` : ''}<div class="gl${c.gallery.blur ? ' bl' : ''}">${galeria
      .map(g => `<figure><img src="${img(g)}" alt="" loading="lazy">${c.gallery.blur ? `<span class="lk">${CADEADO}</span>` : ''}</figure>`)
      .join('')}</div>${c.gallery.caption ? `<p class="gc">${esc(c.gallery.caption)}</p>` : ''}</section>`
    : ''}
${depoimentos.length
    ? `<section>${c.testimonials.title ? `<h2>${esc(c.testimonials.title)}</h2>` : ''}<div class="ts">${depoimentos
      .map(r => `<blockquote>${r.stars ? `<div class="st" aria-label="${r.stars} de 5">${'★'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)}</div>` : ''}${esc(r.text)}${r.name ? `<cite>— ${esc(r.name)}</cite>` : ''}</blockquote>`)
      .join('')}</div></section>`
    : ''}
${duvidas.length ? `<section>${c.faq.title ? `<h2>${esc(c.faq.title)}</h2>` : ''}${duvidas.map(f => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</section>` : ''}
${redes.length ? `<nav class="so">${redes.map(s => `<a href="${esc(s.href)}" target="_blank" rel="noopener" aria-label="${ROTULO_REDE[s.k]}"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">${ICONE[s.k]}</svg></a>`).join('')}</nav>` : ''}
${c.footer ? `<footer>${esc(c.footer)}</footer>` : ''}
</main>
${fixoHref && fixo ? `<a id="st" href="${esc(fixoHref)}" target="_blank" rel="noopener" data-k="${esc(fixo.id)}">${esc(c.sticky.text || fixo.title)}</a>` : ''}
${c.ageGate.enabled
    ? `<div id="ag" role="dialog" aria-modal="true" aria-labelledby="ag-t"><div><b id="ag-t">${esc(c.ageGate.title)}</b><p>${esc(c.ageGate.text)}</p><button type="button" id="ag-ok">Tenho 18 anos ou mais</button><a href="https://www.google.com" rel="noopener">Sair</a></div></div>`
    : ''}
${scripts.length ? `<script>${scripts.join('')}</script>` : ''}
</body>
</html>`;
}

/* ── Modelos ─────────────────────────────────────────────────────────────── */

const uid = () => Math.random().toString(36).slice(2, 10);
function card(kind, title, subtitle, badge = '', highlight = false, extra = {}) {
  return { id: uid(), kind, title, subtitle, url: '', badge, image: null, highlight, buttonLayout: null, ...extra };
}

/** Amanhã às 23:59 no fuso do servidor (o do Brasil), em ISO. */
function fimPadrao(agora = new Date()) {
  const d = new Date(agora);
  d.setDate(d.getDate() + 1);
  d.setHours(23, 59, 0, 0);
  return d.toISOString();
}

const FAQ_BASE = [
  { q: 'Como eu entro?', a: 'Toque no botão, você cai direto no grupo/perfil. É rápido.' },
  { q: 'É seguro?', a: 'Sim. O pagamento (se houver) é feito pela própria plataforma.' },
  { q: 'Tem conteúdo novo sempre?', a: 'Sim, postagens novas toda semana.' },
];

function base(extra = {}) {
  return {
    pageTitle: 'Meus links',
    name: 'Seu nome aqui',
    bio: 'Conteúdo exclusivo todos os dias ✨',
    avatar: null,
    verified: true,
    layout: 'profile',
    cover: null,
    theme: { bg: '#0b0b12', bg2: '#1c1030', accent: '#2aabee', dark: true, font: 'sans', buttons: 'solid', buttonLayout: 'card', animatedBg: false, highlightFx: 'pulse' },
    status: { enabled: false, text: '🟢 Online agora' },
    banner: { enabled: false, text: '' },
    countdown: { enabled: false, endsAt: fimPadrao(), label: 'A oferta termina em', endText: 'Encerrada' },
    highlights: { enabled: false, items: [] },
    cards: [],
    gallery: { enabled: false, title: 'Prévia do conteúdo', images: [], blur: true, caption: 'Conteúdo completo liberado no VIP 🔓' },
    testimonials: { enabled: false, title: 'Quem já entrou', items: [] },
    faq: { enabled: false, title: 'Perguntas frequentes', items: [] },
    socials: Object.fromEntries(REDES.map(k => [k, ''])),
    sticky: { enabled: false, text: '', cardId: '' },
    ageGate: { enabled: false, title: 'Conteúdo para maiores de 18 anos', text: 'Ao continuar, você confirma que tem 18 anos ou mais.' },
    browserHint: { enabled: false, text: 'Toque em ••• e escolha “Abrir no navegador” para entrar sem travar.' },
    noindex: true,
    footer: '',
    ...extra,
  };
}
const tema = extra => ({ ...base().theme, ...extra });

const MODELOS = [
  {
    id: 'hero',
    label: 'Capa com foto',
    description: 'Foto grande no topo, botão principal pulsando, prévia, dúvidas e botão fixo.',
    make() {
      const main = card('vip', 'Acessar o VIP agora', 'Tudo liberado, conteúdo novo toda semana', '🔥 VIP', true);
      return base({
        layout: 'hero',
        theme: tema({ bg: '#0d0609', bg2: '#3a0d1d', accent: '#ff3b6b', font: 'display', buttons: 'gradient', animatedBg: true }),
        status: { enabled: true, text: '🟢 Respondo rápido' },
        highlights: { enabled: true, items: [{ value: '+500', label: 'fotos' }, { value: '+120', label: 'vídeos' }, { value: '24h', label: 'no ar' }] },
        cards: [main, card('telegram', 'Prévia grátis no Telegram', 'Veja antes de entrar', 'GRÁTIS')],
        gallery: { enabled: true, title: 'Prévia do conteúdo', images: [], blur: true, caption: 'Conteúdo completo liberado no VIP 🔓' },
        // Desligado de propósito: ligue quando tiver depoimentos reais (o texto é só o ponto de partida).
        testimonials: { enabled: false, title: 'Quem já entrou', items: [{ name: 'Cliente', text: 'Escreva aqui um depoimento real de quem já entrou.', stars: 5 }] },
        faq: { enabled: true, title: 'Perguntas frequentes', items: FAQ_BASE },
        sticky: { enabled: true, text: 'Quero entrar no VIP', cardId: main.id },
      });
    },
  },
  {
    id: 'telegram_privacy',
    label: 'Telegram + Privacy',
    description: 'Dois botões grandes: grupo do Telegram e perfil no Privacy.',
    make: () => base({
      cards: [card('telegram', 'Grupo VIP no Telegram', 'Entre agora — conteúdo novo todo dia', 'GRÁTIS', true), card('privacy', 'Meu Privacy', 'Fotos e vídeos completos')],
    }),
  },
  {
    id: 'telegram',
    label: 'Só Telegram',
    description: 'Um único chamado, direto para o bot ou grupo.',
    make: () => base({
      theme: tema({ bg: '#06131f', bg2: '#0c2a44', accent: '#2aabee' }),
      cards: [card('telegram', 'Entrar no Telegram', 'Toque para abrir o grupo', 'ENTRAR', true)],
      browserHint: { enabled: true, text: 'Toque em ••• e escolha “Abrir no navegador” para o Telegram abrir direto.' },
    }),
  },
  {
    id: 'vip',
    label: 'VIP roxo',
    description: 'Visual premium em roxo, com destaque de acesso VIP.',
    make: () => base({
      theme: tema({ bg: '#12051f', bg2: '#3b0f6b', accent: '#a855f7', font: 'rounded', buttons: 'gradient', animatedBg: true }),
      cards: [card('vip', 'Acesso VIP', 'Tudo liberado, sem censura', '👑 VIP', true), card('telegram', 'Prévia no Telegram', 'Veja antes de assinar')],
    }),
  },
  {
    id: 'promo',
    label: 'Promo / desconto',
    description: 'Faixa de oferta, contagem regressiva e botão de compra.',
    make: () => base({
      theme: tema({ bg: '#1a0505', bg2: '#4a0a0a', accent: '#ef4444', highlightFx: 'shake' }),
      banner: { enabled: true, text: '🔥 50% OFF só hoje' },
      countdown: { enabled: true, endsAt: fimPadrao(), label: 'A oferta termina em', endText: 'Oferta encerrada' },
      cards: [card('vip', 'Garantir meu desconto', 'De R$ 59,90 por R$ 29,90', '-50%', true), card('telegram', 'Tirar dúvidas no Telegram', 'Resposta rápida')],
      faq: { enabled: true, title: 'Dúvidas', items: FAQ_BASE.slice(0, 2) },
    }),
  },
  {
    id: 'glass',
    label: 'Vidro rosa',
    description: 'Botões de vidro sobre um degradê rosa animado, bem moderno.',
    make: () => base({
      theme: tema({ bg: '#1b0716', bg2: '#7a1f5c', accent: '#f472b6', font: 'rounded', buttons: 'glass', animatedBg: true }),
      status: { enabled: true, text: '💖 Novidades toda semana' },
      cards: [card('privacy', 'Meu Privacy', 'Conteúdo completo', 'NOVO', true), card('telegram', 'Canal no Telegram', 'Avisos e prévias'), card('whatsapp', 'Fale comigo', 'Atendimento rápido')],
    }),
  },
  {
    id: 'gold',
    label: 'Dourado',
    description: 'Preto e dourado, fonte elegante, ar de exclusivo.',
    make: () => base({
      theme: tema({ bg: '#0a0806', bg2: '#2b2112', accent: '#d4a64a', font: 'serif', buttons: 'gradient', highlightFx: 'glow' }),
      highlights: { enabled: true, items: [{ value: 'VIP', label: 'acesso total' }, { value: '+300', label: 'conteúdos' }] },
      cards: [card('vip', 'Entrar no clube', 'Acesso exclusivo e limitado', '👑', true), card('telegram', 'Prévia no Telegram', '')],
    }),
  },
  {
    id: 'neon',
    label: 'Neon',
    description: 'Preto com neon ciano, botões em cápsula e brilho constante.',
    make: () => base({
      theme: tema({ bg: '#03060a', bg2: '#06303a', accent: '#22d3ee', font: 'display', buttons: 'glass', buttonLayout: 'pill', animatedBg: true, highlightFx: 'glow' }),
      status: { enabled: true, text: '⚡ Conteúdo novo hoje' },
      cards: [card('vip', 'Acesso completo', 'Libera tudo na hora', 'HOT', true), card('telegram', 'Grupo no Telegram', 'Prévias grátis'), card('instagram', 'Meu Instagram', 'Bastidores')],
    }),
  },
  {
    id: 'lista',
    label: 'Lista clássica',
    description: 'Botões brancos em lista sobre um degradê — o link na bio de sempre.',
    make: () => base({
      verified: false,
      theme: tema({ bg: '#c2185b', bg2: '#ff8a65', accent: '#ffb300', buttonLayout: 'classic' }),
      cards: [card('instagram', 'Instagram', ''), card('telegram', 'Canal no Telegram', ''), card('whatsapp', 'WhatsApp', ''), card('loja', 'Minha loja', '')],
    }),
  },
  {
    id: 'clean',
    label: 'Clean / minimalista',
    description: 'Fundo claro, tipografia elegante, estilo link na bio.',
    make: () => base({
      verified: false,
      theme: tema({ bg: '#fafafa', bg2: '#f1f1f4', accent: '#111827', dark: false, font: 'serif' }),
      cards: [card('link', 'Meu site', 'Conheça o trabalho completo'), card('telegram', 'Canal no Telegram', 'Novidades primeiro por lá'), card('whatsapp', 'Fale comigo', 'Atendimento pelo WhatsApp')],
    }),
  },
];

const TEMPLATES = MODELOS.map(m => m.id);

/** A configuração de partida de um modelo (desconhecido → clean). */
function doModelo(template) {
  return (MODELOS.find(m => m.id === template) || MODELOS[MODELOS.length - 1]).make();
}

/* ── Estatísticas: de onde veio a visita ─────────────────────────────────── */

const ROBOS = /bot|crawl|spider|preview|facebookexternalhit|facebot|whatsapp|telegram|slack|discord|embedly|curl|wget|python|go-http|headless|lighthouse/i;
/** Robôs de prévia de link (WhatsApp, Telegram, Facebook...) não contam como visita. */
const ehRobo = ua => !ua || ROBOS.test(ua);

const ORIGENS = ['instagram', 'tiktok', 'facebook', 'whatsapp', 'telegram', 'x', 'youtube', 'google', 'qrcode', 'direto', 'outro'];

function origemDoNome(v) {
  const s = String(v || '').toLowerCase();
  if (!s) return '';
  if (/^qr/.test(s)) return 'qrcode';
  if (/insta|^ig$/.test(s)) return 'instagram';
  if (/tiktok|^tt$/.test(s)) return 'tiktok';
  if (/face|^fb$|meta/.test(s)) return 'facebook';
  if (/whats|^wa$/.test(s)) return 'whatsapp';
  if (/tele|^tg$/.test(s)) return 'telegram';
  if (/twitter|^x$|^t\.co$/.test(s)) return 'x';
  if (/youtu|^yt$/.test(s)) return 'youtube';
  if (/google/.test(s)) return 'google';
  return 'outro';
}

/** Instagram, TikTok, direto... pelo utm_source, pelo navegador embutido do app ou pelo site de onde veio. */
function origemDaVisita({ ua = '', referer = '', utm = '' } = {}) {
  const pelaUtm = origemDoNome(utm);
  if (pelaUtm) return pelaUtm;
  if (/Instagram/i.test(ua)) return 'instagram';
  if (/musical_ly|BytedanceWebview|TikTok/i.test(ua)) return 'tiktok';
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return 'facebook';
  let host = '';
  try { host = new URL(referer).hostname.replace(/^www\.|^l\.|^lm\.|^m\./, ''); } catch { /* sem referer */ }
  if (!host) return 'direto';
  if (/instagram\.com$/.test(host)) return 'instagram';
  if (/tiktok\.com$/.test(host)) return 'tiktok';
  if (/facebook\.com$|fb\.me$/.test(host)) return 'facebook';
  if (/whatsapp\.com$|wa\.me$/.test(host)) return 'whatsapp';
  if (/t\.me$|telegram\.org$/.test(host)) return 'telegram';
  if (/^t\.co$|twitter\.com$|x\.com$/.test(host)) return 'x';
  if (/youtube\.com$|youtu\.be$/.test(host)) return 'youtube';
  if (/(^|\.)google\./.test(host)) return 'google';
  return 'outro';
}

function dispositivoDe(ua = '') {
  if (/iPad|Tablet/i.test(ua)) return 'tablet';
  if (/Mobi|Android|iPhone|iPod/i.test(ua)) return 'celular';
  return 'computador';
}

module.exports = {
  TEMPLATES, MODELOS, TIPOS_CARD, LAYOUTS_BOTAO, LIMITES, REDES, ORIGENS,
  doModelo, normalizarConfig, construirHtml, imagensDaConfig,
  urlSegura, imagemSegura, ehRobo, origemDaVisita, dispositivoDe, fimPadrao,
};
