'use strict';

/**
 * Apps da Meta usados para conectar contas. Os segredos ficam cifrados em
 * repouso e nunca saem em resposta da API — nem mascarados pela metade.
 */

const { sql, tabela, ehUuid } = require('../db');
const { encrypt, decrypt } = require('../services/tokenEncryption');

const base = tabela('meta_apps');
const MASCARA = '••••••••';

function paraApi(app) {
  if (!app) return app;
  /* Qual id vai como `client_id` no login: o do Instagram só quando id E
     segredo do Instagram estão cadastrados (a mesma regra de `credenciais`). */
  const usaIg = !!(app.instagramAppId && app.instagramAppSecret);
  return {
    ...app,
    clientIdDoLogin: usaIg ? app.instagramAppId : app.appId,
    igSemSegredo: !!app.instagramAppId && !app.instagramAppSecret,
    appSecret: app.appSecret ? MASCARA : '',
    instagramAppSecret: app.instagramAppSecret ? MASCARA : '',
  };
}

async function listar(usuarioId = null, { incluirCompartilhados = false } = {}) {
  const apps = await sql`
    select * from meta_apps
    where usuario_id is not distinct from ${usuarioId}::uuid
       or (${incluirCompartilhados} and usuario_id is null)
    order by usuario_id nulls last, is_default desc, created_at`;
  const porApp = await sql`
    select meta_app_id,
           count(*) as contas,
           count(*) filter (where health_status <> 'ativa') as com_problema
    from accounts
    where meta_app_id is not null and (${usuarioId}::uuid is null or usuario_id = ${usuarioId})
    group by meta_app_id`;
  const mapa = new Map(porApp.map(p => [p.metaAppId, p]));
  return apps.map(a => ({ ...paraApi(a), contas: mapa.get(a.id)?.contas || 0, comProblema: mapa.get(a.id)?.comProblema || 0 }));
}

async function criar({ name, appId, appSecret, loginConfigId = '', instagramAppId = '', instagramAppSecret = '' }, usuarioId = null) {
  return sql.begin(async tx => {
    await tx`lock table meta_apps in share row exclusive mode`;
    const n = await base.count({ usuarioId }, tx);
    return paraApi(await base.insert({
      name, appId, loginConfigId, instagramAppId, usuarioId,
      appSecret: encrypt(appSecret),
      instagramAppSecret: instagramAppSecret ? encrypt(instagramAppSecret) : '',
      isDefault: Number(n) === 0,
    }, tx));
  });
}

async function atualizar(id, campos, usuarioId = null) {
  if (!ehUuid(id)) return null;
  const patch = { ...campos };
  if (patch.appSecret) patch.appSecret = encrypt(patch.appSecret); else delete patch.appSecret;
  if (patch.instagramAppSecret) patch.instagramAppSecret = encrypt(patch.instagramAppSecret); else delete patch.instagramAppSecret;
  if (!Object.keys(patch).length) return paraApi(await base.findOne({ id, usuarioId }));
  const [app] = await sql`
    update meta_apps set ${sql(patch)}
    where id = ${id} and usuario_id is not distinct from ${usuarioId}::uuid
    returning *`;
  return paraApi(app);
}

async function definirPadrao(id, usuarioId = null) {
  if (!ehUuid(id)) return false;
  return sql.begin(async tx => {
    await tx`lock table meta_apps in share row exclusive mode`;
    const app = await base.findOne({ id, usuarioId }, tx);
    if (!app) return false;
    await tx`update meta_apps set is_default = (id = ${id}) where usuario_id is not distinct from ${usuarioId}::uuid`;
    return true;
  });
}

async function remover(id, usuarioId = null) {
  if (!ehUuid(id)) return null;
  return sql.begin(async tx => {
    await tx`lock table meta_apps in share row exclusive mode`;
    const [app] = await tx`delete from meta_apps where id = ${id} and usuario_id is not distinct from ${usuarioId}::uuid returning *`;
    if (app?.isDefault) {
      await tx`
        update meta_apps set is_default = true where id = (
          select id from meta_apps where usuario_id is not distinct from ${usuarioId}::uuid order by created_at limit 1
        )`;
    }
    return app;
  });
}

/**
 * Credenciais para o OAuth: do app pedido ou do padrão. Se o app tem um
 * sub-app Instagram, id e segredo saem dele (os dois do MESMO sub-app).
 * @returns {Promise<{id: string, appId: string, appSecret: string, loginConfigId: string}|null>}
 */
async function credenciais(metaAppId = null, usuarioId = null) {
  if (metaAppId && !ehUuid(metaAppId)) return null;
  const [app] = await sql`
    select * from meta_apps
    where (usuario_id is null or usuario_id = ${usuarioId}::uuid)
      and ${metaAppId ? sql`id = ${metaAppId}` : sql`is_default`}
    order by usuario_id nulls last, created_at
    limit 1`;
  if (!app) return null;
  const usaIg = !!(app.instagramAppId && app.instagramAppSecret);
  return {
    id: app.id,
    appId: usaIg ? app.instagramAppId : app.appId,
    appSecret: decrypt(usaIg ? app.instagramAppSecret : app.appSecret),
    loginConfigId: app.loginConfigId || '',
  };
}

module.exports = { listar, criar, atualizar, definirPadrao, remover, credenciais, findById: base.findById };
