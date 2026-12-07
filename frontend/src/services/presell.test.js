import { describe, expect, test } from 'vitest';
import {
  limparSlug, problemaSlug, novoCard, TIPOS_CARD, PALETAS, urlSegura, mover, nomeDoArquivo,
  comMarcadores, paraCampoDeData, doCampoDeData, variacao,
} from './presell';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const JPG = 'data:image/jpeg;base64,/9j/4AAQ';

describe('presell — contas da tela', () => {
  test('limpa o endereço digitado', () => {
    expect(limparSlug('Minha Página VIP!')).toBe('minha-pagina-vip-');
    expect(limparSlug('  --Olá, Mundo')).toBe('ola-mundo');
    expect(limparSlug('AÇÃO 2026')).toBe('acao-2026');
  });

  test('aponta o problema do endereço (de 3 a 48)', () => {
    expect(problemaSlug('')).toMatch(/Escolha/);
    expect(problemaSlug('ab')).toMatch(/3 caracteres/);
    expect(problemaSlug('-abc')).toMatch(/hífen/);
    expect(problemaSlug('abc-')).toMatch(/hífen/);
    expect(problemaSlug('minha-bio')).toBe('');
  });

  test('link: só http(s), sem protocolo vira https', () => {
    expect(urlSegura('t.me/x')).toBe('https://t.me/x');
    expect(urlSegura('javascript:alert(1)')).toBeNull();
    expect(urlSegura('')).toBeNull();
    expect(urlSegura('oi')).toBeNull();
  });

  test('botão novo nasce do tipo escolhido, com id', () => {
    const c = novoCard('telegram');
    expect(c).toMatchObject({ kind: 'telegram', title: 'Telegram', url: '', highlight: false, image: null });
    expect(c.id).toMatch(/^[a-z0-9]{1,8}$/);
    expect(novoCard('xx').kind).toBe('link');
    expect(TIPOS_CARD.map(t => t.id)).toContain('instagram');
    expect(PALETAS.length).toBeGreaterThanOrEqual(10);
  });

  test('mover troca com o vizinho e respeita as pontas', () => {
    expect(mover([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(mover([1, 2, 3], 2, -1)).toEqual([1, 3, 2]);
    expect(mover([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
  });

  test('nome do arquivo baixado', () => {
    expect(nomeDoArquivo('Minha Página VIP')).toBe('minha-pagina-vip.html');
    expect(nomeDoArquivo('')).toBe('pagina.html');
  });

  test('prévia troca as imagens por marcadores e devolve as imagens no HTML', () => {
    const cfg = { avatar: PNG, cover: null, cards: [{ id: 'a', image: JPG }, { id: 'b', image: PNG }], gallery: { images: [JPG] } };
    const { config, trocar } = comMarcadores(cfg);
    expect(JSON.stringify(config)).not.toContain('iVBOR');
    expect(config.avatar).toBe('data:image/png;base64,NXIMG0Z');
    expect(config.cards[1].image).toBe('data:image/png;base64,NXIMG0Z'); // a mesma imagem, o mesmo marcador
    expect(config.cards[0].image).toBe('data:image/png;base64,NXIMG1Z');
    const html = trocar(`<img src="${config.avatar}"><img src="${config.gallery.images[0]}">`);
    expect(html).toBe(`<img src="${PNG}"><img src="${JPG}">`);
    expect(cfg.avatar).toBe(PNG); // a configuração original não muda
  });

  test('data da contagem: campo (hora local) ↔ ISO', () => {
    const iso = doCampoDeData('2026-12-08T23:59');
    expect(iso).toMatch(/Z$/);
    expect(paraCampoDeData(iso)).toBe('2026-12-08T23:59');
    expect(paraCampoDeData('xx')).toBe('');
  });

  test('variação entre períodos', () => {
    expect(variacao(150, 100)).toBe(50);
    expect(variacao(0, 0)).toBe(0);
    expect(variacao(5, 0)).toBeNull();
  });
});
