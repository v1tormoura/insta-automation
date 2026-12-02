import { describe, expect, test } from 'vitest';
import { limparSlug, problemaSlug, novoCard, TIPOS_CARD, MODELOS } from './presell';

describe('presell — contas da tela', () => {
  test('limpa o endereço digitado', () => {
    expect(limparSlug('Minha Página VIP!')).toBe('minha-pagina-vip');
    expect(limparSlug('  --Olá, Mundo--  ')).toBe('ola-mundo');
    expect(limparSlug('AÇÃO 2026')).toBe('acao-2026');
  });

  test('aponta o problema do endereço', () => {
    expect(problemaSlug('')).toMatch(/Escolha/);
    expect(problemaSlug('ab')).toMatch(/3 caracteres/);
    expect(problemaSlug('-abc')).toMatch(/hífen/);
    expect(problemaSlug('minha-bio')).toBe('');
  });

  test('botão novo nasce do tipo escolhido, com id', () => {
    const c = novoCard('telegram');
    expect(c).toMatchObject({ kind: 'telegram', title: 'Telegram', url: '', highlight: false });
    expect(c.id).toMatch(/^[a-z0-9]{1,8}$/);
    expect(novoCard('xx').kind).toBe('link');
  });

  test('3 modelos e 5 tipos de botão', () => {
    expect(MODELOS.map(m => m.id)).toEqual(['clean', 'telegram_privacy', 'vip']);
    expect(TIPOS_CARD).toHaveLength(5);
  });
});
