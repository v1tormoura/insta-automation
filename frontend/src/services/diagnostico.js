/**
 * Os problemas do Diagnóstico em português simples: o que está errado, por
 * quê e o que fazer. Lê o relatório (GET /dashboard/diagnostico-insights) e o
 * teste real de download da Meta (POST …/teste-meta).
 *
 * Cada item: { nivel: 'erro'|'aviso'|'ok', titulo, detalhe?, acao? }
 *   acao 'ler'   → "Ler tudo da Meta agora" resolve
 */

const fmt = v => (typeof v === 'number' ? v.toLocaleString('pt-BR') : String(v ?? '—'));
const falhou = r => !!r && r.estado !== 'FINISHED';
const contaCom = lista => lista.map(u => `@${u}`).join(', ');

function doTeste(t, dominio) {
  if (!t) return [];
  if (t.erro) return [{ nivel: 'aviso', titulo: 'Não deu para fazer o teste com a Meta', detalhe: t.erro }];
  const dom = t.dominio;
  const ip = t.ip;
  const ipv6 = dominio?.ipv6 || [];
  if (!dom) return [];
  if (dom.estado === 'FINISHED') {
    return [{ nivel: 'ok', titulo: 'A Meta baixa fotos e capas pelo domínio', detalhe: `Teste real com @${t.conta}: a Meta baixou a imagem em ${dom.segundos ?? '?'} s.` }];
  }
  if (dom.estado === 'recusado') {
    return [{ nivel: 'aviso', titulo: 'A Meta recusou o teste de download', detalhe: `@${t.conta}: ${dom.erro || 'sem detalhe'}` }];
  }
  if (dom.estado === 'IN_PROGRESS') {
    return [{ nivel: 'aviso', titulo: 'A Meta está lenta para baixar deste servidor', detalhe: 'Depois de 40 s ela ainda não tinha terminado de baixar a imagem de teste. Teste de novo em alguns minutos.' }];
  }
  const motivo = dom.status ? ` (${dom.status})` : '';
  const raiz = ipv6.length
    ? `O domínio tem IPv6 (registro AAAA: ${ipv6.join(', ')}). A Meta tenta primeiro pelo IPv6 — se esse endereço não é da sua VPS, apague o registro AAAA no painel do DNS do domínio e deixe só o registro A (IPv4).`
    : 'Confira no painel do DNS se o registro A do domínio aponta para o IP da VPS e se o certificado HTTPS está válido.';
  if (ip && ip.estado === 'FINISHED') {
    return [{
      nivel: 'erro',
      titulo: 'A Meta NÃO consegue baixar arquivos pelo domínio — mas consegue pelo IP da VPS',
      detalhe: `Fotos, capas e stories em foto já vão pelo IP automaticamente (plano B), então voltam a publicar. Para resolver na raiz: ${raiz}${motivo ? ` Resposta da Meta pelo domínio${motivo}.` : ''}`,
    }];
  }
  if (falhou(ip)) {
    const daqui = dom.servidorBaixa && !dom.servidorBaixa.ok;
    return [{
      nivel: 'erro',
      titulo: 'A Meta não consegue baixar arquivos deste servidor (nem pelo domínio, nem pelo IP)',
      detalhe: daqui
        ? `Nem o próprio servidor baixou a imagem de teste (${dom.servidorBaixa.erro || `HTTP ${dom.servidorBaixa.status}`}): o app ou o Caddy está fora do ar. Na VPS: cd /opt/insta-automation && ./deploy.sh`
        : `O servidor responde, mas a Meta não alcança. Confira o firewall da VPS (portas 80 e 443 abertas para a internet) e rode ./deploy.sh para o Caddy servir os arquivos também pelo IP. ${raiz} Se tudo isso estiver certo, mande este relatório.`,
    }];
  }
  return [{ nivel: 'erro', titulo: 'A Meta não consegue baixar arquivos pelo domínio', detalhe: `Fotos, capas e stories em foto voltam "ERROR".${motivo} ${raiz}` }];
}

function dosStories(contas) {
  const itens = [];
  const conectadas = contas.filter(c => c.conectada && !c.erro);
  const erroLista = conectadas.filter(c => c.stories?.erroNaLista);
  for (const c of erroLista) itens.push({ nivel: 'aviso', titulo: `@${c.username}: a Meta não devolveu a lista de stories`, detalhe: c.stories.erroNaLista });

  const recusadas = conectadas.filter(c => (c.stories?.itens || []).some(i => !i.metaAgora?.pedido));
  for (const c of recusadas) {
    const it = c.stories.itens.find(i => !i.metaAgora?.pedido);
    itens.push({ nivel: 'erro', titulo: `@${c.username}: a Meta recusou as métricas dos stories`, detalhe: (it.metaAgora?.recusas || []).slice(-1)[0] || 'sem detalhe' });
  }

  const comLista = conectadas.filter(c => c.stories && !c.stories.erroNaLista);
  if (comLista.length && comLista.every(c => !c.stories.noArAgora)) {
    itens.push({
      nivel: 'aviso',
      titulo: 'Nenhuma conta tem story no ar agora',
      detalhe: 'Story fica 24 h no ar e só ele tem views de story. Sem story no ar, "views nos stories" fica 0 — o número está certo. Se você postou story pelo painel e ele não aparece no Instagram, veja nesta lista os envios com erro.',
    });
  }

  const atrasadas = [];
  for (const c of comLista) {
    const viewsMeta = (c.stories.itens || []).reduce((t, i) => t + (Number(i.metaAgora?.meta?.views ?? i.metaAgora?.meta?.impressions ?? i.metaAgora?.meta?.reach) || 0), 0);
    if (viewsMeta > 0 && !c.stories.viewsCalculadasHoje) atrasadas.push(`@${c.username} (${fmt(viewsMeta)} na Meta)`);
  }
  if (atrasadas.length) {
    itens.push({ nivel: 'aviso', titulo: 'Views de stories que o painel ainda não somou', detalhe: `${atrasadas.join(', ')}. Clique em "Ler tudo da Meta agora".`, acao: 'ler' });
  }
  return itens;
}

function dosPosts(contas) {
  const itens = [];
  const divergentes = [];
  for (const c of contas) {
    const m = c.melhorPost;
    const metaViews = m?.metaAgora?.meta?.views;
    if (m && metaViews != null && Math.abs(metaViews - m.viewsUsadas) > Math.max(50, m.viewsUsadas * 0.05)) {
      divergentes.push(`@${c.username}: painel ${fmt(m.viewsUsadas)} × Meta ${fmt(metaViews)}`);
    }
  }
  if (divergentes.length) {
    itens.push({ nivel: 'aviso', titulo: 'Views do melhor post diferentes da Meta', detalhe: `${divergentes.join(' · ')}. O painel lê cada post de tempos em tempos; "Ler tudo da Meta agora" atualiza na hora.`, acao: 'ler' });
  }

  const caiu = contas.filter(c => c.seguidores?.base && c.seguidores.base.seguidores - c.seguidores.agora > Math.max(20, c.seguidores.base.seguidores * 0.3));
  for (const c of caiu) {
    itens.push({
      nivel: 'aviso',
      titulo: `@${c.username}: seguidores caíram de ${fmt(c.seguidores.base.seguidores)} para ${fmt(c.seguidores.agora)}`,
      detalhe: `Desde ${c.seguidores.base.dia}. O número vem do perfil na Meta (followers_count). Se o Instagram mostra outro número, mande este relatório.`,
    });
  }
  const zeradas = contas.filter(c => c.conectada && !c.erro && !c.seguidores?.agora && c.seguidores?.base?.seguidores > 0);
  if (zeradas.length) itens.push({ nivel: 'aviso', titulo: 'A Meta devolveu 0 seguidores', detalhe: `${contaCom(zeradas.map(c => c.username))} — a próxima leitura do perfil corrige; se persistir, reconecte a conta.` });
  return itens;
}

function dosEnvios(e) {
  const itens = [];
  if (!e) return itens;
  const resp = e.dominio?.respondePeloEnderecoPublico;
  if (resp && !resp.ok) {
    itens.push({ nivel: 'erro', titulo: `O servidor não responde pelo endereço público (${e.dominio.publicUrl})`, detalhe: `${resp.erro || `HTTP ${resp.status}`}. A Meta baixa fotos e capas por esse endereço.` });
  }
  const grupos = new Map();
  for (const p of e.ultimos || []) {
    if (!p.error || p.status === 'publicado') continue;
    const msg = String(p.error).split(' | ')[0].replace(/^@[\w.]+:\s*/, '');
    grupos.set(msg, (grupos.get(msg) || 0) + 1);
  }
  for (const [msg, n] of [...grupos].sort((a, b) => b[1] - a[1]).slice(0, 3)) {
    itens.push({ nivel: 'erro', titulo: `${n} ${n === 1 ? 'envio recente com erro' : 'envios recentes com erro'}`, detalhe: msg });
  }
  const paradas = (e.porConta || []).filter(c => c.podePublicar && !c.podePublicar.erro && c.podePublicar.pode === false);
  if (paradas.length) {
    itens.push({ nivel: 'aviso', titulo: `${paradas.length} ${paradas.length === 1 ? 'conta não pode' : 'contas não podem'} publicar agora`, detalhe: paradas.slice(0, 6).map(c => `@${c.username}: ${c.podePublicar.motivo || 'sem motivo'}`).join(' · ') });
  }
  return itens;
}

/** A lista do topo do Diagnóstico, erros primeiro. */
export function problemas(d, teste) {
  if (!d) return [];
  const contas = d.contas || [];
  const itens = [];
  const fora = contas.filter(c => !c.conectada || c.erro);
  if (fora.length) {
    const seguidoresFora = fora.reduce((t, c) => t + (Number(c.seguidores?.agora) || 0), 0);
    itens.push({
      nivel: 'erro',
      titulo: `${fora.length} ${fora.length === 1 ? 'conta desconectada ou com erro' : 'contas desconectadas ou com erro'}`,
      detalhe: `${contaCom(fora.map(c => c.username))} — reconecte em Contas. Sem conexão, o painel não lê os números nem publica nelas${seguidoresFora ? `, e os ${fmt(seguidoresFora)} seguidores delas saem do total do Dashboard (que soma só as conectadas)` : ''}.`,
    });
  }
  itens.push(...doTeste(teste, d.envios?.dominio), ...dosEnvios(d.envios), ...dosStories(contas), ...dosPosts(contas));
  if (!itens.some(i => i.nivel !== 'ok') && teste && !teste.carregando) {
    itens.push({ nivel: 'ok', titulo: 'Nenhum problema encontrado', detalhe: 'Os números do painel batem com o que a Meta responde agora.' });
  }
  const ordem = { erro: 0, aviso: 1, ok: 2 };
  return itens.sort((a, b) => ordem[a.nivel] - ordem[b.nivel]);
}

/** O teste real em texto, para o relatório copiado. */
export function testeEmTexto(t) {
  if (!t) return 'teste real com a Meta: não feito';
  if (t.carregando) return 'teste real com a Meta: rodando…';
  if (t.erro) return `teste real com a Meta: ${t.erro}`;
  const um = (nome, r) => (r ? `${nome} ${r.estado}${r.status ? ` (${r.status})` : ''}${r.erro ? ` ${r.erro}` : ''}${r.segundos != null ? ` em ${r.segundos}s` : ''} · servidor baixa: ${r.servidorBaixa?.ok ? 'sim' : `NÃO ${r.servidorBaixa?.erro || r.servidorBaixa?.status || ''}`} · ${r.url}` : `${nome}: sem endereço`);
  return `teste real com a Meta (@${t.conta}): ${um('domínio', t.dominio)}\n    ${um('IP', t.ip)}`;
}
