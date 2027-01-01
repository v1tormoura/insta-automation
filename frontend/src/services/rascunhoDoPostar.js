const SO_DO_ENVIO = ['caption', 'selectedAccounts', 'nomeDoEnvio', 'capasPorConta', 'capaPorPerfil', 'loopInfinito'];

/**
 * O rascunho do Postar depois que o envio saiu: o que era só daquele envio vai
 * embora, as preferências ficam (intervalo, distribuição, ordem, logo…). Apagar
 * tudo fazia o próximo envio voltar ao intervalo de 1 minuto sem ninguém pedir.
 */
export function soPreferencias(rascunho) {
  const ficam = Object.fromEntries(Object.entries(rascunho || {}).filter(([campo]) => !SO_DO_ENVIO.includes(campo)));
  if (ficam.legendaAleatoria) ficam.legendaAleatoria = { ...ficam.legendaAleatoria, ativa: false };
  return ficam;
}

/** As contas do rascunho que ainda existem: uma removida derrubaria o envio inteiro. */
export function soContasQueExistem(ids, contas) {
  const existem = new Set((contas || []).map(c => String(c.id)));
  const ficam = (ids || []).filter(id => existem.has(String(id)));
  return ficam.length === (ids || []).length ? ids : ficam;
}
