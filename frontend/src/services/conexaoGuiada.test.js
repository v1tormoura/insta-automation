import { describe, test, expect } from 'vitest';
import { comecaSozinho, contaValida, montarLinkGuiado, SEGUNDOS_ATE_CONECTAR } from './conexaoGuiada.js';

/**
 * O link guiado.
 *
 * ── Por que ele existe
 *
 * Enquanto o app da Meta está em desenvolvimento, só conta com papel de
 * TESTADOR consegue autorizá-lo. O link de autorização cru cai direto no
 * Instagram, e ali a conta que não é testadora recebe um erro que não diz o que
 * faltou. O link guiado aponta para uma página nossa que mostra os dois passos
 * na ordem certa.
 *
 * ── O que quebra calado aqui
 *
 *   `state` com texto de fora   → vai numa requisição e volta assinado pelo
 *                                 servidor; id inventado falha no callback, e o
 *                                 sintoma não se liga ao endereço colado
 *   origem de variável de amb.  → um build servido de outro domínio mandaria a
 *                                 pessoa para localhost
 *   `app=` vazio na URL         → o servidor procuraria um MetaApp de id vazio
 *                                 em vez de usar o padrão
 */

describe('o que pode virar state de OAuth', () => {
  test('UUID passa como veio', () => {
    const id = '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b';
    expect(contaValida(id)).toBe(id);
    expect(contaValida(id.toUpperCase())).toBe(id.toUpperCase());
  });

  test('conta nova é o padrão', () => {
    expect(contaValida('new')).toBe('new');
    expect(contaValida('')).toBe('new');
    expect(contaValida('   ')).toBe('new');
    expect(contaValida(null)).toBe('new');
    expect(contaValida(undefined)).toBe('new');
  });

  test('o que não é UUID cai em new, não passa adiante', () => {
    /* Cai em vez de lançar: no pior caso a pessoa conecta uma conta a mais, em
       vez de a tela não abrir. */
    for (const v of [
      'admin', '../../etc/passwd', '<script>', '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6',   // curto
      '64b000000000000000000001', 'zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz', 42, {}, [],
    ]) {
      expect(contaValida(v)).toBe('new');
    }
  });

  test('id com caractere fora do hexa não passa', () => {
    /* 24 caracteres, mas com um 'g' — comprimento certo não é validação. */
    expect(contaValida('64b00000000000000000000g')).toBe('new');
  });
});

describe('o endereço da página guiada', () => {
  const ORIGEM = 'https://instaflow.pro';

  test('aponta para /conectar na mesma origem', () => {
    expect(montarLinkGuiado(ORIGEM, 'new')).toBe('https://instaflow.pro/conectar?conta=new');
  });

  test('carrega a conta a reconectar', () => {
    const id = '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b';
    expect(montarLinkGuiado(ORIGEM, id)).toContain(`conta=${id}`);
  });

  test('id inventado não chega ao link', () => {
    expect(montarLinkGuiado(ORIGEM, '../../admin')).toBe('https://instaflow.pro/conectar?conta=new');
  });

  test('o App só entra quando existe', () => {
    /* `app=` vazio faria o servidor procurar um MetaApp de id vazio em vez de
       cair no padrão. */
    expect(montarLinkGuiado(ORIGEM, 'new', '')).not.toContain('app=');
    expect(montarLinkGuiado(ORIGEM, 'new', '   ')).not.toContain('app=');
    expect(montarLinkGuiado(ORIGEM, 'new', null)).not.toContain('app=');
    expect(montarLinkGuiado(ORIGEM, 'new', 'abc123')).toContain('app=abc123');
  });

  test('barra sobrando na origem não vira barra dupla', () => {
    expect(montarLinkGuiado('https://instaflow.pro/', 'new')).toBe('https://instaflow.pro/conectar?conta=new');
  });

  test('funciona em localhost com porta', () => {
    /* É como a tela é acessada em desenvolvimento. */
    expect(montarLinkGuiado('http://localhost:5200', 'new')).toBe('http://localhost:5200/conectar?conta=new');
  });

  test('o link é sempre absoluto — vai ser colado em outro navegador', () => {
    /* Um caminho relativo colado noutro navegador não resolve para nada. */
    const link = montarLinkGuiado(ORIGEM, 'new', 'a1');
    expect(link.startsWith('http')).toBe(true);
    expect(() => new URL(link)).not.toThrow();
  });
});

describe('montarLinkGuiado — o dono', () => {
  test('o dono assinado vai no link, e sem ele o link sai como antes', () => {
    expect(montarLinkGuiado('https://instaflow.pro', 'new', '', 'abc~123~ff')).toContain('d=abc%7E123%7Eff');
    expect(montarLinkGuiado('https://instaflow.pro', 'new')).not.toContain('d=');
  });
});

describe('quando a página guiada conecta sozinha', () => {
  /* O link é colado por uma automação, uma conta por vez. O passo 2 da tela e o
     atalho "Conectar direto" sempre chamaram a mesma função com os mesmos
     argumentos: o clique entre eles não escolhia nada, só exigia alguém ali.

     ── O que quebra calado aqui

       começar sem dono          → não há painel para onde mandar a conta, e a
                                   autorização gastaria um `state` à toa
       começar depois do `ok`    → a tela de "conta conectada" viraria um
                                   redirecionamento, conectando de novo
       ignorar `passos=1`        → recarregar recomeçaria a contagem por cima
                                   de quem acabou de pedir para parar */

  test('link do painel: começa sozinho', () => {
    expect(comecaSozinho({ dono: 'dono:abc.sig' })).toBe(true);
  });

  test('sem dono não começa — não há para onde conectar', () => {
    expect(comecaSozinho({})).toBe(false);
    expect(comecaSozinho({ dono: '' })).toBe(false);
    expect(comecaSozinho({ dono: '   ' })).toBe(false);
    expect(comecaSozinho()).toBe(false);
  });

  test('conta já conectada não reconecta', () => {
    expect(comecaSozinho({ dono: 'dono:abc.sig', ok: 'perfil_teste' })).toBe(false);
  });

  test('quem cancelou fica nos passos, inclusive ao recarregar', () => {
    expect(comecaSozinho({ dono: 'dono:abc.sig', passos: '1' })).toBe(false);
    /* Qualquer outro valor não é o cancelamento que a tela grava. */
    expect(comecaSozinho({ dono: 'dono:abc.sig', passos: '2' })).toBe(true);
    expect(comecaSozinho({ dono: 'dono:abc.sig', passos: '' })).toBe(true);
  });

  test('a contagem é visível, não instantânea', () => {
    /* Zero não deixaria ninguém dizer "preciso aceitar o convite primeiro". */
    expect(SEGUNDOS_ATE_CONECTAR).toBeGreaterThan(0);
    expect(SEGUNDOS_ATE_CONECTAR).toBeLessThanOrEqual(10);
  });
});
