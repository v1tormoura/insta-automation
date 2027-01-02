import { expect, test } from 'vitest';
import { conferirEnvio, contarHashtags, impede, problemaDeDuracao } from './conferenciaDoEnvio';

const agora = new Date('2027-01-02T12:00:00').getTime();
const conta = { id: '1', username: 'ana', healthStatus: 'ok' };
const certo = {
  itens: [{ key: 'a' }], motivos: {}, contas: [conta], postType: 'reel', legenda: 'oi', sorteio: { ativa: false, quantas: 0 },
  inicioModo: 'agora', agendadoEm: '', resumo: { semConta: 0, picoPorContaEm24h: 1 }, limiteDaCota: 100, agora,
};
const conferir = o => conferirEnvio({ ...certo, ...o });

test('envio completo não tem nada a dizer', () => expect(conferir()).toEqual([]));

test('sem mídia e sem conta não publica, e diz o que falta', () => {
  const a = conferir({ itens: [], contas: [] });
  expect(a.map(x => [x.onde, x.nivel])).toEqual([['midia', 'falta'], ['contas', 'falta']]);
  expect(a.every(impede)).toBe(true);
});

test('a duração segue a regra do Instagram para cada formato', () => {
  expect(problemaDeDuracao(2, 'reel')).toMatch(/pelo menos 3 s/);
  expect(problemaDeDuracao(2.95, 'reel')).toBeNull();
  expect(problemaDeDuracao(90, 'reel')).toBeNull();
  expect(problemaDeDuracao(90, 'story')).toMatch(/até 60 s/);
  expect(problemaDeDuracao(16 * 60, 'reel')).toMatch(/até 15 min/);
  expect(problemaDeDuracao(null, 'reel')).toBeNull();
});

test('a mídia recusada aparece pela posição que a pessoa vê', () => {
  const [a] = conferir({ itens: [{ key: 'a' }, { key: 'b' }], motivos: { b: 'Arquivo corrompido.' } });
  expect(a).toMatchObject({ onde: 'midia', nivel: 'erro', texto: 'Mídia 2: Arquivo corrompido.' });
});

test('sem legenda avisa e deixa publicar; story nem pergunta', () => {
  const a = conferir({ legenda: '  ' });
  expect(a).toHaveLength(1);
  expect(impede(a[0])).toBe(false);
  expect(conferir({ legenda: '', postType: 'story' })).toEqual([]);
  expect(conferir({ legenda: '', sorteio: { ativa: true, quantas: 3 } })).toEqual([]);
  expect(conferir({ legenda: '', sorteio: { ativa: true, quantas: 0 } })).toHaveLength(1);
});

test('legenda longa demais impede, menos com variável, que o servidor mede', () => {
  expect(conferir({ legenda: 'a'.repeat(2201) }).some(impede)).toBe(true);
  expect(conferir({ legenda: `{username}${'a'.repeat(2200)}` }).some(impede)).toBe(false);
});

test('mais de cinco hashtags é só um aviso', () => {
  expect(contarHashtags('#um #dois, #três #4 texto# #cinco #seis')).toBe(6);
  const [a] = conferir({ legenda: '#a #b #c #d #e #f' });
  expect(a).toMatchObject({ onde: 'legenda', nivel: 'aviso' });
});

test('horário vazio falta; horário passado é erro', () => {
  expect(conferir({ inicioModo: 'escolher' })[0]).toMatchObject({ onde: 'envio', nivel: 'falta' });
  expect(conferir({ inicioModo: 'escolher', agendadoEm: '2027-01-02T10:00' })[0]).toMatchObject({ onde: 'envio', nivel: 'erro' });
  expect(conferir({ inicioModo: 'escolher', agendadoEm: '2027-01-02T18:00' })).toEqual([]);
});

test('conta que caiu e cota estourada avisam sem travar', () => {
  const a = conferir({ contas: [{ ...conta, healthStatus: 'token_invalido' }], resumo: { semConta: 1, picoPorContaEm24h: 120 } });
  expect(a.map(x => x.onde)).toEqual(['contas', 'envio', 'envio']);
  expect(a.some(impede)).toBe(false);
});
