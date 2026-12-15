'use strict';

/**
 * Conexões pelo Facebook / BM: o token de quem autorizou (perfil do Facebook
 * pelo login, ou usuário do sistema do BM), guardado para buscar de novo as
 * contas do Instagram das Páginas dele. Cifrado em repouso, como o das
 * contas, e nunca devolvido ao painel.
 */

const { sql, tabela } = require('../db');
const { encrypt, decrypt } = require('../services/tokenEncryption');

const base = tabela('conexoes_facebook');

function ler(row) {
  if (!row) return row;
  let token = '';
  try { token = decrypt(row.token); } catch { token = ''; }
  return { ...row, token };
}

function paraGravar(campos) {
  if (!campos || campos.token === undefined) return campos;
  return { ...campos, token: campos.token ? encrypt(campos.token) : '' };
}

/** Como o painel recebe: sem o token, com quantas contas vieram por ela. */
function paraApi(c, contas = 0) {
  if (!c) return c;
  const { token, ...resto } = c;
  return { ...resto, temToken: !!token, contas };
}

/** Grava a conexão; a mesma pessoa/usuário do sistema autorizando de novo atualiza a mesma linha. */
async function salvar({ usuarioId, metaAppId, tipo, fbId, nome, token, expiraEm }) {
  const campos = paraGravar({ metaAppId: metaAppId || null, tipo, fbId: fbId || '', nome: nome || '', token, expiraEm: expiraEm || null, ultimoErro: '' });
  if (fbId) {
    const [row] = await sql`
      insert into conexoes_facebook ${sql({ ...campos, usuarioId })}
      on conflict (usuario_id, fb_id) where fb_id <> '' do update set
        meta_app_id = excluded.meta_app_id, tipo = excluded.tipo, nome = excluded.nome,
        token = excluded.token, expira_em = excluded.expira_em, ultimo_erro = ''
      returning *`;
    return ler(row);
  }
  return ler(await base.de(usuarioId).insert(campos));
}

async function listar(usuarioId) {
  const linhas = await sql`
    select c.*, (select count(*) from accounts a where a.conexao_facebook_id = c.id)::int as n_contas,
           m.name as app_nome
    from conexoes_facebook c
    left join meta_apps m on m.id = c.meta_app_id
    where c.usuario_id = ${usuarioId}
    order by c.created_at`;
  return linhas.map(({ nContas, ...c }) => paraApi(ler(c), nContas));
}

async function doUsuario(usuarioId) {
  return (await sql`select * from conexoes_facebook where usuario_id = ${usuarioId} order by created_at`).map(ler);
}

/** Todas as conexões com token, de todos os usuários — para a busca automática. */
async function todasComToken() {
  return (await sql`select * from conexoes_facebook where token <> '' order by created_at`).map(ler);
}

async function porId(id, usuarioId) { return ler(await base.de(usuarioId).findById(id)); }
async function atualizar(id, campos, usuarioId) { return ler(await base.de(usuarioId).update(id, paraGravar(campos))); }
async function remover(id, usuarioId) { return base.de(usuarioId).remove(id); }

module.exports = { salvar, listar, doUsuario, todasComToken, porId, atualizar, remover, paraApi };
