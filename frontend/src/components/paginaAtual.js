import { createContext, useContext } from 'react';

/**
 * Onde a pessoa está no menu: `{ grupo, label }` do item aceso na barra
 * lateral, ou `null` numa rota que não está no menu (Diagnóstico, por
 * exemplo). Quem fornece é o MainLayout, que já conhece o menu; quem lê é o
 * cabeçalho de página, para montar a trilha "Início › Métricas › Top Posts"
 * sem cada página precisar repetir a que seção pertence.
 */
export const PaginaAtual = createContext(null);

export const usePaginaAtual = () => useContext(PaginaAtual);

/** "VISÃO GERAL" → "Visão geral": o título do grupo como se lê numa frase. */
export function nomeDoGrupo(titulo = '') {
  const t = String(titulo).trim().toLocaleLowerCase('pt-BR');
  return t ? t[0].toLocaleUpperCase('pt-BR') + t.slice(1) : '';
}
