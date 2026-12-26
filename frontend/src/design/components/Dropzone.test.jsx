// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, test, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Dropzone from './Dropzone';

afterEach(cleanup);

function arquivo(nome) {
  return new File(['conteúdo'], nome, { type: 'image/png' });
}

describe('Dropzone', () => {
  test('mostra o rótulo e a dica', () => {
    render(<Dropzone onFiles={() => {}} label="Arraste aqui" hint="JPG, PNG" />);
    expect(screen.getByText('Arraste aqui')).toBeInTheDocument();
    expect(screen.getByText('JPG, PNG')).toBeInTheDocument();
  });

  test('escolher um arquivo pelo input chama onFiles com ele', async () => {
    const onFiles = vi.fn();
    const { container } = render(<Dropzone onFiles={onFiles} />);
    const input = container.querySelector('input[type="file"]');
    await userEvent.upload(input, arquivo('foto.png'));
    expect(onFiles).toHaveBeenCalledTimes(1);
    expect(onFiles.mock.calls[0][0]).toHaveLength(1);
    expect(onFiles.mock.calls[0][0][0].name).toBe('foto.png');
  });

  test('soltar arquivos (drop) chama onFiles com eles', () => {
    const onFiles = vi.fn();
    const { container } = render(<Dropzone onFiles={onFiles} />);
    const zona = container.querySelector('.mf-dropzone');
    fireEvent.drop(zona, { dataTransfer: { files: [arquivo('a.png'), arquivo('b.png')] } });
    expect(onFiles).toHaveBeenCalledTimes(1);
    expect(onFiles.mock.calls[0][0]).toHaveLength(2);
  });

  test('arrastar por cima marca data-arrastando; soltar ou sair desmarca', () => {
    const { container } = render(<Dropzone onFiles={() => {}} />);
    const zona = container.querySelector('.mf-dropzone');
    fireEvent.dragOver(zona);
    expect(zona).toHaveAttribute('data-arrastando');
    fireEvent.dragLeave(zona);
    expect(zona).not.toHaveAttribute('data-arrastando');
  });

  test('busy troca o rótulo pelo texto de progresso', () => {
    render(<Dropzone onFiles={() => {}} label="Arraste aqui" busy busyLabel="Enviando... 40%" />);
    expect(screen.getByText('Enviando... 40%')).toBeInTheDocument();
    expect(screen.queryByText('Arraste aqui')).not.toBeInTheDocument();
  });
});
