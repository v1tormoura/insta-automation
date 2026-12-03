import {
  Area, AreaChart, CartesianGrid,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';

/** Gráfico "publicado × previsto" do Dashboard — num arquivo só dele para o
 *  recharts não pesar no carregamento do painel.
 *
 *  Estilo alinhado ao padrão avançado: linha de 2px com pontas arredondadas,
 *  área em degradê, grade só na horizontal, eixos sem traço e ponto ativo com
 *  anel — o mesmo acabamento das telas de métricas. */
export default function GraficoDePrevisao({ dados, tooltipStyle }) {
  return (
    <ResponsiveContainer width="100%" height={180}>
      <AreaChart data={dados} margin={{ top:10, right:6, left:-26, bottom:0 }}>
        <defs>
          <linearGradient id="fg-chart" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%"   stopColor="var(--mf-primary-500)" stopOpacity={.28} />
            <stop offset="100%" stopColor="var(--mf-primary-500)" stopOpacity={0}  />
          </linearGradient>
          <linearGradient id="fg-chart-amber" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%"   stopColor="var(--mf-warning-500)" stopOpacity={.3} />
            <stop offset="100%" stopColor="var(--mf-warning-500)" stopOpacity={0}   />
          </linearGradient>
        </defs>
        {/* Grade só na horizontal, bem discreta — dá referência de leitura sem poluir. */}
        <CartesianGrid vertical={false} stroke="var(--mf-border-subtle)" strokeOpacity={0.6} />
        <XAxis dataKey="day" tick={{ fontSize: 'var(--mf-t-nano)', fill:'var(--mf-text-3)' }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={20} />
        <YAxis allowDecimals={false} width={40} tick={{ fontSize: 'var(--mf-t-nano)', fill:'var(--mf-text-3)' }} tickLine={false} axisLine={false} />
        <Tooltip
          contentStyle={tooltipStyle}
          labelStyle={{ color:'var(--mf-text)', fontWeight:700, marginBottom:4 }}
          cursor={{ stroke:'var(--mf-text-3)', strokeWidth:1, strokeOpacity:.35 }}
          formatter={(v, name) => [v, name === 'published' ? 'Publicado' : 'Previsto']}
        />
        <Area type="monotone" dataKey="published"  stroke="var(--mf-mod, var(--mf-accent-500))" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="url(#fg-chart)"       dot={false} activeDot={{ r:4, fill:'var(--mf-mod, var(--mf-accent-500))', stroke:'var(--mf-bg)', strokeWidth:2 }} connectNulls={false} />
        <Area type="monotone" dataKey="forecasted" stroke="var(--mf-warning-500)"      strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="url(#fg-chart-amber)" dot={false} activeDot={{ r:4, fill:'var(--mf-warning-500)', stroke:'var(--mf-bg)', strokeWidth:2 }} connectNulls={false} strokeDasharray="5 3" />
      </AreaChart>
    </ResponsiveContainer>
  );
}
