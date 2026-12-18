'use strict';

const router = require('express').Router();
const { sql } = require('../db');
const settings = require('../repos/settings');
const thresholds = require('../services/smartActivity/thresholds');
const templates = require('../services/smartActivity/templates');
const detector = require('../services/smartActivity/detector');
const { soAdmin } = require('../middleware/auth');

/**
 * Central de Notificações — leitura, marcação e configuração.
 *
 * Não existe rota que CRIE notificação. Elas nascem da detecção de marcos, que
 * é consequência da métrica ter subido — abrir um endpoint de criação daria a
 * qualquer chamador o poder de forjar conquista, e o histórico deixaria de ser
 * um registro do que aconteceu.
 */

/** Lista, mais recentes primeiro. */
router.get('/', async (req, res) => {
  const limite = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
  const apenasNaoLidas = req.query.naoLidas === '1';
  const [itens, [{ naoLidas }]] = await Promise.all([
    sql`select * from notificacoes where usuario_id = ${req.user.id} ${apenasNaoLidas ? sql`and lida_em is null` : sql``}
        order by criada_em desc limit ${limite}`,
    sql`select count(*) as nao_lidas from notificacoes where usuario_id = ${req.user.id} and lida_em is null`,
  ]);
  res.json({ itens, naoLidas });
});

/** Marca uma como lida. */
router.patch('/:id/lida', async (req, res) => {
  const { ehUuid } = require('../db');
  if (!ehUuid(req.params.id)) return res.json({ ok: true, alterou: false });
  const r = await sql`update notificacoes set lida_em = now()
                      where id = ${req.params.id} and usuario_id = ${req.user.id} and lida_em is null`;
  res.json({ ok: true, alterou: r.count > 0 });
});

/** Marca todas. */
router.post('/lidas', async (req, res) => {
  const r = await sql`update notificacoes set lida_em = now() where usuario_id = ${req.user.id} and lida_em is null`;
  res.json({ ok: true, marcadas: r.count });
});

/** Apaga só as JÁ LIDAS: o que ainda não foi visto não pode sumir por um clique de limpeza. */
router.delete('/lidas', async (req, res) => {
  const r = await sql`delete from notificacoes where usuario_id = ${req.user.id} and lida_em is not null`;
  res.json({ ok: true, apagadas: r.count });
});

/** Configuração efetiva + as variáveis que o editor pode oferecer. */
router.get('/config', async (req, res) => {
  try {
    const cfg = await thresholds.carregar(req.user.id);
    res.json({
      ...cfg,
      variaveis: templates.VARIAVEIS,
      /* Por tipo, porque `{{presas}}` num aviso de story nunca teria valor e
         sairia como marcador literal na tela. O editor lista só o que aquele
         aviso sabe preencher. */
      variaveisPorTipo: templates.VARIAVEIS_POR_TIPO,
      tiposDeSistema: templates.TIPOS_DE_SISTEMA,
      /* Os valores de exemplo viajam junto para a prévia poder ser local — ela
         acompanha cada tecla, e uma ida ao servidor por caractere seria uma
         requisição a cada letra digitada. */
      exemplos: templates.EXEMPLOS,
      exemplosPorTipo: templates.EXEMPLOS_POR_TIPO,
      modelosPadrao: templates.PADRAO,
    });
  } catch (err) {
    res.status(500).json({ error: err.message, code: 'CONFIG_ERRO' });
  }
});

/**
 * Grava configuração.
 *
 * Os modelos são VALIDADOS aqui, não só no editor. Uma variável inexistente
 * salva por engano vira `{{typo}}` literal em toda notificação futura, e o
 * lugar de barrar isso é onde o dado entra — o editor pode ser contornado, a
 * rota não.
 */
router.put('/config', async (req, res) => {
  try {
    const { thresholds: marcos, ativos, exibicao, mensagens } = req.body || {};

    /* Filtra para os tipos que ainda existem antes de validar e gravar. Sem
       isso, um tipo removido (ex.: "resumo", apagado na migração 016) que
       ficou esquecido dentro de `mensagens` de quem já tinha salvo trava TODO
       salvamento futuro pra sempre — a validação cai no dicionário inteiro
       (sem tipo reconhecido) e rejeita variáveis que só existiam naquele
       aviso extinto. Descartar aqui também limpa o lixo do registro salvo. */
    const mensagensValidas = mensagens && typeof mensagens === 'object'
      ? Object.fromEntries(Object.entries(mensagens).filter(([metrica]) => templates.VARIAVEIS_POR_TIPO[metrica]))
      : mensagens;

    if (mensagensValidas && typeof mensagensValidas === 'object') {
      const invalidas = [];
      for (const [metrica, modelo] of Object.entries(mensagensValidas)) {
        for (const campo of ['titulo', 'mensagem']) {
          /* Valida contra as variáveis DAQUELE aviso, não contra o dicionário
             inteiro. `{{presas}}` existe no sistema e não existe num aviso de
             story: aprovar aqui deixaria o marcador literal sair na tela, que
             é justamente o que esta validação existe para impedir. */
          const ruins = templates.validar(modelo?.[campo], metrica);
          if (ruins.length) invalidas.push(`${metrica}.${campo}: ${ruins.join(', ')}`);
        }
      }
      if (invalidas.length) {
        return res.status(400).json({
          error: 'Variáveis desconhecidas no modelo.',
          code: 'VARIAVEL_INVALIDA',
          detalhes: invalidas,
          disponiveis: Object.keys(templates.VARIAVEIS),
          porTipo: templates.VARIAVEIS_POR_TIPO,
        });
      }
    }

    // Marcos precisam ser números crescentes: uma lista fora de ordem faria a
    // detecção pular marcos sem que ninguém entendesse por quê. Lista vazia é
    // gravada (desliga a métrica). O modo contínuo é gravado normalizado;
    // contínuo inválido (passo 0, "a partir de" vazio) é ignorado, não gravado.
    const marcosLimpos = {};
    for (const [k, v] of Object.entries(marcos || {})) {
      if (Array.isArray(v)) {
        marcosLimpos[k] = [...new Set(v.map(Number).filter(n => Number.isFinite(n) && n > 0))]
          .sort((a, b) => a - b);
        continue;
      }
      const regra = thresholds.normalizarRegra(v);
      if (regra?.modo === 'continuo') marcosLimpos[k] = { modo: 'continuo', aPartirDe: regra.aPartirDe, passo: regra.passo };
    }

    const atual = (await settings.ler(thresholds.chaveDo(req.user.id))) || {};
    const valor = {
      ...atual,
      ...(Object.keys(marcosLimpos).length ? { thresholds: marcosLimpos } : {}),
      ...(ativos   ? { ativos }   : {}),
      ...(exibicao ? { exibicao } : {}),
      ...(mensagensValidas ? { mensagens: mensagensValidas } : {}),
    };

    await settings.gravar(thresholds.chaveDo(req.user.id), valor);
    res.json({ ok: true, config: await thresholds.carregar(req.user.id) });
  } catch (err) {
    res.status(500).json({ error: err.message, code: 'CONFIG_ERRO' });
  }
});

/**
 * Variáveis de exemplo para um tipo de aviso.
 *
 * Os avisos de sistema não têm conta nem insight — os números vêm do vigia, e
 * `contexto()` não sabe montá-los. Então: `contexto()` para os de métrica, e
 * `EXEMPLOS` para os do sistema. Um só lugar monta isso, usado pela prévia e
 * pelo teste no aparelho, para os dois não divergirem.
 */
function varsDeExemplo(tipo) {
  if (templates.TIPOS_DE_SISTEMA.includes(tipo)) {
    return { ...templates.EXEMPLOS };
  }
  if (templates.EXEMPLOS_POR_TIPO[tipo]) return { ...templates.EXEMPLOS, ...templates.EXEMPLOS_POR_TIPO[tipo] };
  return {
    /* Por baixo: publicacoes/contas/viewsStories/porConta (resumo) e erro
       (erroPublicacao) — variáveis que `contexto()` não sabe montar porque
       não vêm de um insight. `contexto()` por cima sobrescreve o que ela
       de fato calcula (account, username, time…), então nenhum dos dois
       lados perde o que só ele sabe preencher. */
    ...templates.EXEMPLOS,
    ...templates.contexto({
      conta: { username: 'oliviapaganini' },
      insight: { igMediaId: '178551331', mediaType: 'STORY', likeCount: 87,
                 commentsCount: 12, shareCount: 4, reach: 940,
                 postedAt: new Date(Date.now() - 2 * 3600 * 1000) },
      threshold: 1000, valor: 1024, metricType: tipo,
    }),
  };
}

/** Prévia do modelo com dados de exemplo — alimenta o preview ao vivo. */
router.post('/preview', (req, res) => {
  const { titulo, mensagem, metricType = 'storyViews' } = req.body || {};
  const invalidas = [
    ...templates.validar(titulo, metricType),
    ...templates.validar(mensagem, metricType),
  ];

  const vars = varsDeExemplo(metricType);

  res.json({
    titulo: templates.render(titulo, vars),
    mensagem: templates.render(mensagem, vars),
    invalidas: [...new Set(invalidas)],
  });
});

/**
 * Semeia os tetos sem notificar.
 *
 * Existe como rota porque a primeira execução precisa acontecer uma vez, de
 * forma deliberada — e ligar o módulo numa base com histórico sem semear
 * despejaria centenas de avisos sobre coisas de semanas atrás.
 */
router.post('/semear', soAdmin, async (_req, res) => {
  try {
    res.json(await detector.semear());
  } catch (err) {
    res.status(500).json({ error: err.message, code: 'SEMEAR_ERRO' });
  }
});

/* ── Web Push ─────────────────────────────────────────────────────────────
   A chave PÚBLICA vai para o navegador — é assim que o VAPID funciona: ela
   identifica o servidor para o serviço de push. A privada nunca sai daqui. */
router.get('/push/chave-publica', (_req, res) => {
  const webPush = require('../services/smartActivity/webPush');
  res.json({ chave: webPush.chavePublica(), disponivel: webPush.disponivel() });
});

router.post('/push/inscrever', async (req, res) => {
  try {
    const webPush = require('../services/smartActivity/webPush');
    res.json(await webPush.inscrever(req.body || {}, req.user.id));
  } catch (err) {
    const codigo = err.code === 'INSCRICAO_INVALIDA' ? 400 : 500;
    res.status(codigo).json({ error: err.message, code: err.code || 'PUSH_ERRO' });
  }
});

/**
 * Envia um aviso de TESTE aos aparelhos inscritos.
 *
 * ── Por que ele não grava nada
 *
 * O comentário no topo deste arquivo diz que não existe rota que CRIE
 * notificação, e continua valendo: um endpoint de criação daria a qualquer
 * chamador o poder de forjar conquista, e o histórico deixaria de ser um
 * registro do que aconteceu.
 *
 * Este envia sem persistir. A distinção é exatamente essa: ele exercita a
 * ENTREGA — chave VAPID, inscrição do aparelho, service worker, permissão do
 * navegador — sem inventar um marco que ninguém atingiu. A central continua
 * mostrando só o que aconteceu de verdade.
 *
 * ── Por que ele precisa existir
 *
 * Sem isto, a única forma de saber se o push funciona é esperar um marco real.
 * Quem acabou de ligar o aviso no celular fica sem resposta por horas, e se
 * algo estiver errado — permissão negada, iOS sem o app na tela de início,
 * inscrição de um aparelho que já não existe — a descoberta vem tarde e sem
 * relação aparente com o que foi feito.
 */
router.post('/push/testar', async (req, res) => {
  try {
    const webPush = require('../services/smartActivity/webPush');
    if (!webPush.disponivel()) {
      return res.status(400).json({
        error: 'O servidor não tem chaves VAPID configuradas.',
        code: 'SEM_VAPID',
      });
    }

    /* Qual aviso testar, e com qual texto.

       Antes era sempre `storyViews`, e com o texto JÁ SALVO. Isso deixava duas
       perguntas sem resposta: "o meu aviso de alcance está certo?" e "como vai
       ficar o texto que acabei de escrever?". A segunda é a mais frequente —
       ninguém quer salvar para descobrir que a frase ficou ruim.

       `modelo` vindo do corpo tem precedência sobre o gravado, justamente para
       o editor poder testar rascunho. Só os campos enviados: um título
       rascunhado com a mensagem salva é um teste legítimo. */
    /* A lista vem de `PADRAO`, não escrita à mão: quando um aviso novo ganha
       modelo, ele fica testável no mesmo commit. A lista fixa de três era o
       motivo de os avisos do sistema não poderem ser testados no aparelho. */
    const pedida = req.body?.metrica;
    const metrica = (typeof pedida === 'string'
      && Object.prototype.hasOwnProperty.call(templates.PADRAO, pedida))
      ? pedida
      : 'storyViews';

    const cfg = await thresholds.carregar(req.user.id);
    /* `modeloDe` e não `mensagens[metrica] || PADRAO[metrica]`: quem salvou só
       o título tem `mensagem` vazia no gravado, e o `||` escolheria o objeto
       inteiro do painel — o teste sairia sem mensagem. `modeloDe` completa
       campo por campo. */
    const salvo = templates.modeloDe(metrica, cfg.mensagens);
    const rascunho = req.body?.modelo || {};
    const modelo = {
      titulo:   rascunho.titulo   ?? salvo.titulo,
      mensagem: rascunho.mensagem ?? salvo.mensagem,
      tema:     rascunho.tema     ?? salvo.tema,
    };

    const vars = varsDeExemplo(metrica);

    /* Usa o MODELO CONFIGURADO, não um texto fixo. Assim o teste também
       responde "a minha mensagem editada está certa?" — que é a segunda
       pergunta de quem acabou de mexer no editor. */
    const r = await webPush.enviar({
      id:       'teste',
      usuarioId: req.user.id,
      titulo:   templates.render(modelo.titulo, vars),
      mensagem: templates.render(modelo.mensagem, vars),
      tema:     modelo.tema || 'story',
      username: 'sua_conta',
      teste:    true,
    });

    /* O nome do aviso volta junto. Com três testes possíveis, "Enviado para 2
       aparelhos" não diz QUAL chegou — e quem está calibrando três mensagens
       precisa saber a qual delas o que apareceu no celular corresponde. */
    const NOMES = {
      contaViews: 'Views da conta', storyViews: 'Stories', contentViews: 'Conteúdo', reach: 'Alcance', postPublicado: 'Publicado',
      sessoes: 'Contas sem conectar', fila: 'Fila presa', erros: 'Erros do dia',
      normalizado: 'Voltou ao normal',
    };

    res.json({
      ...r,
      metrica,
      aviso: NOMES[metrica],
      mensagem: r.enviados
        ? `Aviso de ${NOMES[metrica]} enviado para ${r.enviados} aparelho(s).`
        : 'Nenhum aparelho inscrito — ligue o aviso no aparelho antes de testar.',
    });
  } catch (err) {
    res.status(500).json({ error: err.message, code: 'TESTE_ERRO' });
  }
});

/**
 * O servidor conhece ESTE aparelho?
 *
 * O interruptor da tela é local; a inscrição vive no banco e pode ter sido
 * apagada quando o serviço de push a deu como morta (404/410). Sem esta
 * consulta, "ligado" na tela e "nada chega" no aparelho não tinham como ser
 * explicados juntos.
 */
router.get('/push/estado', async (req, res) => {
  const endpoint = String(req.query.endpoint || '');
  if (!endpoint) return res.status(400).json({ error: 'endpoint obrigatório', code: 'SEM_ENDPOINT' });
  res.json(await require('../services/smartActivity/webPush').estado(endpoint, req.user.id));
});

router.post('/push/cancelar', async (req, res) => {
  try {
    const webPush = require('../services/smartActivity/webPush');
    res.json(await webPush.cancelar(req.body?.endpoint, req.user.id));
  } catch (err) {
    res.status(500).json({ error: err.message, code: 'PUSH_ERRO' });
  }
});

module.exports = router;
