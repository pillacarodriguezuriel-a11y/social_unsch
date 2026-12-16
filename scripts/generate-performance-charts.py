# -*- coding: utf-8 -*-
"""
Genera gráficos PNG reproducibles de rendimiento a partir de las mediciones JSON reales
en docs/08-rendimiento/{k6,cache,postgresql}/.

Uso:
  python scripts/generate-performance-charts.py
"""
import json
import os
import matplotlib

matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Patch

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PERF_DIR = os.path.join(ROOT, 'docs', '08-rendimiento')

AZUL = '#1d6fd8'
NARANJA = '#e86a24'
VERDE = '#0d9f6e'
ROJO = '#d63638'
TINTA = '#18181b'
GRIS = '#52525b'
REJILLA = '#e4e4e7'
BORDE = '#cbd5e1'

plt.rcParams.update({
    'figure.dpi': 200,
    'savefig.dpi': 200,
    'font.size': 9.2,
    'font.family': 'DejaVu Sans',
    'axes.edgecolor': BORDE,
    'axes.labelcolor': GRIS,
    'xtick.color': GRIS,
    'ytick.color': GRIS,
    'text.color': TINTA,
    'axes.grid': True,
    'grid.color': REJILLA,
    'grid.linewidth': 0.7,
    'axes.axisbelow': True,
    'legend.frameon': False,
    'figure.facecolor': 'white',
    'axes.facecolor': 'white',
})


def _estilo(ax, titulo, subtitulo=None, ylab=None, xlab=None):
    ax.spines['top'].set_visible(False)
    ax.spines['right'].set_visible(False)
    ax.spines['left'].set_color(BORDE)
    ax.spines['bottom'].set_color(BORDE)
    ax.tick_params(length=0)
    ax.set_title(titulo, fontsize=10.5, fontweight='bold', color=TINTA, loc='left',
                 pad=20 if subtitulo else 8)
    if subtitulo:
        ax.annotate(subtitulo, xy=(0, 1), xycoords='axes fraction',
                    textcoords='offset points', xytext=(0, 6),
                    fontsize=8.2, color=GRIS, va='bottom', ha='left')
    if ylab:
        ax.set_ylabel(ylab, fontsize=8.5)
    if xlab:
        ax.set_xlabel(xlab, fontsize=8.5)


def generar_k6():
    ruta_json = os.path.join(PERF_DIR, 'k6', 'k6-campana-2026-12-13.json')
    with open(ruta_json, encoding='utf-8') as fh:
        data = json.load(fh)

    fases_orden = [
        ('mezcla-10vu', '10 VU\n(base)'),
        ('mezcla-25vu', '25 VU\n(rampa)'),
        ('mezcla-50vu', '50 VU\n(rampa)'),
        ('mezcla-100vu', '100 VU\n(estrés)'),
        ('pico-corto-100vu', 'Pico\n100 VU'),
        ('recuperacion-10vu', 'Recup.\n10 VU'),
    ]
    por_nombre = {f['fase']: f for f in data['fases']}
    fases = [por_nombre[k] for k, _ in fases_orden]
    etiquetas = [lbl for _, lbl in fases_orden]
    x = list(range(len(fases)))

    rps = [f['metricas']['solicitudesPorSegundo'] for f in fases]
    p50 = [f['metricas']['latenciaMs']['p50'] for f in fases]
    p95 = [f['metricas']['latenciaMs']['p95'] for f in fases]

    fig, (a1, a2) = plt.subplots(1, 2, figsize=(10.8, 3.9))

    a1.bar(x, rps, 0.56, color=AZUL, zorder=3)
    for xi, val in zip(x, rps):
        a1.annotate(f'{val:.0f}', (xi, val), textcoords='offset points', xytext=(0, 5),
                    ha='center', fontsize=8.2, fontweight='bold', color=TINTA)
    a1.set_xticks(x)
    a1.set_xticklabels(etiquetas, fontsize=8)
    a1.set_ylim(0, max(rps) * 1.25)
    _estilo(a1, 'Caudal sostenido por escenario k6',
            '0 % de errores HTTP en pico y estrés (127.0.0.1 aislado)',
            'Solicitudes por segundo (req/s)')

    ancho = 0.34
    p1 = [xi - ancho / 2 for xi in x]
    p2 = [xi + ancho / 2 for xi in x]
    a2.bar(p1, p50, ancho * 0.9, color=VERDE, label='p50 (mediana)', zorder=3)
    a2.bar(p2, p95, ancho * 0.9, color=NARANJA, label='p95 (cola)', zorder=3)
    for px, val in zip(p2, p95):
        a2.annotate(f'{val:.0f}', (px, val), textcoords='offset points', xytext=(0, 4),
                    ha='center', fontsize=7.8, fontweight='bold', color=TINTA)
    a2.axhline(500, color=ROJO, linewidth=1.3, linestyle=(0, (5, 3)))
    a2.text(len(x) - 0.55, 535, 'Objetivo normal: p95 < 500 ms', ha='right', fontsize=7.8, color=ROJO)
    a2.set_xticks(x)
    a2.set_xticklabels(etiquetas, fontsize=8)
    a2.set_ylim(0, max(p95) * 1.24)
    a2.legend(loc='upper left', fontsize=8.2)
    _estilo(a2, 'Latencia p50 y p95 por fase y recuperación automática',
            'Tras el estrés y pico de 100 VU, p95 vuelve a 31,9 ms sin degradación residual',
            'Latencia HTTP (ms)')

    fig.tight_layout(w_pad=3.2)
    out1 = os.path.join(PERF_DIR, 'k6', 'caudal-y-latencia-2026-12-13.png')
    fig.savefig(out1, bbox_inches='tight', facecolor='white')
    plt.close(fig)

    # Figura 2: desglose por ruta a 50 VU y saturación del pool PostgreSQL
    f50 = por_nombre['mezcla-50vu']
    nombres_ruta = {
        'radar-estado': 'Radar estado (Redis)',
        'catalogs': 'Catálogos (caché Redis)',
        'chat-bandeja': 'Chat bandeja (PG)',
        'marketplace-lectura': 'Marketplace (PG + COUNT)',
        'feed-escritura': 'Feed escritura (PG)',
        'feed-lectura': 'Feed lectura (PG)',
    }
    rutas_ordenadas = sorted(f50['metricas']['porRuta'].items(), key=lambda kv: kv[1]['p95'])
    y = list(range(len(rutas_ordenadas)))
    vals_r = [kv[1]['p95'] for kv in rutas_ordenadas]
    cols_r = [VERDE if kv[0] in ('radar-estado', 'catalogs') else NARANJA for kv in rutas_ordenadas]
    lbls_r = [nombres_ruta.get(kv[0], kv[0]) for kv in rutas_ordenadas]

    fig2, (b1, b2) = plt.subplots(1, 2, figsize=(10.2, 3.6))
    b1.barh(y, vals_r, 0.56, color=cols_r, zorder=3)
    for yi, val in zip(y, vals_r):
        b1.annotate(f'{val:.0f} ms', (val, yi), textcoords='offset points', xytext=(5, 0),
                    va='center', fontsize=8, fontweight='bold', color=TINTA)
    b1.set_yticks(y)
    b1.set_yticklabels(lbls_r, fontsize=8.2)
    b1.set_xlim(0, max(vals_r) * 1.25)
    b1.grid(axis='y', visible=False)
    b1.legend(handles=[
        Patch(color=VERDE, label='Servido desde Redis / caché'),
        Patch(color=NARANJA, label='Consulta PostgreSQL (pool=15)'),
    ], loc='lower right', fontsize=7.8)
    _estilo(b1, 'Latencia p95 por ruta a 50 VU continuos',
            'Las rutas en memoria (<102 ms) se aíslan de la cola del pool PostgreSQL',
            xlab='Latencia p95 (ms)')

    fases_pool = ['mezcla-10vu', 'mezcla-25vu', 'mezcla-50vu', 'mezcla-100vu', 'recuperacion-10vu']
    etq_pool = ['10 VU', '25 VU', '50 VU', '100 VU', 'Recup.\n10 VU']
    xp = list(range(len(fases_pool)))
    conns = [por_nombre[k]['conexionesPostgres']['media'] for k in fases_pool]
    b2.bar(xp, conns, 0.52, color=AZUL, zorder=3)
    for xi, val in zip(xp, conns):
        b2.annotate(f'{val:.1f}', (xi, val), textcoords='offset points', xytext=(0, 5),
                    ha='center', fontsize=8.2, fontweight='bold', color=TINTA)
    b2.axhline(15, color=ROJO, linewidth=1.3, linestyle=(0, (5, 3)))
    b2.text(-0.35, 15.45, 'DB_POOL_MAX = 15', ha='left', fontsize=8, color=ROJO)
    b2.set_xticks(xp)
    b2.set_xticklabels(etq_pool, fontsize=8.2)
    b2.set_ylim(0, 18.2)
    _estilo(b2, 'Ocupación media del pool de conexiones PostgreSQL',
            'El techo de 15 conexiones se satura desde 25-50 VU sin think-time',
            'Conexiones abiertas (media)')

    fig2.tight_layout(w_pad=2.6)
    out2 = os.path.join(PERF_DIR, 'k6', 'recursos-y-rutas-2026-12-13.png')
    fig2.savefig(out2, bbox_inches='tight', facecolor='white')
    plt.close(fig2)
    print('Generados:', out1, out2)


def generar_cache():
    ruta_json = os.path.join(PERF_DIR, 'cache', 'cache-beneficio-2026-12-13.json')
    with open(ruta_json, encoding='utf-8') as fh:
        data = json.load(fh)

    comp = data['comparacion']
    tasas = [f"{c['tasa']} req/s" for c in comp]
    x = list(range(len(comp)))
    ancho = 0.34

    fig, (a1, a2) = plt.subplots(1, 2, figsize=(9.8, 3.6))

    con_p95 = [c['conCache']['p95'] for c in comp]
    sin_p95 = [c['sinCache']['p95'] for c in comp]
    a1.bar([xi - ancho / 2 for xi in x], con_p95, ancho * 0.9, color=VERDE, label='Con caché Redis', zorder=3)
    a1.bar([xi + ancho / 2 for xi in x], sin_p95, ancho * 0.9, color=NARANJA, label='Sin caché (PostgreSQL)', zorder=3)
    for xi, v1, v2 in zip(x, con_p95, sin_p95):
        a1.annotate(f'{v1:.2f}', (xi - ancho / 2, v1), textcoords='offset points', xytext=(0, 4),
                    ha='center', fontsize=8, fontweight='bold', color=TINTA)
        a1.annotate(f'{v2:.2f}', (xi + ancho / 2, v2), textcoords='offset points', xytext=(0, 4),
                    ha='center', fontsize=8, color=TINTA)
    a1.set_xticks(x)
    a1.set_xticklabels(tasas)
    a1.set_ylim(0, max(sin_p95) * 1.32)
    a1.legend(loc='upper left', fontsize=8.2)
    _estilo(a1, 'Latencia p95 en GET /api/v1/catalogs (0 descartadas)',
            'A 100 req/s la latencia p95 baja un 59,4 % (de 9,10 ms a 3,69 ms)',
            'Latencia p95 (ms)', 'Tasa de llegada constante')

    con_pg = [c['conCache']['conexionesPgMedia'] for c in comp]
    sin_pg = [c['sinCache']['conexionesPgMedia'] for c in comp]
    a2.bar([xi - ancho / 2 for xi in x], con_pg, ancho * 0.9, color=VERDE, label='Con caché Redis', zorder=3)
    a2.bar([xi + ancho / 2 for xi in x], sin_pg, ancho * 0.9, color=NARANJA, label='Sin caché (PostgreSQL)', zorder=3)
    for xi, v1, v2 in zip(x, con_pg, sin_pg):
        a2.annotate(f'{v1:.1f}', (xi - ancho / 2, v1), textcoords='offset points', xytext=(0, 4),
                    ha='center', fontsize=8, fontweight='bold', color=TINTA)
        a2.annotate(f'{v2:.1f}', (xi + ancho / 2, v2), textcoords='offset points', xytext=(0, 4),
                    ha='center', fontsize=8, fontweight='bold', color=TINTA)
    a2.axhline(15, color=ROJO, linewidth=1.3, linestyle=(0, (5, 3)))
    a2.text(-0.35, 13.6, 'DB_POOL_MAX = 15', ha='left', fontsize=8, color=ROJO)
    a2.set_xticks(x)
    a2.set_xticklabels(tasas)
    a2.set_ylim(0, 19.0)
    a2.legend(loc='upper left', fontsize=8.2)
    _estilo(a2, 'Descarga de conexiones a PostgreSQL (-100 % a 200 req/s)',
            'A 200 req/s evita 11 786 transacciones SQL y libera las 15 conexiones del pool',
            'Conexiones abiertas a PostgreSQL (media)', 'Tasa de llegada constante')

    fig.tight_layout(w_pad=3.2)
    out = os.path.join(PERF_DIR, 'cache', 'beneficio-cache-catalogos-2026-12-13.png')
    fig.savefig(out, bbox_inches='tight', facecolor='white')
    plt.close(fig)
    print('Generado:', out)


def generar_postgresql():
    ruta_json = os.path.join(PERF_DIR, 'postgresql', 'postgres-escalabilidad-2026-12-13.json')
    with open(ruta_json, encoding='utf-8') as fh:
        data = json.load(fh)

    etapas = data['etapas']
    etiquetas = [f"{e['publicacionesObjetivo']:,}".replace(',', ' ') for e in etapas]
    x = list(range(len(etapas)))

    def _mediana(bloque, qid):
        q = next(c for c in bloque['consultas'] if c['id'] == qid)
        return q['latenciaMs']['mediana']

    def _buffers(bloque, qid):
        q = next(c for c in bloque['consultas'] if c['id'] == qid)
        return q['plan']['bloquesLeidosCompartidos']

    antes_lat = [_mediana(e['antesMigracion011'], 'feed-listado-sin-filtro') for e in etapas]
    desp_lat = [_mediana(e['despuesMigracion011'], 'feed-listado-sin-filtro') for e in etapas]

    antes_buf = [_buffers(e['antesMigracion011'], 'feed-listado-sin-filtro') for e in etapas]
    desp_buf = [_buffers(e['despuesMigracion011'], 'feed-listado-sin-filtro') for e in etapas]

    fig, (a1, a2) = plt.subplots(1, 2, figsize=(10.2, 3.8))

    a1.plot(x, antes_lat, color=NARANJA, linewidth=2.1, marker='o', markersize=7.5,
            markerfacecolor=NARANJA, markeredgecolor='white', markeredgewidth=1.4,
            label='Antes (Seq Scan + Sort)')
    a1.plot(x, desp_lat, color=AZUL, linewidth=2.1, marker='o', markersize=7.5,
            markerfacecolor=AZUL, markeredgecolor='white', markeredgewidth=1.4,
            label='Después de migración 011 (Index Scan)')
    for xi, va, vd in zip(x, antes_lat, desp_lat):
        a1.annotate(f'{va:.2f}', (xi, va), textcoords='offset points', xytext=(0, 9),
                    ha='center', fontsize=8, fontweight='bold', color=TINTA)
        a1.annotate(f'{vd:.2f}', (xi, vd), textcoords='offset points', xytext=(0, -14),
                    ha='center', fontsize=8, fontweight='bold', color=AZUL)
    a1.set_xticks(x)
    a1.set_xticklabels(etiquetas, fontsize=8.2)
    a1.set_ylim(-3.2, max(antes_lat) * 1.42)
    a1.legend(loc='upper left', fontsize=8.2)
    _estilo(a1, 'Feed general hasta 200 000 filas: antes vs. migración 011',
            'A 200 000 filas la mediana cae de 25,75 ms a 0,99 ms (-96,15 %)',
            'Latencia mediana de consulta (ms)', 'Filas en feed_posts')

    ancho = 0.34
    a2.bar([xi - ancho / 2 for xi in x], antes_buf, ancho * 0.9, color=NARANJA, label='Antes (Seq Scan)', zorder=3)
    a2.bar([xi + ancho / 2 for xi in x], desp_buf, ancho * 0.9, color=AZUL, label='Después (Index Scan 011)', zorder=3)
    for xi, va, vd in zip(x, antes_buf, desp_buf):
        a2.annotate(f'{va:,}'.replace(',', ' '), (xi - ancho / 2, va), textcoords='offset points', xytext=(0, 4),
                    ha='center', fontsize=7.6, fontweight='bold', color=TINTA)
        a2.annotate(str(vd), (xi + ancho / 2, vd), textcoords='offset points', xytext=(0, 4),
                    ha='center', fontsize=7.6, fontweight='bold', color=AZUL)
    a2.set_yscale('symlog')
    a2.set_ylim(0, 35000)
    a2.set_xticks(x)
    a2.set_xticklabels(etiquetas, fontsize=8.2)
    a2.legend(loc='upper left', fontsize=8.2)
    _estilo(a2, 'Bloques compartidos leídos en PostgreSQL (escala log)',
            'A 200 000 filas baja de 6 136 bloques (200 016 filas) a 17 bloques (26 filas)',
            'Bloques shared_buffers leídos', 'Filas en feed_posts')

    fig.tight_layout(w_pad=3.2)
    out = os.path.join(PERF_DIR, 'postgresql', 'escalabilidad-feed-011-2026-12-13.png')
    fig.savefig(out, bbox_inches='tight', facecolor='white')
    plt.close(fig)
    print('Generado:', out)


def generar_backend_scale():
    ruta_json = os.path.join(PERF_DIR, 'backend', 'backend-escalabilidad-1vs2-2026-12-14.json')
    if not os.path.exists(ruta_json):
        return
    with open(ruta_json, encoding='utf-8') as fh:
        data = json.load(fh)

    escenarios = data['escenarios']
    nombres = {
        '1-instancia-pool-16': '1 instancia\n(pool 1x16 = 16)',
        '2-instancias-pool-8x2': '2 instancias\n(pool 2x8 = 16)',
        '2-instancias-pool-15x2': '2 instancias\n(pool 2x15 = 30)',
    }
    etiquetas = [nombres.get(e['escenario'], e['escenario']) for e in escenarios]
    x = list(range(len(escenarios)))

    rps = [e['metricasK6']['solicitudesPorSegundo'] for e in escenarios]
    p50 = [e['metricasK6']['latenciaMs']['p50'] for e in escenarios]
    p95 = [e['metricasK6']['latenciaMs']['p95'] for e in escenarios]
    p99 = [e['metricasK6']['latenciaMs']['p99'] for e in escenarios]

    fig, (a1, a2) = plt.subplots(1, 2, figsize=(10.4, 3.8))

    colores_rps = [AZUL, NARANJA, VERDE]
    a1.bar(x, rps, 0.52, color=colores_rps, zorder=3)
    for xi, val in zip(x, rps):
        a1.annotate(f'{val:.0f} req/s', (xi, val), textcoords='offset points', xytext=(0, 5),
                    ha='center', fontsize=8.2, fontweight='bold', color=TINTA)
    a1.set_xticks(x)
    a1.set_xticklabels(etiquetas, fontsize=8.2)
    a1.set_ylim(0, max(rps) * 1.25)
    _estilo(a1, 'Caudal mixto (50 VU continuos, proxy round-robin)',
            '+6,3 % con igual presupuesto SQL (16); +30,2 % al ampliar pool a 30',
            'Solicitudes por segundo (req/s)')

    ancho = 0.25
    a2.bar([xi - ancho for xi in x], p50, ancho * 0.92, color=VERDE, label='p50 (mediana)', zorder=3)
    a2.bar(x, p95, ancho * 0.92, color=AZUL, label='p95', zorder=3)
    a2.bar([xi + ancho for xi in x], p99, ancho * 0.92, color=NARANJA, label='p99 (cola)', zorder=3)
    for xi, v50, v95, v99 in zip(x, p50, p95, p99):
        a2.annotate(f'{v50:.1f}', (xi - ancho, v50), textcoords='offset points', xytext=(0, 4),
                    ha='center', fontsize=7.6, fontweight='bold', color=TINTA)
        a2.annotate(f'{v95:.1f}', (xi, v95), textcoords='offset points', xytext=(0, 4),
                    ha='center', fontsize=7.6, fontweight='bold', color=TINTA)
        a2.annotate(f'{v99:.0f}', (xi + ancho, v99), textcoords='offset points', xytext=(0, 4),
                    ha='center', fontsize=7.6, fontweight='bold', color=TINTA)
    a2.set_xticks(x)
    a2.set_xticklabels(etiquetas, fontsize=8.2)
    a2.set_ylim(0, max(p99) * 1.28)
    a2.legend(loc='upper left', fontsize=8.0)
    _estilo(a2, 'Latencias p50, p95 y p99: efecto del particionamiento del pool',
            'Dividir 16 conexiones (2x8) baja p50 (-27,9 %) pero eleva p95/p99 sin PgBouncer',
            'Latencia HTTP (ms)')

    fig.tight_layout(w_pad=3.0)
    out = os.path.join(PERF_DIR, 'backend', 'escalabilidad-1vs2-2026-12-14.png')
    fig.savefig(out, bbox_inches='tight', facecolor='white')
    plt.close(fig)
    print('Generado:', out)


if __name__ == '__main__':
    generar_k6()
    generar_cache()
    generar_postgresql()
    generar_backend_scale()
