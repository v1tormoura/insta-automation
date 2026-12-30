import { useEffect, useMemo, useState } from 'react';
import PageShell from '../components/PageShell';
import TituloDeCartao from '../components/TituloDeCartao';
import Toast from '../components/Toast';
import { EsqueletoGrade, Vazio, Falha } from '../components/Estados';
import useServerEvents from '../services/useServerEvents';
import { Button, Card, Checkbox, Dropzone, Progress, Select, Switch, TextField, Badge } from '../design/components';
import Segmentado from '../components/Segmentado';
import {
  configDoMotor, listar, enviarArquivo, urlDaSaida, urlDaMiniatura,
  pedirZip, enviarParaBiblioteca, cancelar, excluir,
} from '../services/preparos';

const ENQUADRAMENTOS = [
  { value: 'cortar', label: 'Cortar' },
  { value: 'barras', label: 'Barras' },
  { value: 'desfoque', label: 'Desfoque' },
];
const QUALIDADES = [
  { value: 'alta', label: 'Alta' },
  { value: 'media', label: 'Média' },
  { value: 'leve', label: 'Leve' },
];
const SILENCIOS = [
  { value: 'desligado', label: 'Desligado' },
  { value: 'suave', label: 'Suave' },
  { value: 'normal', label: 'Normal' },
  { value: 'forte', label: 'Forte' },
];
const POSICOES_CAPA = [
  { value: 'topo', label: 'Topo' },
  { value: 'centro', label: 'Centro' },
  { value: 'base', label: 'Base' },
];
const CANTOS_LOGO = [
  { value: 'sup-esq', label: 'Superior esquerdo' },
  { value: 'sup-dir', label: 'Superior direito' },
  { value: 'inf-esq', label: 'Inferior esquerdo' },
  { value: 'inf-dir', label: 'Inferior direito' },
];
const TAMANHOS_LOGO = [
  { value: 'pequeno', label: 'Pequeno' },
  { value: 'medio', label: 'Médio' },
  { value: 'grande', label: 'Grande' },
];

const CONFIG_PADRAO = {
  modo: 'rapido',
  formatos: ['9x16'],
  enquadramento: 'cortar',
  qualidade: 'alta',
  espelhar: false,
  formatoFoto: 'jpg',
  larguraOriginal: 1080,
  semAudio: false,
  realce: false,
  resolucao: 'padrao',
  ia: 'desligado',
  trecho: { inicio: 0, fim: null },
  ajustes: { brilho: 0, contraste: 0, saturacao: 0, nitidez: 0 },
  silencios: 'desligado',
  capa: { ativa: false, segundo: null, titulo: '', posicao: 'centro' },
  logo: { ativa: false, canto: 'sup-dir', tamanho: 'medio', opacidade: 90 },
  ruido: { ativo: false, volume: 30 },
};

const STATUS_TOM = { aguardando: 'neutral', processando: 'info', concluido: 'success', erro: 'danger', cancelado: 'neutral' };
const STATUS_LABEL = { aguardando: 'Na fila', processando: 'Processando', concluido: 'Pronto', erro: 'Erro', cancelado: 'Cancelado' };

function Campo({ children, label }) {
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <span style={{ fontSize: 'var(--mf-t-micro)', fontWeight: 700, color: 'var(--mf-text-3)', letterSpacing: .5, textTransform: 'uppercase' }}>
        {label}
      </span>
      {children}
    </div>
  );
}

function fmtBytes(n) {
  if (!n) return '0 B';
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${n} B`;
}

export default function PreparoDeMidia() {
  const [config, setConfig] = useState(CONFIG_PADRAO);
  const [avancado, setAvancado] = useState(false);
  const [motor, setMotor] = useState(null);
  const [itens, setItens] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erroCarga, setErroCarga] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [progressoEnvio, setProgressoEnvio] = useState(null);
  const [selecionadas, setSelecionadas] = useState(new Set());
  const [toast, setToast] = useState(null);

  function avisar(type, title, message) { setToast({ type, title, message }); }

  async function carregarMotor() {
    try { setMotor(await configDoMotor()); } catch { /* a tela segue com os limites padrão do backend */ }
  }

  async function carregarItens() {
    try {
      const r = await listar(1, 40);
      setItens(r.itens || []);
      setErroCarga(null);
    } catch (e) {
      setErroCarga(e.response?.data?.error || 'Não foi possível carregar.');
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { carregarMotor(); carregarItens(); }, []);
  useServerEvents(['preparos'], () => carregarItens());

  const todasAsSaidas = useMemo(
    () => itens.flatMap(i => (i.saidas || []).filter(s => !s.erro)),
    [itens],
  );

  function alternarSelecao(id) {
    setSelecionadas(prev => {
      const novo = new Set(prev);
      if (novo.has(id)) novo.delete(id); else novo.add(id);
      return novo;
    });
  }

  async function enviarArquivos(arquivos) {
    if (!arquivos.length || enviando) return;
    setEnviando(true);
    setProgressoEnvio({ feitas: 0, total: arquivos.length });
    const lote = crypto.randomUUID();
    let falhas = 0;
    for (let i = 0; i < arquivos.length; i++) {
      try {
        await enviarArquivo(arquivos[i], { lote, config });
      } catch (e) {
        falhas++;
        avisar('error', 'Erro', e.response?.data?.error || `Falha ao enviar ${arquivos[i].name}.`);
      }
      setProgressoEnvio({ feitas: i + 1, total: arquivos.length });
    }
    setEnviando(false);
    setProgressoEnvio(null);
    if (falhas < arquivos.length) avisar('success', 'Enviado', `${arquivos.length - falhas} de ${arquivos.length} arquivo(s) na fila de preparo.`);
    carregarItens();
  }

  async function baixarSelecionadas() {
    if (!selecionadas.size) return;
    try {
      const { url } = await pedirZip([...selecionadas]);
      window.open(`${import.meta.env.VITE_API_URL || 'http://localhost:3000'}${url}`, '_blank');
    } catch (e) { avisar('error', 'Erro', e.response?.data?.error || 'Falha ao gerar o .zip.'); }
  }

  async function enviarSelecionadasParaBiblioteca() {
    if (!selecionadas.size) return;
    try {
      const r = await enviarParaBiblioteca([...selecionadas]);
      avisar('success', 'Enviado', `${r.enviados} arquivo(s) na Biblioteca, pasta "Variações".`);
      setSelecionadas(new Set());
    } catch (e) { avisar('error', 'Erro', e.response?.data?.error || 'Falha ao enviar para a Biblioteca.'); }
  }

  async function cancelarItem(id) { await cancelar([id]).catch(() => {}); carregarItens(); }
  async function excluirItem(id) { await excluir([id]).catch(() => {}); carregarItens(); }

  const pageIcon = (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m12 2 9 5-9 5-9-5 9-5z" /><path d="m3 12 9 5 9-5" /><path d="m3 17 9 5 9-5" />
    </svg>
  );

  return (
    <>
      <Toast toast={toast} onClose={() => setToast(null)} />

      <PageShell
        icon={pageIcon}
        title="Preparo de Mídia"
        subtitle="Limpa, converte e melhora suas fotos e vídeos antes de postar"
        accent="purple"
      >
        {motor && !motor.ffmpeg && (
          <Falha titulo="Processador indisponível" descricao="O servidor está sem o ffmpeg instalado — fale com quem administra o GhostReels." />
        )}

        <Card>
          <Card.Body style={{ display: 'grid', gap: 'var(--mf-4)' }}>
            <TituloDeCartao icone="config" mod="publicar">Configuração</TituloDeCartao>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 'var(--mf-3)' }}>
              <Campo label="Formatos de saída">
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                  {(motor?.formatos || [{ id: '9x16', rotulo: 'Reels / Stories 9:16' }, { id: '4x5', rotulo: 'Feed 4:5' }, { id: '1x1', rotulo: 'Quadrado 1:1' }, { id: 'original', rotulo: 'Proporção original' }])
                    .map(f => (
                      <Checkbox
                        key={f.id}
                        label={f.rotulo}
                        checked={config.formatos.includes(f.id)}
                        onChange={v => setConfig(c => ({
                          ...c,
                          formatos: v ? [...c.formatos, f.id] : c.formatos.filter(x => x !== f.id),
                        }))}
                      />
                    ))}
                </div>
              </Campo>

              <Campo label="Enquadramento">
                <Segmentado rotulo="Enquadramento" opcoes={ENQUADRAMENTOS} valor={config.enquadramento}
                  onChange={v => setConfig(c => ({ ...c, enquadramento: v }))} mod="publicar" />
              </Campo>

              <Campo label="Qualidade">
                <Segmentado rotulo="Qualidade" opcoes={QUALIDADES} valor={config.qualidade}
                  onChange={v => setConfig(c => ({ ...c, qualidade: v }))} mod="publicar" />
              </Campo>
            </div>

            <Checkbox label="Espelhar (deixa visualmente diferente do original)" checked={config.espelhar}
              onChange={v => setConfig(c => ({ ...c, espelhar: v }))} />

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 4, borderTop: '1px solid var(--mf-border)' }}>
              <Switch checked={avancado} onChange={setAvancado} label="Modo avançado" />
              <span style={{ fontSize: 'var(--mf-t-sm)', color: 'var(--mf-text-2)' }}>Modo avançado</span>
            </div>

            {avancado && (
              <div style={{ display: 'grid', gap: 'var(--mf-4)' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 'var(--mf-3)' }}>
                  <Campo label="Formato da foto">
                    <Select value={config.formatoFoto} onValueChange={v => setConfig(c => ({ ...c, formatoFoto: v }))}
                      options={[{ value: 'jpg', label: 'JPG' }, { value: 'png', label: 'PNG' }, { value: 'webp', label: 'WEBP' }]} />
                  </Campo>
                  <Campo label='Largura no formato "original"'>
                    <Select value={String(config.larguraOriginal)} onValueChange={v => setConfig(c => ({ ...c, larguraOriginal: Number(v) }))}
                      options={[{ value: '1080', label: '1080 px' }, { value: '1440', label: '1440 px' }, { value: '0', label: 'Manter tamanho' }]} />
                  </Campo>
                  <Campo label="Corte de silêncios (fala)">
                    <Segmentado rotulo="Corte de silêncios" opcoes={SILENCIOS} valor={config.silencios}
                      onChange={v => setConfig(c => ({ ...c, silencios: v }))} mod="publicar" />
                  </Campo>
                </div>

                <Checkbox label="Sem áudio" checked={config.semAudio} onChange={v => setConfig(c => ({ ...c, semAudio: v }))} />

                <div>
                  <Checkbox label="Ruído de fundo (deixa o áudio levemente diferente)" checked={config.ruido.ativo} disabled={config.semAudio}
                    onChange={v => setConfig(c => ({ ...c, ruido: { ...c.ruido, ativo: v } }))} />
                  {config.ruido.ativo && !config.semAudio && (
                    <div style={{ marginTop: 10, maxWidth: 240 }}>
                      <TextField label="Volume do ruído (%)" type="number" min={0} max={100} value={config.ruido.volume}
                        onChange={e => setConfig(c => ({ ...c, ruido: { ...c.ruido, volume: Number(e.target.value) || 0 } }))} />
                    </div>
                  )}
                </div>

                <div>
                  <Checkbox label="Realce de qualidade (upscale)" checked={config.realce} onChange={v => setConfig(c => ({ ...c, realce: v }))} />
                  {config.realce && (
                    <div style={{ marginTop: 10, maxWidth: 240 }}>
                      <Campo label="Resolução">
                        <Select value={config.resolucao} onValueChange={v => setConfig(c => ({ ...c, resolucao: v }))}
                          options={[{ value: 'padrao', label: 'Padrão' }, { value: '2160', label: '4K' }, { value: '4320', label: '8K' }]} />
                      </Campo>
                    </div>
                  )}
                </div>

                <Campo label="IA nas fotos (Real-ESRGAN)">
                  <Select value={config.ia} onValueChange={v => setConfig(c => ({ ...c, ia: v }))} disabled={!motor?.ia}
                    options={[{ value: 'desligado', label: 'Desligado' }, { value: 'rapida', label: 'Rápida' }, { value: 'maxima', label: 'Máxima' }]} />
                  {!motor?.ia && <span style={{ fontSize: 'var(--mf-t-xs)', color: 'var(--mf-text-3)' }}>Não instalada neste servidor.</span>}
                </Campo>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 'var(--mf-3)' }}>
                  <TextField label="Início do trecho (s)" type="number" min={0} value={config.trecho.inicio}
                    onChange={e => setConfig(c => ({ ...c, trecho: { ...c.trecho, inicio: Number(e.target.value) || 0 } }))} />
                  <TextField label="Fim do trecho (s)" type="number" min={0} value={config.trecho.fim ?? ''}
                    placeholder="até o final" onChange={e => setConfig(c => ({ ...c, trecho: { ...c.trecho, fim: e.target.value === '' ? null : Number(e.target.value) } }))} />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 'var(--mf-3)' }}>
                  <TextField label="Brilho" type="number" min={-20} max={20} value={config.ajustes.brilho}
                    onChange={e => setConfig(c => ({ ...c, ajustes: { ...c.ajustes, brilho: Number(e.target.value) || 0 } }))} />
                  <TextField label="Contraste" type="number" min={-20} max={20} value={config.ajustes.contraste}
                    onChange={e => setConfig(c => ({ ...c, ajustes: { ...c.ajustes, contraste: Number(e.target.value) || 0 } }))} />
                  <TextField label="Saturação" type="number" min={-50} max={50} value={config.ajustes.saturacao}
                    onChange={e => setConfig(c => ({ ...c, ajustes: { ...c.ajustes, saturacao: Number(e.target.value) || 0 } }))} />
                  <TextField label="Nitidez" type="number" min={0} max={100} value={config.ajustes.nitidez}
                    onChange={e => setConfig(c => ({ ...c, ajustes: { ...c.ajustes, nitidez: Number(e.target.value) || 0 } }))} />
                </div>

                <div>
                  <Checkbox label="Capa com título (vídeo)" checked={config.capa.ativa}
                    onChange={v => setConfig(c => ({ ...c, capa: { ...c.capa, ativa: v } }))} />
                  {config.capa.ativa && (
                    <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 'var(--mf-3)' }}>
                      <TextField label="Título" value={config.capa.titulo} maxLength={90}
                        onChange={e => setConfig(c => ({ ...c, capa: { ...c.capa, titulo: e.target.value } }))} />
                      <Campo label="Posição">
                        <Segmentado rotulo="Posição da capa" opcoes={POSICOES_CAPA} valor={config.capa.posicao}
                          onChange={v => setConfig(c => ({ ...c, capa: { ...c.capa, posicao: v } }))} mod="publicar" />
                      </Campo>
                    </div>
                  )}
                </div>

                <div>
                  <Checkbox label="Marca d'água (a da sua conta)" checked={config.logo.ativa}
                    onChange={v => setConfig(c => ({ ...c, logo: { ...c.logo, ativa: v } }))} />
                  {config.logo.ativa && (
                    <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 'var(--mf-3)' }}>
                      <Campo label="Canto">
                        <Select value={config.logo.canto} onValueChange={v => setConfig(c => ({ ...c, logo: { ...c.logo, canto: v } }))} options={CANTOS_LOGO} />
                      </Campo>
                      <Campo label="Tamanho">
                        <Select value={config.logo.tamanho} onValueChange={v => setConfig(c => ({ ...c, logo: { ...c.logo, tamanho: v } }))} options={TAMANHOS_LOGO} />
                      </Campo>
                      <TextField label="Opacidade (%)" type="number" min={20} max={100} value={config.logo.opacidade}
                        onChange={e => setConfig(c => ({ ...c, logo: { ...c.logo, opacidade: Number(e.target.value) || 90 } }))} />
                    </div>
                  )}
                </div>
              </div>
            )}
          </Card.Body>
        </Card>

        <Card style={{ marginTop: 'var(--mf-4)' }}>
          <Card.Body>
            <Dropzone
              onFiles={enviarArquivos}
              busy={enviando}
              busyLabel={progressoEnvio ? `Enviando ${progressoEnvio.feitas}/${progressoEnvio.total}…` : 'Enviando…'}
              label="Arraste fotos ou vídeos, ou clique para escolher"
              hint={motor?.limites ? `Até ${motor.limites.videoMb} MB (vídeo) / ${motor.limites.imagemMb} MB (foto) · fica pronto por ${motor.limites.validadeH}h` : undefined}
              accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
            />
          </Card.Body>
        </Card>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--mf-3)', marginTop: 'var(--mf-4)', flexWrap: 'wrap' }}>
          <TituloDeCartao icone="resultado" mod="publicar">Processados</TituloDeCartao>
          {selecionadas.size > 0 && (
            <div style={{ display: 'flex', gap: 'var(--mf-2)', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 'var(--mf-t-sm)', color: 'var(--mf-text-2)', alignSelf: 'center' }}>{selecionadas.size} selecionada(s)</span>
              <Button variant="secondary" size="sm" onClick={baixarSelecionadas}>Baixar .zip</Button>
              <Button variant="primary" size="sm" onClick={enviarSelecionadasParaBiblioteca}>Enviar p/ Biblioteca</Button>
              <Button variant="ghost" size="sm" onClick={() => setSelecionadas(new Set())}>Limpar seleção</Button>
            </div>
          )}
        </div>

        {carregando ? (
          <EsqueletoGrade itens={6} />
        ) : erroCarga ? (
          <Falha descricao={erroCarga} onTentar={carregarItens} />
        ) : !itens.length ? (
          <Vazio titulo="Nada processado ainda" descricao="Envie uma foto ou vídeo acima para começar." />
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 'var(--mf-3)', marginTop: 'var(--mf-3)' }}>
            {itens.map(item => (
              <Card key={item.id}>
                <Card.Body style={{ display: 'grid', gridTemplateColumns: '100%', gap: 8, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <strong style={{ fontSize: 'var(--mf-t-sm)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, flex: 1 }} title={item.nomeOriginal}>
                      {item.nomeOriginal}
                    </strong>
                    <span style={{ flexShrink: 0 }}>
                      <Badge tone={STATUS_TOM[item.status] || 'neutral'} dot={item.status === 'processando'}>
                        {STATUS_LABEL[item.status] || item.status}
                      </Badge>
                    </span>
                  </div>

                  {item.status === 'processando' && <Progress />}
                  {item.status === 'erro' && item.erro && (
                    <span style={{ fontSize: 'var(--mf-t-xs)', color: 'var(--mf-danger-500)' }}>{item.erro}</span>
                  )}

                  {!!(item.saidas || []).length && (
                    <div style={{ display: 'grid', gap: 6 }}>
                      {item.saidas.filter(s => !s.erro).map(s => (
                        <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <span style={{ flexShrink: 0 }}>
                            <Checkbox checked={selecionadas.has(s.id)} onChange={() => alternarSelecao(s.id)} />
                          </span>
                          {s.miniatura && (
                            <img src={urlDaMiniatura(s.id)} alt="" width={36} height={36}
                              style={{ objectFit: 'cover', borderRadius: 'var(--mf-r-sm)', flexShrink: 0 }} />
                          )}
                          <span style={{ fontSize: 'var(--mf-t-xs)', color: 'var(--mf-text-2)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {s.rotulo} · {fmtBytes(s.bytes)}
                          </span>
                          <a href={urlDaSaida(s.id)} target="_blank" rel="noreferrer" style={{ color: 'var(--mf-primary-500)', flexShrink: 0, display: 'flex' }} aria-label={`Baixar ${s.rotulo}`}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />
                            </svg>
                          </a>
                        </div>
                      ))}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                    {['aguardando', 'processando'].includes(item.status) && (
                      <Button variant="ghost" size="sm" onClick={() => cancelarItem(item.id)}>Cancelar</Button>
                    )}
                    <Button variant="ghost" size="sm" onClick={() => excluirItem(item.id)}>Excluir</Button>
                  </div>
                </Card.Body>
              </Card>
            ))}
          </div>
        )}

        {todasAsSaidas.length > 0 && !selecionadas.size && (
          <div style={{ marginTop: 'var(--mf-3)' }}>
            <Button variant="ghost" size="sm" onClick={() => setSelecionadas(new Set(todasAsSaidas.map(s => s.id)))}>
              Selecionar todas as saídas prontas
            </Button>
          </div>
        )}
      </PageShell>
    </>
  );
}
