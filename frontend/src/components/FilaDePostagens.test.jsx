// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock('../services/useServerEvents', () => ({ useServerEvents: () => {} }));

import api from '../services/api';
import FilaDePostagens from './FilaDePostagens';

const envio = {
  id: 'j1', jobId: 'j1', nome: 'Lançamento', loop: false, formatos: ['reel'], midias: 2, quando: new Date().toISOString(),
  linhas: 2, situacao: 'parcial', total: 4, publicadas: 2, falhas: 2, canceladas: 0, restantes: 0, proxima: null, podeRepetir: true,
  emAndamento: false, comecou: true, controle: null,
  views: null, totalDeContas: 2, contasRemovidas: 0, contas: [{ id: 'a', username: 'ana', avatar: '' }], imagens: [null],
  motivos: [{ mensagem: 'Token inválido', vezes: 2, contas: ['bia', 'caio'], tipo: 'erro' }],
};
const midia = {
  id: 'p1', quando: envio.quando, contas: [], formato: 'reel', status: 'parcial', erro: '', legenda: 'oi', imagem: null, views: 10, removidas: 0,
  resultados: [
    { id: 'a', username: 'ana', avatar: '', situacao: 'publicado', motivo: '', views: 10, permalink: 'https://instagram.com/p/1' },
    { id: 'b', username: 'bia', avatar: '', situacao: 'erro', motivo: 'Token inválido', views: null, permalink: null },
  ],
};
const contagens = { pendente: 0, processando: 0, concluido: 3, parcial: 1, erro: 2, cancelado: 0 };

beforeEach(() => {
  api.get.mockImplementation(async url => ({
    data: url === '/posts/fila/envios'
      ? { envios: [envio], contagens, paginacao: { pagina: 1, porPagina: 10, total: 1, paginas: 1, de: 1, ate: 1 } }
      : { itens: [midia], paginacao: { total: 1 } },
  }));
  api.post.mockResolvedValue({ data: {} });
  api.delete.mockResolvedValue({ data: {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const abrir = async () => {
  render(<FilaDePostagens />);
  await userEvent.click(await screen.findByRole('button', { name: 'Lançamento' }));
  await screen.findByText('oi');
};

test('um envio é um cartão, com as contagens da fila inteira no topo', async () => {
  render(<FilaDePostagens />);
  expect(await screen.findByRole('button', { name: 'Lançamento' })).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByRole('button', { name: /6\s*Todas as mídias/ })).toBeInTheDocument();
  expect(screen.getByRole('img', { name: '2 publicadas, 2 falharam' })).toBeInTheDocument();
  expect(screen.getByText('—')).toBeInTheDocument();
});

test('a situação filtra, e clicar de novo desliga', async () => {
  render(<FilaDePostagens />);
  const falhou = await screen.findByRole('button', { name: /2\s*Falhou/ });
  await userEvent.click(falhou);
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/posts/fila/envios', { params: { status: 'erro', page: 1, limit: 10 } }));
  await userEvent.click(falhou);
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/posts/fila/envios', { params: { page: 1, limit: 10 } }));
});

test('aberto, mostra cada conta separada e reenvia só este envio', async () => {
  await abrir();
  expect(screen.getAllByText('@bia')).toHaveLength(1);
  await userEvent.click(screen.getByRole('button', { name: /Ver por conta/ }));
  expect(screen.getByRole('link', { name: 'Abrir no Instagram: @ana' })).toHaveAttribute('href', 'https://instagram.com/p/1');
  expect(screen.getAllByText('@bia')).toHaveLength(2);

  await userEvent.click(screen.getByRole('button', { name: /Reenviar o que falhou neste envio/ }));
  expect(api.post).toHaveBeenCalledWith('/posts/retry-errors', { job: 'j1' });
});

test('apagar só acontece depois de confirmar', async () => {
  await abrir();
  await userEvent.click(screen.getByRole('button', { name: 'Apagar esta mídia' }));
  expect(api.delete).not.toHaveBeenCalled();
  await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Apagar' }));
  expect(api.delete).toHaveBeenCalledWith('/posts/p1');
});

describe('envio que ainda não terminou', () => {
  const amanha = new Date(Date.now() + 86_400_000); amanha.setHours(9, 0, 0, 0);
  const espera = {
    ...envio, nome: 'Agendado', situacao: 'pendente', publicadas: 0, falhas: 0, restantes: 4, motivos: [], podeRepetir: false,
    emAndamento: true, comecou: false, controle: 'ativo', proxima: amanha.toISOString(),
  };
  const porSair = { ...midia, id: 'j1:0:a.mp4', porSair: true, status: 'pendente', quando: amanha.toISOString(), views: null, resultados: [{ ...midia.resultados[0], situacao: 'aguardando', views: null, permalink: null }] };
  const comEnvio = campos => api.get.mockImplementation(async url => ({
    data: url === '/posts/fila/envios'
      ? { envios: [{ ...espera, ...campos }], contagens: { ...contagens, pendente: 2 }, paginacao: { pagina: 1, porPagina: 10, total: 1, paginas: 1, de: 1, ate: 1 } }
      : { itens: [porSair], paginacao: { total: 1 } },
  }));

  test('conta na fila, diz quando começa e lista o que vem a seguir, sem apagar mídia por mídia', async () => {
    comEnvio();
    render(<FilaDePostagens />);
    expect(await screen.findByText('Começa amanhã às 09:00')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /2\s*Na fila/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Agendado' }));
    expect(await screen.findByRole('heading', { name: 'A seguir' })).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/posts/fila', { params: { job: 'j1', status: 'andamento', limit: 10 } });
    expect(screen.getByText('Sai amanhã às 09:00')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apagar esta mídia' })).toBeNull();
  });

  test('pausar age na hora; cancelar pede confirmação', async () => {
    comEnvio();
    render(<FilaDePostagens />);
    await userEvent.click(await screen.findByRole('button', { name: 'Pausar' }));
    expect(api.post).toHaveBeenCalledWith('/jobs/j1/pause');
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(api.post).not.toHaveBeenCalledWith('/jobs/j1/cancel');
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancelar envio' }));
    expect(api.post).toHaveBeenCalledWith('/jobs/j1/cancel');
  });

  test('pausado oferece retomar; publicação sem envio sai da fila apagando o registro', async () => {
    comEnvio({ situacao: 'pausado', controle: 'pausado', proxima: null });
    const { unmount } = render(<FilaDePostagens />);
    await userEvent.click(await screen.findByRole('button', { name: 'Retomar' }));
    expect(api.post).toHaveBeenCalledWith('/jobs/j1/resume');
    unmount();
    comEnvio({ id: 'p9', jobId: null, controle: null });
    render(<FilaDePostagens />);
    await userEvent.click(await screen.findByRole('button', { name: 'Tirar da fila' }));
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Tirar da fila' }));
    expect(api.delete).toHaveBeenCalledWith('/posts/p9');
  });
});

test('a recusa do servidor aparece na tela', async () => {
  api.post.mockRejectedValue({ response: { data: { error: 'Envio em andamento' } } });
  await abrir();
  await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Envio em andamento');
});
