/**
 * A prévia da legenda de cada conta, com as regras de backend/services/variarLegenda.js:
 * grupos COM `|` são escolha, e `{username}`, `{nome}`, `{data}` e `{hora}` são
 * variáveis. É ilustrativa: ao publicar a semente é post+conta, aqui só a conta.
 */

export const VARIAVEIS = ['{username}', '{nome}', '{data}', '{hora}'];

/** Há algo que muda de uma conta para outra (ou na hora de publicar)? */
export function mudaPorConta(texto) {
  return /\{[^{}]*\|[^{}]*\}|\{(username|nome|data|hora)\}/i.test(String(texto || ''));
}

export function previaDaLegenda(texto, conta = {}, agora = new Date()) {
  const base = String(texto ?? '');
  if (!base.includes('{')) return base;
  const arroba = conta.username ? `@${String(conta.username).replace(/^@+/, '')}` : '';
  let h = 0;
  for (const c of String(conta.username)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  let k = 0;
  return base
    .replace(/\{([^{}]*\|[^{}]*)\}/g, (_todo, corpo) => {
      const opcoes = corpo.split('|');
      const i = (h + k * 2654435761) >>> 0; k += 1;
      return opcoes[i % opcoes.length].trim();
    })
    .replace(/\{username\}/gi, arroba)
    .replace(/\{nome\}/gi, conta.name || arroba)
    .replace(/\{data\}/gi, agora.toLocaleDateString('pt-BR'))
    .replace(/\{hora\}/gi, agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))
    .replace(/@{2,}/g, '@');
}
