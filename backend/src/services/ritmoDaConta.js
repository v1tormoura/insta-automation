'use strict';

/**
 * Compatibilidade com o veredito antigo de ritmo.
 *
 * O sistema não impõe teto diário, limite por conta nem janela de horário.
 * Horários e intervalos escolhidos no envio continuam sendo aplicados pelo job.
 * A cota oficial da Content Publishing API da Meta é verificada separadamente
 * em `cotaDaApi.js`, porque ignorá-la transforma publicações válidas em erros.
 */

const SEM_TETO = 999999;

function tetoDeHoje() {
  return SEM_TETO;
}

function dentroDaJanela() {
  return true;
}

function proximaAbertura(_account, agora = new Date()) {
  return new Date(new Date(agora).getTime() + 60_000);
}

function podePublicar() {
  return { pode: true, motivo: '', ate: null };
}

module.exports = { podePublicar, tetoDeHoje, dentroDaJanela, proximaAbertura, SEM_TETO };
