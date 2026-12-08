'use strict';

/**
 * Detector de marcos.
 *
 * ── O que ele NÃO faz
 *
 * Não consulta o Instagram. Não altera o caminho de escrita das métricas. Não
 * sabe quando um ciclo de sincronização começou. Ele lê `Insight` — que o
 * sincronizador acabou de gravar — compara com o teto já notificado e decide.
 *
 * Essa separação é o ponto: a notificação é CONSEQUÊNCIA da métrica ter subido,
 * não uma segunda rotina correndo atrás dela. Nenhuma chamada adicional à API,
 * nenhum acoplamento com fila, publicação ou provider.
 *
 * ── A primeira execução
 *
 * Uma conta com meses de histórico tem posts que já passaram de todos os
 * marcos. Sem cuidado, a estreia do módulo despejaria centenas de notificações
 * de uma vez — e a primeira impressão do recurso seria uma avalanche de coisas
 * que aconteceram semanas atrás.
 *
 * `semear()` resolve: grava o teto no valor atual SEM notificar. A partir dali
 * só o que crescer de verdade dispara. É chamado uma vez, e o próprio ato de
 * semear fica registrado para não repetir.
 */

const { sql } = require('../../db');
const settings = require('../../repos/settings');
const thresholds = require('./thresholds');
const templates = require('./templates');

const CHAVE_SEMEADO = 'smartActivitySemeado';

/* ── Coalescência (20/09/2026) ─────────────────────────────────────────────
   Clicar em Sincronizar despejava dezenas de avisos de uma vez. Três causas,
   três regras:

   1. Um reel que saltou vários marcos entre duas leituras (0 → 194 mil)
      gerava um aviso POR marco: 100, 500, 1k, 5k … 100k — oito avisos do
      mesmo reel. Agora só o MAIOR marco cruzado vira aviso; os intermediários
      sobem o teto em silêncio. A pessoa quer saber que passou de 100 mil, não
      receber a escada inteira.

   2. Uma sincronização em que muitos reels cruzam marcos (o dia em que a
      conta estoura) virava uma avalanche. Por conta e por varredura, saem os
      ${LIMITE_POR_VARREDURA} maiores individualmente; o resto vira UM resumo
      ("mais 9 reels passaram de marcos — o maior: 194 mil").

   3. Conta conectada DEPOIS da semeadura global nascia com teto zero e, na
      primeira sincronização, disparava todo o histórico dela. Agora uma conta
      sem nenhum marco gravado é semeada na hora, sem avisar — só o que crescer a
      partir dali dispara. */
const LIMITE_POR_VARREDURA = 3;

/**
 * Grava a notificação. Devolve `null` quando o marco já tinha sido notificado
 * — o índice único é a segunda barreira contra duplicata, e colidir com ele é
 * resultado esperado, não erro.
 */
async function _gravar(doc, { push = true } = {}) {
  let nova;
  try {
    const { notificacoes } = require('../../repos');
    nova = await notificacoes.insert(doc);
  } catch (err) {
    if (err?.code === '23505') return null;   // outro ciclo chegou primeiro
    throw err;
  }
  try { require('../../events/broadcaster').broadcast('notificacoes', { novas: 1 }, nova.usuarioId); } catch { /* sem SSE */ }
  if (!push) return nova;   // quem chamou entrega um push só por todos (ver _entregarUmPush)

  /* Push depois de GRAVAR, e sem esperar.
  
     Depois porque o histórico é a fonte da verdade: uma notificação enviada e
     não gravada não existiria na Central. E sem `await` porque a entrega
     depende de um serviço externo — o servidor de push do navegador — e uma
     lentidão dele não pode segurar a varredura das outras contas.

     Falha aqui é silenciosa de propósito: o aviso interno já está gravado e
     vai aparecer assim que o painel abrir. Push é o extra. */
  try {
    const webPush = require('./webPush');
    if (webPush.disponivel()) {
      webPush.enviar(nova).catch(err =>
        console.warn('[WebPush] envio falhou:', err.message));
    }
  } catch { /* módulo indisponível não derruba a detecção */ }

  return nova;
}

/** Grava o último valor lido; com `teto`, sobe o maior marco disparado (nunca desce). */
async function _marco(accountId, contentId, metricType, valor, teto = 0) {
  await sql`
    insert into milestones (account_id, content_id, metric_type, maior_disparado, ultimo_valor)
    values (${accountId}, ${contentId}, ${metricType}, ${teto}, ${valor})
    on conflict (account_id, content_id, metric_type) do update set
      maior_disparado = greatest(milestones.maior_disparado, excluded.maior_disparado),
      ultimo_valor = excluded.ultimo_valor`;
}

/** Açúcar para deixar claro, no ponto de uso, que o push vem depois e é só um. */
const _gravarSemPush = doc => _gravar(doc, { push: false });

/**
 * Processa UM insight e devolve as notificações criadas.
 *
 * @param {object} insight  documento de Insight (lean)
 * @param {object} conta    { id, username, avatar }
 * @param {object} cfg      configuração já carregada
 */
async function processarInsight(insight, conta, cfg, { gravar = true } = {}) {
  const criadas = [];
  const ehStory = insight.mediaType === 'STORY';
  const metricas = ehStory ? ['storyViews'] : ['contentViews', 'reach'];

  for (const metricType of metricas) {
    if (!cfg.ativos[metricType]) continue;

    /* Lista fixa ou contínuo — o detector não precisa saber qual. */
    const regra = thresholds.regraDe(cfg, metricType);
    if (!regra) continue;

    const valor = thresholds.valorDaMetrica(insight, metricType);
    if (!valor) continue;

    const contentId = String(insight.igMediaId);
    const [marco] = await sql`
      select maior_disparado from milestones
      where account_id = ${conta.id} and content_id = ${contentId} and metric_type = ${metricType}`;
    const teto = marco?.maiorDisparado || 0;

    const cruzados = thresholds.marcosCruzados(teto, valor, regra);

    /* Mesmo sem marco novo, o último valor é atualizado: serve de diagnóstico
       e cria o documento na primeira passagem, o que evita `findOne` inútil
       nas próximas. */
    if (!cruzados.length) {
      await _marco(conta.id, contentId, metricType, valor);
      continue;
    }

    /* SOBE O TETO ANTES DE NOTIFICAR.

       Se a gravação da notificação falhar depois disto, perde-se um aviso. Na
       ordem inversa, uma falha ao subir o teto faria o MESMO marco disparar de
       novo no ciclo seguinte — e de novo, e de novo. Entre perder uma
       notificação e repetir a mesma para sempre, perder é o erro menor. */
    const maior = cruzados[cruzados.length - 1];
    await _marco(conta.id, contentId, metricType, valor, maior);

    const modelo = templates.modeloDe(metricType, cfg.mensagens);

    /* Só o MAIOR marco cruzado vira aviso (regra 1). Os intermediários já
       subiram o teto acima; não voltam a disparar. */
    const threshold = maior;
    const vars = templates.contexto({ conta, insight, threshold, valor, metricType,
      /* O que a pessoa pediu para nao aparecer na tela de bloqueio.
         Aplicado aqui, onde as variaveis nascem, e nao no render: assim
         vale para a Central e para o push com um caminho so. */
      privacidade: cfg.privacidade });
    const doc = {
      accountId: conta.id,
      username: conta.username || '',
      avatar: conta.avatar || '',
      contentId,
      eventType: 'milestone',
      metricType,
      threshold,
      tema: modelo.tema,
      prioridade: threshold >= 10000 ? 'alta' : 'normal',
      titulo: templates.render(modelo.titulo, vars),
      mensagem: templates.render(modelo.mensagem, vars),
      metadados: {
        valor,
        mediaType: insight.mediaType || '',
        permalink: insight.permalink || '',
        thumbnailUrl: insight.thumbnailUrl || '',
        postedAt: insight.postedAt || null,
      },
    };
    if (!gravar) { criadas.push(doc); continue; }
    const nova = await _gravar(doc);
    if (nova) criadas.push(nova);
  }

  return criadas;
}

/**
 * Semeia UMA conta: grava o teto de cada conteúdo no maior marco já
 * ultrapassado, sem notificar (regra 3). Devolve quantos tetos gravou.
 */
async function semearConta(conta, cfg) {
  const insights = await sql`
    select ig_media_id, media_type, impressions, reach, video_views from insights where account_id = ${conta.id}`;
  let tetos = 0;
  for (const ins of insights) {
    const ehStory = ins.mediaType === 'STORY';
    for (const metricType of (ehStory ? ['storyViews'] : ['contentViews', 'reach'])) {
      const regra = thresholds.regraDe(cfg, metricType);
      const valor = thresholds.valorDaMetrica(ins, metricType);
      if (!valor || !regra) continue;
      await _marco(conta.id, String(ins.igMediaId), metricType, valor, thresholds.pisoDe(valor, regra));
      tetos++;
    }
  }
  return tetos;
}

/**
 * UM push por varredura — o registro continua um por marco.
 *
 * ── O que a pessoa via
 *
 * As métricas do Instagram só podem ser lidas de tempos em tempos (a cada 30
 * min), e TODAS as contas são lidas na mesma passada. Então todo marco daquela
 * passada nasce no mesmo segundo: quatro avisos às 17:09:26, nada até
 * 17:39:36, mais quatro. Medido em produção — e é exatamente o "chega tudo em
 * lote de uma hora pra outra".
 *
 * Reduzir a quantidade (o teto global) não resolveu porque o problema não é
 * quantos são, é o celular tocar quatro vezes seguidas e depois silenciar meia
 * hora.
 *
 * ── O que muda
 *
 * A Central continua recebendo um cartão por marco — é o histórico, e é lá que
 * se vê qual reel foi. O CELULAR recebe o aviso de cada marco, com o texto
 * editável, até PUSH_POR_VARREDURA (os maiores) — sem push de resumo.
 *
 * O que isto NÃO conserta: a detecção continua de meia em meia hora. Um marco
 * atingido às 17:15 aparece às 17:39. Isso é limite da API de métricas do
 * Instagram, não deste código.
 */
async function _entregarUmPush(criadas, cfg, { enviar, usuarioId = criadas[0]?.usuarioId, limite = PUSH_POR_VARREDURA } = {}) {
  if (!criadas.length) return;
  if (!enviar) {
    try {
      const webPush = require('./webPush');
      if (!webPush.disponivel()) return;
      enviar = n => webPush.enviar(n);
    } catch { return; }
  }

  /* Sem push de resumo ("3 marcos nas suas contas"): cada aviso vai com o
     próprio texto (o editável), no máximo PUSH_POR_VARREDURA — os maiores.
     O resto fica na Central. */
  const ordem = [...criadas].sort((x, y) => (y.metadados?.valor || 0) - (x.metadados?.valor || 0));
  const vao = ordem.slice(0, limite);
  console.log(`[SmartActivity] varredura: ${criadas.length} aviso(s) na Central, ${vao.length} push`);
  for (const n of vao) Promise.resolve(enviar(n)).catch(err => console.warn('[WebPush] envio falhou:', err.message));
}

const PUSH_POR_VARREDURA = 3;

/* Quando o MESMO conteúdo cruza marco de views e de alcance na mesma
   varredura, só um aviso: o de views. São dois números do mesmo reel, e o
   segundo só dobrava a pilha. */
const PRIORIDADE_DA_METRICA = { contentViews: 3, storyViews: 2, reach: 1 };

function _umPorConteudo(candidatos) {
  const porConteudo = new Map();
  for (const c of candidatos) {
    const chave = `${c.accountId}:${c.contentId}`;
    const atual = porConteudo.get(chave);
    if (!atual || (PRIORIDADE_DA_METRICA[c.metricType] || 0) > (PRIORIDADE_DA_METRICA[atual.metricType] || 0)) porConteudo.set(chave, c);
  }
  return [...porConteudo.values()];
}

/**
 * Grava os candidatos de UMA VARREDURA (todas as contas) respeitando o limite
 * global (regra 2): os LIMITE maiores saem inteiros; o resto não avisa.
 */
async function _gravarCoalescido(candidatos, cfg) {
  const criadas = [];
  if (!candidatos.length) return criadas;
  const ordenados = _umPorConteudo(candidatos).sort((a, b) => (b.metadados?.valor || 0) - (a.metadados?.valor || 0));
  const individuais = ordenados.slice(0, LIMITE_POR_VARREDURA);
  const resto = ordenados.slice(LIMITE_POR_VARREDURA);

  for (const doc of individuais) {
    const nova = await _gravar(doc, { push: false });
    if (nova) criadas.push(nova);
  }
  /* O resto não gera aviso: o resumo "Mais N marcos" saiu a pedido (29/09/2026). */
  if (resto.length) console.log(`[SmartActivity] ${resto.length} marco(s) além dos ${LIMITE_POR_VARREDURA} desta varredura não avisados`);
  await _entregarUmPush(criadas, cfg);
  return criadas;
}

/**
 * Varre os insights de um conjunto de contas.
 *
 * Chamado no FIM de um ciclo de sincronização, com as contas que aquele ciclo
 * tocou. Passar a lista evita varrer a base inteira a cada ciclo.
 *
 * @param {Array} contas  [{ id, username, avatar }]
 * @param {object} opcoes { apenasStories }
 */
async function varrer(contas = [], { apenasStories = false } = {}) {
  if (!contas.length) return [];

  /* Por dono: cada usuário tem a própria configuração de marcos, e o limite
     de avisos por varredura vale para cada um — a conta de um não gasta a
     cota de avisos do outro. */
  const semDono = contas.filter(c => !c.usuarioId).map(c => c.id);
  const donos = semDono.length
    ? new Map((await sql`select id, usuario_id from accounts where id = any(${semDono}::uuid[])`).map(r => [r.id, r.usuarioId]))
    : new Map();
  const porDono = new Map();
  for (const conta of contas) {
    const dono = conta.usuarioId || donos.get(conta.id);
    if (!dono) continue;
    if (!porDono.has(dono)) porDono.set(dono, []);
    porDono.get(dono).push(conta);
  }

  const criadas = [];
  for (const [usuarioId, doDono] of porDono) {
    criadas.push(...await _varrerDoDono(usuarioId, doDono, { apenasStories }));
  }
  return criadas;
}

async function _varrerDoDono(usuarioId, contas, { apenasStories }) {
  const cfg = await thresholds.carregar(usuarioId);
  const criadas = [];
  const candidatos = [];

  for (const conta of contas) {
    /* Conta que nunca passou por aqui (regra 3): semeia e segue — nada a
       avisar sobre o que já aconteceu antes de ela existir no painel. */
    const [jaConhecida] = await sql`select 1 from milestones where account_id = ${conta.id} limit 1`;
    if (!jaConhecida) {
      const tetos = await semearConta(conta, cfg);
      if (tetos) console.log(`[SmartActivity] @${conta.username || conta.id}: conta nova, ${tetos} teto(s) semeado(s) sem avisar`);
      continue;
    }

    /* Só o que foi sincronizado há pouco. Sem este corte, cada ciclo releria
       todo o histórico da conta para concluir que nada mudou. */
    const desde = new Date(Date.now() - 6 * 60 * 60 * 1000);
    const insights = await sql`
      select * from insights
      where account_id = ${conta.id} and synced_at >= ${desde}
        and ${apenasStories ? sql`media_type = 'STORY'` : sql`media_type <> 'STORY'`}
      limit 200`;

    for (const insight of insights) {
      try {
        candidatos.push(...await processarInsight(insight, conta, cfg, { gravar: false }));
      } catch (err) {
        // Um insight problemático não derruba a varredura dos outros.
        console.warn(`[SmartActivity] ${insight.igMediaId}: ${err.message}`);
      }
    }
  }

  /* UMA coalescência para a varredura inteira, não uma por conta. "3 por
     conta + resumo" com seis contas ainda era uma rajada de 12–15 a cada 30
     min — medido em produção. Agora: 3 no total + 1 resumo geral. Os tetos
     dos que não saem já subiram em processarInsight: não voltam a disparar. */
  criadas.push(...await _gravarCoalescido(candidatos, cfg));

  /* Views da conta no dia: um aviso por conta, à parte do limite acima —
     cada conta que bate uma marca boa avisa por si. */
  if (!apenasStories && cfg.ativos.contaViews) {
    try {
      criadas.push(...await viewsDaContaHoje(usuarioId, contas, cfg));
    } catch (err) {
      console.warn(`[SmartActivity] views da conta: ${err.message}`);
    }
  }
  return criadas;
}

/* ── Views da conta no dia ─────────────────────────────────────────────────
   "@conta bateu 10 mil visualizações hoje": o que a conta GANHOU hoje em
   posts e Reels (o mesmo número do card "Visualizações" do painel, ver
   ganhosDiarios), contra os marcos de `contaViews`. O teto é por conta e por
   dia (content_id = "dia:AAAA-MM-DD"): amanhã recomeça do zero. Só o maior
   marco cruzado vira aviso. Conta que nunca teve este aviso começa em
   silêncio — ligar o aviso no meio do dia não despeja os marcos que já
   passaram. */
const PUSH_DA_CONTA = 10;

async function viewsDaContaHoje(usuarioId, contas, cfg, { agora = new Date() } = {}) {
  const regra = thresholds.regraDe(cfg, 'contaViews');
  if (!regra || !contas.length) return [];
  const { etiqueta, inicioDoDia } = require('../periodoDeMetricas');
  const dia = etiqueta(agora);
  const inicio = inicioDoDia(dia);
  const contentId = `dia:${dia}`;

  const linhas = await require('../ganhosDiarios').ganhosDesde({ usuarioId, inicio, contaIds: contas.map(c => c.id) });
  const porConta = new Map();
  for (const l of linhas) {
    if (l.mediaType === 'STORY') continue;
    porConta.set(l.accountId, (porConta.get(l.accountId) || 0) + Number(l.ganhoViews || 0));
  }

  const conhecidas = new Set((await sql`
    select distinct account_id from milestones
    where metric_type = 'contaViews' and account_id = any(${contas.map(c => c.id)}::uuid[])`).map(r => r.accountId));

  const criadas = [];
  for (const conta of contas) {
    const valor = Math.round(porConta.get(conta.id) || 0);
    if (!conhecidas.has(conta.id)) {
      await _marco(conta.id, contentId, 'contaViews', valor, thresholds.pisoDe(valor, regra));
      continue;
    }
    const [marco] = await sql`
      select maior_disparado from milestones
      where account_id = ${conta.id} and content_id = ${contentId} and metric_type = 'contaViews'`;
    const cruzados = thresholds.marcosCruzados(marco?.maiorDisparado || 0, valor, regra);
    if (!cruzados.length) {
      await _marco(conta.id, contentId, 'contaViews', valor);
      continue;
    }
    const maior = cruzados[cruzados.length - 1];
    await _marco(conta.id, contentId, 'contaViews', valor, maior);   // teto antes do aviso (ver processarInsight)

    const modelo = templates.modeloDe('contaViews', cfg.mensagens);
    const vars = templates.contexto({ conta, threshold: maior, valor, metricType: 'contaViews', privacidade: cfg.privacidade });
    const nova = await _gravar({
      accountId: conta.id,
      username: conta.username || '',
      avatar: conta.avatar || '',
      contentId,
      eventType: 'milestone',
      metricType: 'contaViews',
      threshold: maior,
      tema: modelo.tema,
      prioridade: maior >= 10000 ? 'alta' : 'normal',
      titulo: templates.render(modelo.titulo, vars),
      mensagem: templates.render(modelo.mensagem, vars),
      metadados: { valor, dia },
    }, { push: false });
    if (nova) criadas.push(nova);
  }
  await _entregarUmPush(criadas, cfg, { limite: PUSH_DA_CONTA });
  return criadas;
}

/**
 * Semeia os tetos com os valores atuais, SEM notificar.
 *
 * Roda uma vez. Sem isso, ligar o módulo numa conta com histórico dispararia
 * todos os marcos já ultrapassados de uma vez — centenas de avisos sobre
 * coisas que aconteceram semanas atrás.
 */
async function semear() {
  const ja = await settings.ler(CHAVE_SEMEADO);
  if (ja?.feito) return { semeado: false, motivo: 'já feito' };

  const insights = await sql`select account_id, usuario_id, ig_media_id, media_type, impressions, reach, video_views from insights`;
  const cfgs = new Map();

  let tetos = 0;
  for (const ins of insights) {
    if (!cfgs.has(ins.usuarioId)) cfgs.set(ins.usuarioId, await thresholds.carregar(ins.usuarioId));
    const cfg = cfgs.get(ins.usuarioId);
    const ehStory = ins.mediaType === 'STORY';
    for (const metricType of (ehStory ? ['storyViews'] : ['contentViews', 'reach'])) {
      const regra = thresholds.regraDe(cfg, metricType);
      const valor = thresholds.valorDaMetrica(ins, metricType);
      if (!valor || !regra) continue;
      // O maior marco que este valor já ultrapassou vira o piso.
      await _marco(ins.accountId, String(ins.igMediaId), metricType, valor, thresholds.pisoDe(valor, regra));
      tetos++;
    }
  }

  await settings.gravar(CHAVE_SEMEADO, { feito: true, em: new Date(), tetos });
  return { semeado: true, tetos };
}

module.exports = {
  semearConta, _gravarCoalescido, _entregarUmPush, LIMITE_POR_VARREDURA, processarInsight, varrer, semear, CHAVE_SEMEADO,
  viewsDaContaHoje, PUSH_DA_CONTA };
