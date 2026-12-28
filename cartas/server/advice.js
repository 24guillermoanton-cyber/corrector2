// Señales objetivas para "comprar ya / esperar". Claude las interpreta; sin clave de Claude se usa la regla de abajo.
const es = (n) => String(Math.abs(n)).replace('.', ',');
const pct = (a, b) => (a && b ? Math.round(((a - b) / b) * 1000) / 10 : null);

export function signals(view, hist) {
  const cm = view.market?.cardmarket;
  const series = hist.mejor.length >= hist.mercado.length ? hist.mejor : hist.mercado;
  const last = series.at(-1)?.price ?? null;
  const at = (days) => {
    const limit = Date.now() - days * 86400_000;
    if (!series.length || new Date(series[0].at) > limit) return null; // no hay historial tan antiguo
    return series.filter((p) => new Date(p.at) <= limit).at(-1)?.price ?? null;
  };
  const totals = view.offers.filter((o) => !o.doubts?.length).map((o) => o.total);
  // Un mínimo sin confirmar (otro idioma, carta dañada) no se compara con el valor de mercado: parecería un chollo.
  const sure = view.best && !view.best.doubts?.length ? view.best.total : null;
  const v = view.sales;
  return {
    mejor_precio: view.best?.total ?? null,
    mejor_precio_confirmado: sure != null,
    valor_mercado_cardmarket: cm?.trend ?? null, media_1d: cm?.avg1 ?? null, media_7d: cm?.avg7 ?? null, media_30d: cm?.avg30 ?? null,
    mercado_vs_media_30d_pct: pct(cm?.trend, cm?.avg30), media_7d_vs_30d_pct: pct(cm?.avg7, cm?.avg30),
    mejor_precio_vs_mercado_pct: pct(sure, cm?.trend),
    cambio_7d_historial_propio_pct: pct(last, at(7)), cambio_30d_historial_propio_pct: pct(last, at(30)),
    ofertas_activas: view.offers.length, oferta_mediana: totals.length ? totals[Math.floor(totals.length / 2)] : null,
    valor_sin_gradear: view.market?.rawReference ?? null,
    ventas_cerradas_en_dolares: v ? { precio_actual: v.price, ventas_registradas: v.count, media_7d: v.last7 ?? null, tendencia: v.trend ?? null, fiabilidad: v.confidence ?? null, hace_30d: near(v.series, 30), hace_90d: near(v.series, 90) } : null,
  };
}

const near = (series, days) => {
  const t = Date.now() - days * 86400_000;
  const p = series.filter((x) => Math.abs(new Date(x.at) - t) < 7 * 86400_000);
  return p.length ? Math.round((p.reduce((a, x) => a + x.price, 0) / p.length) * 100) / 100 : null;
};

export const enoughData = (s) => s.mejor_precio != null
  && (s.ventas_cerradas_en_dolares?.ventas_registradas >= 5 || s.media_30d != null || s.cambio_7d_historial_propio_pct != null || s.ofertas_activas >= 4);

export function ruleAdvice(s) {
  if (!enoughData(s)) {
    return { decision: 'sin_datos', titulo: 'Aún no hay datos suficientes', motivo: 'Síguelo unos días para tener historial y poder comparar.', precio_objetivo: null, confianza: 'baja', ia: false };
  }
  const trend = s.media_7d_vs_30d_pct ?? s.cambio_7d_historial_propio_pct ?? 0;
  const versus = s.mejor_precio_vs_mercado_pct ?? (s.mejor_precio_confirmado ? pct(s.mejor_precio, s.oferta_mediana) : null);
  const ref = s.valor_mercado_cardmarket ?? s.oferta_mediana;
  const target = ref ? Math.round(ref * 0.92 * 100) / 100 : null;
  const facts = `${versus == null ? 'No hay una oferta confirmada para comparar.' : `La mejor oferta está un ${es(versus)} % ${versus <= 0 ? 'por debajo' : 'por encima'} de la referencia.`} El precio medio ${trend > 0 ? 'ha subido' : trend < 0 ? 'ha bajado' : 'no ha cambiado'}${trend ? ` un ${es(trend)} %` : ''} últimamente.`;
  let decision = 'neutral';
  if (versus != null && versus <= -8 && trend > -8) decision = 'comprar';
  else if (versus != null && trend >= 6 && versus <= 5) decision = 'comprar';
  else if (trend <= -5 || (versus != null && versus >= 12)) decision = 'esperar';
  const titulo = { comprar: 'Buen momento para comprar', esperar: 'Mejor esperar', neutral: 'Sin señales claras' }[decision];
  return { decision, titulo, motivo: facts, precio_objetivo: decision === 'esperar' ? target : null, confianza: 'baja', ia: false };
}
