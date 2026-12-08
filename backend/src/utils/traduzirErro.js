'use strict';

/**
 * Traduz mensagens de erro da API do Instagram (em inglês) para português.
 * Usado em todos os pontos que salvam lastError no banco.
 */
/* "Falha ao criar a mídia" (2207032): instabilidade da Meta, em qualquer idioma. */
const FALHA_AO_CRIAR = /failed to create media|re-?create (the )?media|subcode 2207032|échec de la création du média|error al crear (el|la) (contenido|medio)|falha ao criar (a )?mídia/i;
const FALHA_AO_CRIAR_PT = 'A Meta falhou ao criar a mídia nesta conta (instabilidade dela) — use Retry';

function traduzirErro(msg) {
  if (!msg) return 'Erro desconhecido';
  /* Um erro inteiro: a mensagem da Meta pode vir no idioma da conta; a técnica
     (inglês) e o subcódigo entram na busca, e o texto final continua o dela. */
  const erro = typeof msg === 'object' ? msg : null;
  if (erro) {
    const tudo = [erro.message, erro.tecnica, erro.subcode ? `subcode ${erro.subcode}` : ''].filter(Boolean).join(' · ');
    if (FALHA_AO_CRIAR.test(tudo)) return FALHA_AO_CRIAR_PT;
    // A técnica (inglês) casa com as regras abaixo quando a da conta não casa.
    const daConta = traduzirErro(String(erro.message || ''));
    if (daConta !== String(erro.message || '').slice(0, 200) || !erro.tecnica || erro.tecnica === erro.message) return daConta;
    const tecnica = traduzirErro(String(erro.tecnica));
    return tecnica !== String(erro.tecnica).slice(0, 200) ? tecnica : daConta;
  }
  const m = String(msg);
  if (FALHA_AO_CRIAR.test(m)) return FALHA_AO_CRIAR_PT;

  // "Confirme que você é humano": chega como erro de token, mas reconectar não resolve.
  if (/log in to www\.instagram\.com|follow the instructions given/i.test(m))
    return 'Instagram pediu verificação nesta conta — entre em instagram.com com ela e conclua; o token volta a valer sozinho';
  if (/não conseguiu processar a mídia/i.test(m))
    return `A Meta recusou o arquivo: ${m.replace(/^.*processar a mídia:\s*/i, '').slice(0, 140)}`;
  if (/session.*expired|token.*expired|expired.*token|has been logged out|user.*logged.*out/i.test(m))
    return 'Token expirado — reconecte via 🔗 API';
  if (/password.*changed|change.*password|password.*reset/i.test(m))
    return 'Senha alterada no Instagram — reconecte via 🔗 API';
  if (/token.*invalid|invalid.*token|invalid.*access|OAuthException|code 190|error 190/i.test(m))
    return 'Token inválido — reconecte via 🔗 API';
  if (/permission.*revoked|revoked.*permission|app.*not.*authorized/i.test(m))
    return 'Permissão revogada — reconecte via 🔗 API';
  if (/checkpoint|challenge.*required/i.test(m))
    return 'Verificação pendente — abra o app do Instagram';
  if (/user access is restricted|conta.*restringida|usuário.*restringido|2207050|subcode.*2207/i.test(m))
    return 'Conta restringida pela Meta — abra o app do Instagram para ver o aviso e recorrer';
  if (/feedback_required|action.*blocked/i.test(m))
    return 'Ação bloqueada pelo Instagram (possível spam)';
  if (/account.*disabled|disabled.*account|permanently disabled/i.test(m))
    return 'Conta desativada pelo Instagram';
  if (/account.*banned|banned.*account|violat.*terms/i.test(m))
    return 'Conta banida pelo Instagram';
  if (/performing too many actions|too many actions/i.test(m))
    return 'Limite de publicação da API atingido — aguarde a janela de 24h liberar';
  if (/rate.*limit|too many request|please.*wait.*before/i.test(m))
    return 'Limite de requisições atingido — aguarde alguns minutos';
  if (/network|ECONNREFUSED|ETIMEDOUT|fetch failed|ENOTFOUND/i.test(m))
    return 'Erro de rede — verifique a conexão com a internet';
  if (/media.*not.*found|not.*found.*media/i.test(m))
    return 'Mídia não encontrada ou inválida';
  if (/video.*format|unsupported.*format|codec/i.test(m))
    return 'Formato de vídeo não suportado pelo Instagram';
  if (/container.*not.*ready|media.*not.*ready/i.test(m))
    return 'Vídeo ainda processando no Instagram — tente novamente';
  if (/caption.*too long|text.*too long/i.test(m))
    return 'Legenda muito longa — reduza o texto';

  return m.slice(0, 200);
}

module.exports = traduzirErro;
