'use strict';

/**
 * Operações sobre as contas conectadas pela API oficial.
 *
 * Um ciclo só, a cada 5 minutos, faz o que antes eram três jobs batendo no
 * mesmo `/me`: atualiza perfil e avatar, registra a série de seguidores,
 * decide a saúde da conta e renova o token antes de vencer.
 *
 * A conta só muda de estado quando o Instagram diz algo sobre ELA. Timeout,
 * limite de chamadas e erro de rede são transitórios e não mexem na saúde —
 * senão um tropeço de rede derrubaria a conta no painel.
 */

const { sql } = require('../db');
const accounts = require('../repos/accounts');
const graph = require('./instagramAPI');
const avatarLocal = require('./avatarLocal');
const verificacao = require('./verificacaoDoInstagram');
const { broadcast } = require('../events/broadcaster');
const { emParalelo } = require('../utils/emParalelo');

const RENOVAR_ANTES_MS = 15 * 24 * 60 * 60 * 1000;
const INTERVALO_MS = 5 * 60 * 1000;
const delay = ms => new Promise(r => setTimeout(r, ms));

/**
 * O que um erro da Graph diz sobre a conta.
 * @returns {{status: string, mensagem: string}|null} null = transitório, não mexe na saúde.
 */
function classificarErro(err) {
  const msg = String(err?.message || err || '');
  const code = Number(err?.code) || 0;
  const subcode = Number(err?.subcode) || 0;

  // Limites de chamada (4, 17, 32, 613) e falhas de rede passam sozinhos.
  if ([4, 17, 32, 613].includes(code) || /rate limit|please wait|try again later|timeout|ETIMEDOUT|ECONNRESET|fetch failed/i.test(msg)) {
    return null;
  }
  // "Confirme que você é humano" chega como 190, mas não é token vencido:
  // reconectar não resolve; resolver no instagram.com resolve.
  if (verificacao.ehVerificacaoPendente(msg)) {
    return { status: 'restrita', mensagem: verificacao.MENSAGEM_DE_VERIFICACAO };
  }
  if (/account.*(disabled|banned)|has been disabled|violat.*terms/i.test(msg)) {
    return { status: 'banida', mensagem: 'Conta desativada ou suspensa pelo Instagram' };
  }
  // 2207050: a Meta restringiu a publicação desta conta (leitura segue normal).
  if (code === 2207050 || subcode === 2207050 || /checkpoint|feedback_required|action_blocked|spam/i.test(msg)) {
    return { status: 'restrita', mensagem: `Instagram restringiu a conta: ${msg.slice(0, 160)}` };
  }
  if (code === 190 || err?.type === 'OAuthException' || [460, 463, 467].includes(subcode)
      || /token.*(invalid|expired)|(invalid|expired).*token|session.*(invalid|expired)/i.test(msg)) {
    const motivo = subcode === 460 ? 'Senha do Instagram alterada'
      : subcode === 463 ? 'Token expirado'
      : subcode === 467 ? 'Autorização revogada'
      : /malformed|invalid user id/i.test(msg) ? 'O Instagram não reconhece mais o usuário deste token — a conta pode ter sido desativada'
      : 'Token inválido';
    return { status: 'token_invalido', mensagem: `${motivo} — reconecte a conta em Contas` };
  }
  return null;
}

/** Restrição de PUBLICAÇÃO: o `/me` segue respondendo, então o sync não pode apagá-la. */
function ehRestricaoDePublicacao(conta) {
  return conta.healthStatus === 'restrita' && /restring|2207050/i.test(conta.lastError || '');
}

async function renovar(conta) {
  /* Token do Facebook não se renova por aqui: o do usuário do sistema do BM
     não vence, e o do perfil (60 dias) só volta autorizando de novo pelo
     Facebook — o que atualiza todas as contas daquela conexão de uma vez. */
  if (graph.ehTokenDoFacebook(conta.accessToken)) return null;
  const { token, expiraEm } = await graph.renovarToken(conta.accessToken);
  console.log(`🔄 [Contas] @${conta.username} — token renovado até ${expiraEm.toLocaleDateString('pt-BR')}`);
  return { accessToken: token, tokenExpiresAt: expiraEm };
}

/**
 * Sincroniza uma conta: perfil, avatar, série de seguidores, saúde e token.
 * Nunca lança por causa do Instagram — o resultado vai para a conta.
 * @returns {Promise<object|null>} a conta atualizada
 */
async function sincronizar(conta) {
  if (!conta?.accessToken || !conta?.igUserId) return conta;
  const agora = new Date();
  const update = { lastSync: agora, lastHealthCheck: agora };
  let seguidoresLidos = false;
  const venceEm = conta.tokenExpiresAt ? new Date(conta.tokenExpiresAt) : null;

  try {
    const p = await graph.perfil(conta.accessToken, conta.igUserId);
    seguidoresLidos = p.followers !== null && p.followers !== undefined;
    // Conta gravada com o id do app (antes da correção em conexao.gravar):
    // passa para o id da conta profissional, sem precisar reconectar.
    if (p.igUserId && p.igUserId !== conta.igUserId) {
      const [outra] = await sql`select id from accounts where ig_user_id = ${p.igUserId} and id <> ${conta.id}`;
      if (!outra) {
        update.igUserId = p.igUserId;
        conta.igUserId = p.igUserId;
      }
    }
    Object.assign(update, {
      username: p.username || conta.username,
      name: p.name || conta.name,
      accountType: p.accountType || conta.accountType,
      ...(p.followers !== null ? { followers: p.followers } : {}),
      ...(p.following !== null ? { following: p.following } : {}),
      ...(p.postsCount !== null ? { postsCount: p.postsCount } : {}),
    });
    if (p.accountType === 'personal') {
      Object.assign(update, {
        healthStatus: 'conta_pessoal',
        lastError: 'Conta pessoal — mude para conta profissional no Instagram (Configurações → Tipo de conta) e reconecte',
      });
    } else if (!ehRestricaoDePublicacao(conta)) {
      Object.assign(update, { healthStatus: 'ativa', lastError: '' });
    }
    if (avatarLocal.fotoMudou(p.avatarUrl, conta.avatarOrigem, conta.avatar)) {
      const local = await avatarLocal.baixarAvatar(p.avatarUrl, update.username);
      if (local) Object.assign(update, { avatar: local, avatarOrigem: avatarLocal.origemDaFoto(p.avatarUrl) });
    }
    if (venceEm && venceEm - agora < RENOVAR_ANTES_MS) {
      Object.assign(update, (await renovar(conta).catch(e => {
        console.log(`⚠️ [Contas] @${conta.username} — renovação antecipada falhou: ${e.message}`);
        return {};
      })) || {});
    }
  } catch (err) {
    let c = classificarErro(err);
    // Token recusado mas ainda no prazo: a renovação às vezes o recupera.
    if (c?.status === 'token_invalido' && (!venceEm || venceEm > agora)) {
      const renovado = await renovar(conta).catch(() => null);
      if (renovado) { Object.assign(update, renovado, { healthStatus: 'ativa', lastError: '' }); c = null; }
    }
    if (c?.status === 'token_invalido' && graph.ehTokenDoFacebook(conta.accessToken)) {
      c = { ...c, mensagem: c.mensagem.replace(/reconecte a conta em Contas$/, 'em Contas, use "Conectar pelo BM" de novo (atualiza todas as contas de uma vez)') };
    }
    if (c) {
      Object.assign(update, { healthStatus: c.status, lastError: c.mensagem });
      if (c.status === 'banida') {
        update.status = 'banida';
        cancelarTrabalho(conta.id, `Conta @${conta.username} suspensa pelo Instagram`).catch(() => {});
      }
    } else if (!update.healthStatus) {
      console.log(`⚠️ [Contas] @${conta.username} — sync falhou (transitório): ${err.message}`);
    }
  }

  const salva = await accounts.update(conta.id, update);
  if (salva) {
    /* Só com o número lido AGORA da Meta: com a leitura falhando (ou a conta
       recém-conectada, ainda sem perfil), `followers` é o 0 padrão — e essa
       foto falsa virava, no dia seguinte, um "ganho" do tamanho da conta. */
    if (seguidoresLidos) await require('./serieDeSeguidores').registrar(salva);
    broadcast('accounts', { action: 'health_update', accountId: salva.id, username: salva.username, healthStatus: salva.healthStatus }, salva.usuarioId);
  }
  return salva;
}

let _rodando = false;

/**
 * Sincroniza as contas conectadas — todas (o ciclo do servidor, uma de cada
 * vez) ou só as de um usuário (o botão "Sincronizar todas", várias juntas).
 */
async function sincronizarTodas(usuarioId = null) {
  if (_rodando && !usuarioId) return;
  if (!usuarioId) _rodando = true;
  try {
    const lista = await sql`
      select id, usuario_id from accounts
      where access_token <> '' and ig_user_id <> '' and status <> 'banida' and is_busy = false
        ${usuarioId ? sql`and usuario_id = ${usuarioId}` : sql``}
      order by last_sync nulls first`;
    /* O botão ("Sincronizar todas") faz 4 contas ao mesmo tempo, sem pausa —
       quem clicou está esperando. O ciclo do servidor segue sem pressa. */
    await emParalelo(lista, usuarioId ? 4 : 1, async ({ id }) => {
      const conta = await accounts.findById(id);
      if (conta && !conta.isBusy) await sincronizar(conta).catch(e => console.log(`⚠️ [Contas] ${e.message}`));
      if (!usuarioId) await delay(1500);
    });
    for (const dono of new Set(lista.map(c => c.usuarioId))) {
      broadcast('accounts', { action: 'synced', count: lista.filter(c => c.usuarioId === dono).length }, dono);
    }
  } finally {
    if (!usuarioId) _rodando = false;
  }
}

function iniciarSincronizacao() {
  setTimeout(() => sincronizarTodas().catch(e => console.log('[Contas] ciclo falhou:', e.message)), 30_000);
  setInterval(() => sincronizarTodas().catch(e => console.log('[Contas] ciclo falhou:', e.message)), INTERVALO_MS);
}

/**
 * Tira a conta de todo trabalho em andamento: envios ativos perdem a conta (e
 * são cancelados se ficarem sem nenhuma); publicações pendentes também.
 */
async function cancelarTrabalho(accountId, motivo = 'Conta removida ou suspensa') {
  await sql.begin(async tx => {
    await tx`
      update jobs set account_ids = array_remove(account_ids, ${accountId}::uuid)
      where ${accountId}::uuid = any(account_ids)
        and status in ('queued', 'running', 'waiting_interval', 'paused')`;
    await tx`
      update jobs set status = 'cancelled', last_error = ${motivo}
      where cardinality(account_ids) = 0 and status in ('queued', 'running', 'waiting_interval', 'paused')`;
    await tx`
      update posts set account_ids = array_remove(account_ids, ${accountId}::uuid)
      where ${accountId}::uuid = any(account_ids) and status in ('pendente', 'agendado', 'processando', 'erro')`;
    await tx`delete from posts where cardinality(account_ids) = 0 and status in ('pendente', 'agendado', 'processando', 'erro')`;
  });
}

/** Apaga a conta e o que só existia por causa dela. */
async function remover(accountId) {
  const conta = await accounts.findById(accountId);
  if (!conta) return false;
  await cancelarTrabalho(accountId, 'Conta excluída pelo usuário');
  await accounts.remove(accountId);
  return true;
}

module.exports = {
  classificarErro, sincronizar, sincronizarTodas, iniciarSincronizacao, cancelarTrabalho, remover,
};
