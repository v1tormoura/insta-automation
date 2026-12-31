// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock('../services/useServerEvents', () => ({ useServerEvents: () => {} }));
vi.mock('../components/PageShell', () => ({ default: ({ children }) => <main>{children}</main> }));

import api from '../services/api';
import Logs from './Logs';

const base = { contas: [], removidas: 0, formato: 'reel', erro: '', legenda: 'oi', imagem: null, views: null, envio: 'Lançamento' };
const conta = (username, situacao, motivo = '') => ({ id: username, username, avatar: '', situacao, motivo, views: null, permalink: null });
const falhou = { ...base, id: 'p1', status: 'erro', quando: new Date().toISOString(), resultados: [conta('ana', 'erro', 'token inválido')] };
const amanha = new Date(Date.now() + 86_400_000); amanha.setHours(9, 0, 0, 0);
const agendado = { ...base, id: 'j:1:a', porSair: true, status: 'pendente', quando: amanha.toISOString(), resultados: [conta('ana', 'aguardando')] };
const pausado = { ...agendado, id: 'j:2:a', quando: null, pausado: true, envio: 'Parado' };
const contagens = { atividade: 1, todos: 3, concluido: 0, erro: 1, processando: 0, agendado: 1, pendente: 1 };
const DA_ABA = { atividade: [falhou], todos: [falhou, agendado, pausado], erro: [falhou], agendado: [agendado], pendente: [pausado] };

beforeEach(() => {
  api.get.mockImplementation(async (url, { params }) => {
    const itens = params.busca === 'nada' ? [] : DA_ABA[params.filtro] || [];
    return { data: { itens, contagens, paginacao: { pagina: 1, porPagina: 10, total: itens.length, paginas: 1, de: 1, ate: itens.length } } };
  });
  api.post.mockResolvedValue({ data: {} });
  api.delete.mockResolvedValue({ data: {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const aba = nome => userEvent.click(screen.getByRole('button', { name: nome }));

test('o erro mostra o motivo sem abrir, e dá para tentar de novo', async () => {
  render(<Logs />);
  expect(await screen.findByText('Token inválido')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  expect(api.post).toHaveBeenCalledWith('/posts/p1/retry');
});

test('cada aba pergunta ao servidor; Agendado diz a hora e Pendente diz que está pausado', async () => {
  render(<Logs />);
  await screen.findByText('Token inválido');
  await aba('Agendado1');
  expect(await screen.findByText('Sai amanhã às 09:00')).toBeInTheDocument();
  await aba('Pendente1');
  expect(await screen.findByRole('heading', { name: 'Esperando a vez' })).toBeInTheDocument();
  expect(screen.getByText('Parado')).toBeInTheDocument();
  await aba('Todos3');
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/posts/logs', { params: { filtro: 'todos', page: 1, limit: 10 } }));
  await aba('Processando0');
  expect(await screen.findByText('Nada saindo agora')).toBeInTheDocument();
});

test('a busca fica na aba escolhida, e limpar volta a mostrar tudo dela', async () => {
  render(<Logs />);
  await screen.findByText('Token inválido');
  await aba('Erro1');
  await userEvent.type(screen.getByRole('searchbox'), 'nada');
  expect(await screen.findByText('Nada com essa busca')).toBeInTheDocument();
  await userEvent.click(screen.getAllByRole('button', { name: 'Limpar filtros' })[0]);
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/posts/logs', { params: { filtro: 'erro', page: 1, limit: 10 } }));
});

test('apagar um registro pede confirmação', async () => {
  render(<Logs />);
  await userEvent.click(await screen.findByRole('button', { name: 'Apagar esta mídia' }));
  expect(api.delete).not.toHaveBeenCalled();
  await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Apagar' }));
  expect(api.delete).toHaveBeenCalledWith('/posts/p1');
});
