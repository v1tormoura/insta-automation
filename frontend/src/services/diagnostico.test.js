import { describe, expect, test } from 'vitest';
import { problemas, testeEmTexto } from './diagnostico';

const conta = (extra = {}) => ({
  id: 1, username: 'ana', conectada: true,
  seguidores: { agora: 500, base: { dia: '2026-12-07', seguidores: 490 } },
  stories: { noArAgora: 1, viewsCalculadasHoje: 30, itens: [{ metaAgora: { pedido: 'views,reach', meta: { views: 30 } } }] },
  ...extra,
});
const dados = (contas, envios = {}) => ({ contas, envios: { dominio: { publicUrl: 'https://d.ex/api', ipv6: [], respondePeloEnderecoPublico: { ok: true } }, ...envios } });

describe('problemas do Diagnóstico', () => {
  test('domínio falha e IP funciona: erro com a causa (AAAA) e o plano B', () => {
    const d = dados([conta()]);
    d.envios.dominio.ipv6 = ['2001:db8::1'];
    const t = { conta: 'ana', dominio: { estado: 'ERROR', status: 'Error', servidorBaixa: { ok: true } }, ip: { estado: 'FINISHED', servidorBaixa: { ok: true } } };
    const [p] = problemas(d, t);
    expect(p.nivel).toBe('erro');
    expect(p.titulo).toMatch(/NÃO consegue baixar arquivos pelo domínio — mas consegue pelo IP/);
    expect(p.detalhe).toMatch(/já vão pelo IP automaticamente/);
    expect(p.detalhe).toMatch(/apague o registro AAAA/);
    expect(p.detalhe).toMatch(/2001:db8::1/);
  });

  test('os dois falham e nem o servidor baixa: manda rodar o deploy', () => {
    const t = { conta: 'ana', dominio: { estado: 'ERROR', servidorBaixa: { ok: false, erro: 'ECONNREFUSED' } }, ip: { estado: 'ERROR' } };
    const [p] = problemas(dados([conta()]), t);
    expect(p.titulo).toMatch(/nem pelo domínio, nem pelo IP/);
    expect(p.detalhe).toMatch(/deploy\.sh/);
  });

  test('tudo certo: um só "nenhum problema" além do ok do teste', () => {
    const t = { conta: 'ana', dominio: { estado: 'FINISHED', segundos: 4 }, ip: { estado: 'FINISHED' } };
    const lista = problemas(dados([conta()]), t);
    expect(lista.every(i => i.nivel === 'ok')).toBe(true);
    expect(lista.map(i => i.titulo)).toContain('Nenhum problema encontrado');
  });

  test('nenhum story no ar: explica que o zero está certo', () => {
    const c = conta({ stories: { noArAgora: 0, viewsCalculadasHoje: 0, itens: [] } });
    const lista = problemas(dados([c]), null);
    expect(lista.find(i => /Nenhuma conta tem story no ar/.test(i.titulo))).toBeTruthy();
  });

  test('Meta tem views de story e o painel não somou: oferece ler agora', () => {
    const c = conta({ stories: { noArAgora: 2, viewsCalculadasHoje: 0, itens: [{ metaAgora: { pedido: 'views,reach', meta: { views: 80 } } }] } });
    const p = problemas(dados([c]), null).find(i => i.acao === 'ler');
    expect(p.detalhe).toMatch(/@ana \(80 na Meta\)/);
  });

  test('métricas de story recusadas, melhor post divergente, seguidores despencaram, conta fora', () => {
    const a = conta({
      stories: { noArAgora: 1, viewsCalculadasHoje: 0, itens: [{ metaAgora: { pedido: null, recusas: ['views,reach: 10 sem permissão'] } }] },
      melhorPost: { viewsUsadas: 1000, metaAgora: { meta: { views: 5000 } } },
      seguidores: { agora: 87, base: { dia: '2026-12-07', seguidores: 499 } },
    });
    const b = { id: 2, username: 'bia', conectada: false, seguidores: { agora: 412 } };
    const titulos = problemas(dados([a, b]), null).map(i => i.titulo).join('\n');
    expect(titulos).toMatch(/1 conta desconectada/);
    expect(titulos).toMatch(/@ana: a Meta recusou as métricas dos stories/);
    expect(titulos).toMatch(/Views do melhor post diferentes da Meta/);
    expect(titulos).toMatch(/@ana: seguidores caíram de 499 para 87/);
    expect(problemas(dados([a, b]), null)[0].detalhe).toMatch(/os 412 seguidores delas saem do total do Dashboard/);
  });

  test('erros dos envios agrupados pela mensagem', () => {
    const d = dados([conta()], {
      ultimos: [
        { status: 'erro', error: '@ana: A Meta recusou o arquivo: ERROR' },
        { status: 'erro', error: '@bia: A Meta recusou o arquivo: ERROR' },
        { status: 'publicado', error: null },
      ],
    });
    const p = problemas(d, null).find(i => /envios recentes com erro/.test(i.titulo));
    expect(p).toMatchObject({ titulo: '2 envios recentes com erro', detalhe: 'A Meta recusou o arquivo: ERROR' });
  });

  test('o teste em texto para o relatório', () => {
    const t = { conta: 'ana', dominio: { estado: 'ERROR', url: 'https://d/x', servidorBaixa: { ok: true } }, ip: { estado: 'FINISHED', segundos: 3, url: 'http://1.2.3.4/x', servidorBaixa: { ok: true } } };
    expect(testeEmTexto(t)).toMatch(/domínio ERROR · servidor baixa: sim · https:\/\/d\/x\n {4}IP FINISHED em 3s/);
  });
});
