'use strict';

/** Grupos de contas: criar, renomear, apagar e dizer que contas estão em cada um. */

const { sql, tabela, ehUuid } = require('../db');

const grupos = tabela('grupos_de_contas');

/* As chaves que o painel sabe desenhar (frontend/src/services/gruposDeContas.js). */
const CORES = ['azul', 'ciano', 'turquesa', 'lima', 'laranja', 'rosa', 'roxo', 'cinza'];
const TAMANHO_DO_NOME = 40;

class ErroDeGrupo extends Error {
  constructor(mensagem, status = 400) { super(mensagem); this.status = status; }
}

function campos({ nome, cor } = {}) {
  const limpo = String(nome ?? '').replace(/\s+/g, ' ').trim();
  if (!limpo) throw new ErroDeGrupo('Dê um nome ao grupo');
  if (limpo.length > TAMANHO_DO_NOME) throw new ErroDeGrupo(`O nome do grupo vai até ${TAMANHO_DO_NOME} letras`);
  return { nome: limpo, cor: CORES.includes(cor) ? cor : CORES[0] };
}

const listar = usuarioId => grupos.de(usuarioId).findMany({}, { orderBy: 'lower(nome)' });

/** Cria (sem `id`) ou altera. Com `contas`, o grupo passa a ter exatamente essas. */
async function salvar(usuarioId, id, dados) {
  const novo = campos(dados);
  const ids = Array.isArray(dados.contas) ? dados.contas.map(String).filter(ehUuid) : null;
  try {
    return await sql.begin(async tx => {
      const meus = grupos.de(usuarioId);
      const grupo = id ? await meus.update(id, novo, tx) : await meus.insert(novo, tx);
      if (!grupo) throw new ErroDeGrupo('Grupo não encontrado', 404);
      if (ids) {
        await tx`update accounts set grupo_id = null
          where usuario_id = ${usuarioId} and grupo_id = ${grupo.id} and not (id = any(${ids}::uuid[]))`;
        await tx`update accounts set grupo_id = ${grupo.id} where usuario_id = ${usuarioId} and id = any(${ids}::uuid[])`;
      }
      return grupo;
    });
  } catch (err) {
    if (err.code === '23505') throw new ErroDeGrupo(`Você já tem um grupo chamado "${novo.nome}"`, 409);
    throw err;
  }
}

async function apagar(usuarioId, id) {
  if (!(await grupos.de(usuarioId).remove(id))) throw new ErroDeGrupo('Grupo não encontrado', 404);
}

/** Põe as contas num grupo, ou as tira de qualquer grupo (`grupoId` nulo). */
async function mover(usuarioId, contas, grupoId) {
  const ids = (Array.isArray(contas) ? contas : []).map(String).filter(ehUuid);
  if (!ids.length) throw new ErroDeGrupo('Escolha pelo menos uma conta');
  if (grupoId && !(await grupos.de(usuarioId).findById(grupoId))) throw new ErroDeGrupo('Grupo não encontrado', 404);
  const r = await sql`update accounts set grupo_id = ${grupoId || null} where usuario_id = ${usuarioId} and id = any(${ids}::uuid[])`;
  return r.count;
}

module.exports = { CORES, ErroDeGrupo, listar, salvar, apagar, mover };
