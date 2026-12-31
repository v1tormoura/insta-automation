// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock('../services/useServerEvents', () => ({ useServerEvents: () => {} }));
vi.mock('../services/avisos', () => ({ avisar: vi.fn() }));

import api from '../services/api';
import { avisar } from '../services/avisos';
import FilaDePosts from './FilaDePosts';

const envio = {
  id: 'j1', jobId: 'j1', nome: 'Lançamento', loop: false, formatos: ['reel'], midias: 3, linhas: 3, quando: null, situacao: 'pendente',
  total: 6, publicadas: 2, falhas: 0, canceladas: 0, restantes: 4, proxima: null, emAndamento: true, comecou: true, controle: 'ativo',
  totalDeContas: 2, contas: [{ id: 'a', username: 'ana', avatar: '' }], imagens: [null], motivos: [],
};
const responder = (envios, total = envios.length) => api.get.mockResolvedValue({
  data: { envios, contagens: { pendente: 4, processando: 0 }, paginacao: { total } },
});
const montar = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><FilaDePosts /></MemoryRouter>
  </QueryClientProvider>);

beforeEach(() => { responder([envio], 7); api.post.mockResolvedValue({ data: {} }); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

test('mostra os próximos envios e quantos ficaram de fora', async () => {
  montar();
  expect(await screen.findByText('Lançamento')).toBeInTheDocument();
  expect(api.get).toHaveBeenCalledWith('/posts/fila/envios', expect.objectContaining({ params: { status: 'andamento', limit: 5 } }));
  expect(screen.getByText('4 na fila')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Mais 6 envios na fila/ })).toHaveAttribute('href', '/fila');
});

test('pausa direto e só cancela depois de confirmar', async () => {
  montar();
  await userEvent.click(await screen.findByRole('button', { name: 'Pausar: Lançamento' }));
  expect(api.post).toHaveBeenCalledWith('/jobs/j1/pause');
  await userEvent.click(await screen.findByRole('button', { name: 'Cancelar envio: Lançamento' }));
  expect(api.post).toHaveBeenCalledTimes(1);
  await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancelar envio' }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/jobs/j1/cancel'));
});

test('a recusa do servidor vira aviso, e a fila vazia oferece um envio novo', async () => {
  api.post.mockRejectedValue({ response: { data: { error: 'já terminou' } } });
  const { unmount } = montar();
  await userEvent.click(await screen.findByRole('button', { name: 'Pausar: Lançamento' }));
  await waitFor(() => expect(avisar).toHaveBeenCalledWith('error', 'Não foi possível pausar', 'já terminou'));
  unmount();
  responder([]);
  montar();
  expect(await screen.findByRole('link', { name: 'Novo envio' })).toHaveAttribute('href', '/posts');
});
