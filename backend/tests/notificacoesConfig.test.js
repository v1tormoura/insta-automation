'use strict';

/**
 * PUT /notificacoes/config — validação dos modelos de mensagem.
 *
 * Cobre o bug real: a migração 016 apagou o aviso "resumo" (Resumo do dia) de
 * `ativos`/`notificacoes`, mas não de dentro de `mensagens` de quem já tinha
 * salvo um modelo para ele. Esse `mensagens.resumo` órfão fica para sempre no
 * registro, a rota valida TODOS os tipos em `mensagens` a cada salvamento, e
 * um tipo que não existe mais cai na validação sem tipo reconhecido (contra o
 * dicionário inteiro) — que rejeita `{{viewsStories}}`, variável que só fazia
 * sentido naquele aviso extinto. Resultado: ninguém mais consegue salvar
 * NADA em Notificações, porque o salvamento sempre reenvia o `mensagens`
 * inteiro (órfão incluso) de volta pra validação.
 */

const banco = require('./helpers/banco');
const { chamarRota } = require('./helpers/rota');
const settings = require('../src/repos/settings');
const thresholds = require('../src/services/smartActivity/thresholds');
const notificacoesRoutes = require('../src/routes/notificacoesRoutes');

const CHAVE = thresholds.chaveDo(banco.DONO_ID);

beforeEach(async () => {
  await banco.limpar();
});

async function salvar(mensagens) {
  return chamarRota(notificacoesRoutes, 'put', '/config', {
    user: { id: banco.DONO_ID },
    body: { mensagens },
  });
}

describe('mensagens com tipo que não existe mais', () => {
  test('um `resumo` órfão (pré-016) não trava o salvamento dos outros tipos', async () => {
    const { code, corpo } = await salvar({
      resumo: { titulo: 'Resumo do dia', mensagem: '@{{username}} teve {{viewsStories}} views nos stories hoje.' },
      storyViews: { titulo: 'Bombou', mensagem: '@{{username}} chegou a {{views}}.' },
    });

    expect(code).toBe(200);
    expect(corpo.ok).toBe(true);
  });

  test('o tipo extinto é descartado do que fica gravado', async () => {
    await salvar({
      resumo: { titulo: 'Resumo do dia', mensagem: '{{viewsStories}}' },
      storyViews: { titulo: 'Bombou', mensagem: '@{{username}} chegou a {{views}}.' },
    });

    const valor = await settings.ler(CHAVE);
    expect(valor.mensagens.resumo).toBeUndefined();
    expect(valor.mensagens.storyViews.titulo).toBe('Bombou');
  });

  test('uma variável realmente inválida num tipo atual continua rejeitada', async () => {
    const { code, corpo } = await salvar({
      storyViews: { titulo: 'Bombou', mensagem: '@{{username}} chegou a {{presas}}.' },
    });

    expect(code).toBe(400);
    expect(corpo.code).toBe('VARIAVEL_INVALIDA');
    expect(corpo.detalhes).toEqual(['storyViews.mensagem: presas']);
  });

  test('um `resumo` órfão junto de uma variável inválida de verdade: só a de verdade é reportada', async () => {
    const { code, corpo } = await salvar({
      resumo: { titulo: 'Resumo do dia', mensagem: '{{viewsStories}}' },
      storyViews: { titulo: 'Bombou', mensagem: '@{{username}} chegou a {{presas}}.' },
    });

    expect(code).toBe(400);
    expect(corpo.detalhes).toEqual(['storyViews.mensagem: presas']);
  });
});
