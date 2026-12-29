"""Monta os arquivos de dados do site a partir das bases públicas.

Uso:
  python ferramentas/gerar.py baixar  PASTA   baixa as bases (cerca de 600 MB)
  python ferramentas/gerar.py montar  PASTA   gera cidades.json, crimes/, bairros/ e busca.json

Os links e os períodos ficam logo abaixo. Para atualizar, troque os dois e rode de novo.
Contornos de bairro (uma vez só, precisa do Node):
  npx mapshaper PASTA/bairros.zip -filter "['35','43'].includes(CD_MUN.slice(0,2))" \
    -filter-fields CD_MUN,NM_BAIRRO -simplify 12% keep-shapes -clean -split CD_MUN \
    -o PASTA/contornos/ singles format=topojson quantization=10000
"""
import csv, html, io, json, multiprocessing as mp, os, re, sys, unicodedata, urllib.parse, urllib.request, zipfile
from collections import Counter, defaultdict
from datetime import date, timedelta

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MJ = 'https://www.gov.br/mj/pt-br/assuntos/sua-seguranca/seguranca-publica/estatistica/download/dnsp-base-de-dados/bancovde-%d.xlsx/@@download/file'
SP = 'https://www.ssp.sp.gov.br/assets/estatistica/transparencia/spDados/SPDadosCriminais_%d.xlsx'
RS = 'https://www.ssp.rs.gov.br/upload/arquivos/202612/'
MG = 'https://dados.mg.gov.br/dataset/29d89d80-8aaf-438b-a80f-70bb64d10f6f/resource/'
FONTES = {
    'vde25.xlsx': MJ % 2025, 'vde26.xlsx': MJ % 2026,
    'sp2025.xlsx': SP % 2025, 'sp2026.xlsx': SP % 2026,
    'rs25.zip': RS + '11160657-spj-dados-abertos-ocorrencias-jan-dez-2025-em-07-12-2026.zip',
    'rs26.zip': RS + '11160511-spj-dados-abertos-ocorrencias-jan-nov-2026-em-07-12-2026.zip',
    'rjm.csv': 'https://www.ispdados.rj.gov.br/Arquivos/BaseMunicipioMensal.csv',
    'mg25.csv': MG + 'd23fed6e-c59a-488e-a1da-72c5091edb30/download/crimes_violentos_2025.csv',
    'mg26.csv': MG + '476f959e-e4bc-4960-b5c4-b3c22fc6fefb/download/crimes_violentos_2026.csv',
    'mgf.csv': 'https://dados.mg.gov.br/dataset/36350775-2812-4c83-a30f-6ad548403100/resource/ed016a05-7b1f-4284-950e-4f3c11620258/download/furto_consumado.csv',
    'pe.xlsx': 'https://www.sds.pe.gov.br/images/ESTATÍSTICAS/GACE/Microdados_de_CVP_-_Disponível_janeiro_de_2014_a_novembro_de_2026.xlsx',
    'ba25.pdf': 'https://www.ba.gov.br/ssp/sites/site-ssp/files/2026-03/05_OUTROS_DELITOS_ESTADO_2025.pdf',
    'pop.json': 'https://servicodados.ibge.gov.br/api/v3/agregados/6579/periodos/2025/variaveis/9324?localidades=N6[all]',
    'bairros.zip': 'https://geoftp.ibge.gov.br/organizacao_do_territorio/malhas_territoriais/malhas_de_setores_censitarios__divisoes_intramunicipais/censo_2022/bairros/shp/BR/BR_bairros_CD2022.zip',
}
ATE_NOV = ('2025-12', '2026-11')   # RS, RJ, MG e PE
ATE_OUT = ('2025-11', '2026-10')   # SP
T_NOV, T_OUT = 'dezembro de 2025 a novembro de 2026', 'novembro de 2025 a outubro de 2026'
LETAIS = {'Homicídio doloso', 'Feminicídio', 'Roubo seguido de morte (latrocínio)', 'Lesão corporal seguida de morte'}
APELIDO = {('BA', 'muquem do sao francisco'): 2922250, ('BA', 'santa terezinha'): 2928505, ('MG', 'dona euzebia'): 3122900,
           ('MG', 'sao tome das letras'): 3165206, ('PE', 'sao caitano'): 2613107, ('RN', 'campo grande'): 2401305,
           ('RN', 'januario cicco'): 2405306, ('SE', 'amparo do sao francisco'): 2800100, ('SP', 'florinea'): 3516101,
           ('TO', 'tabocao'): 1708254, ('RS', 'santana do livramento'): 4317103, ('RS', 'fazenda vila nova'): 4308078,
           ('RS', 'dr mauricio cardoso'): 4306734, ('RS', 'pinto bandeira bento gonc'): 4314548, ('PE', 'itamaraca'): 2607604,
           ('PE', 'belem de sao francisco'): 2601607}


def norm(s):
    s = unicodedata.normalize('NFD', s).encode('ascii', 'ignore').decode().lower()
    return re.sub('[^a-z0-9]+', ' ', s).strip()


ABREV = {'jd': 'jardim', 'jrd': 'jardim', 'jard': 'jardim', 'vl': 'vila', 'pq': 'parque', 'pque': 'parque', 'res': 'residencial',
         'cj': 'conjunto', 'conj': 'conjunto', 'hab': 'habitacional', 'nsa': 'nossa', 'sra': 'senhora', 'sta': 'santa', 'sto': 'santo',
         'n': 'nossa', 's': 'senhora', 'pres': 'presidente', 'dr': 'doutor', 'cid': 'cidade', 'lot': 'loteamento', 'bal': 'balneario'}
SEM_NOME = {'', 'null', 'nao informado', 'outros', 'outro', 'sem bairro', 'nao consta', 'nc', 'ni', 'x', 'xx', 'xxx', 'sn', 'bairro',
            'ignorado', 'desconhecido', 'nao ha', 'nao sabe', 'nao identificado', 'sem informacao'}


def chave(nome, cidade=''):
    n = norm(re.sub(r'\(.*?\)', ' ', nome))
    p = n.split()
    p = [ABREV.get(w, w) if not (w in ('n', 's') and not re.search(r'\bn s\b', n)) else w for w in p]
    n = ' '.join(p)
    n = re.sub(r'^bairro ', '', n)
    if n == 'centro ' + cidade: n = 'centro'
    return '' if n in SEM_NOME or n.isdigit() or len(n) < 3 else n


MIUDAS = {'de', 'da', 'do', 'das', 'dos', 'e'}
def titulo(s):
    s = re.sub(r'\s*\(.*?\)\s*', ' ', s).strip()
    p = re.split(r'(\s+)', s.lower())
    r = ''.join(w if w in MIUDAS and i else (w.upper() if re.fullmatch('[ivx]{2,4}', w) else w[:1].upper() + w[1:]) for i, w in enumerate(p))
    return re.sub(r'^(Jd|Vl|Pq|Cj)\.? ', lambda m: {'Jd': 'Jardim ', 'Vl': 'Vila ', 'Pq': 'Parque ', 'Cj': 'Conjunto '}[m[1]], r)


def grava(cam, x):
    cam = os.path.join(RAIZ, cam); os.makedirs(os.path.dirname(cam), exist_ok=True)
    with open(cam, 'w', encoding='utf8', newline='\n') as f: json.dump(x, f, ensure_ascii=False, separators=(',', ':'))


def le(cam):
    with open(cam, encoding='utf8') as f: return json.load(f)


def baixar(pasta):
    os.makedirs(pasta, exist_ok=True)
    for n, u in FONTES.items():
        d = os.path.join(pasta, n)
        if os.path.exists(d): print('já existe', n); continue
        r = urllib.request.Request(urllib.parse.quote(u, safe=':/?=[]@%&'), headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(r, timeout=600) as f, open(d + '.tmp', 'wb') as g:
            while b := f.read(1 << 20): g.write(b)
        os.replace(d + '.tmp', d); print(n, os.path.getsize(d) // 1000, 'KB')


def linhas(z, folha, cols, ss=None):
    """Lê uma planilha enorme linha a linha, sem carregar tudo na memória."""
    pat = re.compile((r'<c r="(%s)\d+"([^>]*)>(?:<is><t[^>]*>([^<]*)</t></is>|<v>([^<]*)</v>)' % '|'.join(cols)).encode())
    f, buf, cab = z.open(folha), b'', True
    while b := f.read(1 << 24):
        buf += b; k = buf.rfind(b'</row>')
        if k < 0: continue
        parte, buf = buf[:k], buf[k + 6:]
        for r in parte.split(b'</row>'):
            if cab: cab = False; continue
            yield {c.decode(): (ss[int(v)] if b't="s"' in a else (t or v).decode()) for c, a, t, v in pat.findall(r)}


def textos(z):
    raw = z.read('xl/sharedStrings.xml').decode('utf8')
    return [html.unescape(''.join(re.findall(r'<t[^>]*>([^<]*)</t>', x))) for x in re.findall(r'<si>(.*?)</si>|<si/>', raw, re.S)]


def dia(v): return (date(1899, 12, 30) + timedelta(int(float(v)))).strftime('%Y-%m')


def ler_mj(a):
    pasta, ano = a; C = Counter()
    for d in linhas(zipfile.ZipFile(f'{pasta}/vde{ano}.xlsx'), 'xl/worksheets/sheet1.xml', 'ABCDK'):
        if html.unescape(d.get('C', '')) in LETAIS and float(d.get('K') or 0): C[(d['A'], norm(html.unescape(d['B'])), dia(d['D']))] += int(float(d['K']))
    return C


CAT_SP = {'FURTO - OUTROS': 0, 'FURTO DE CARGA': 0, 'FURTO DE VEÍCULO': 1, 'ROUBO - OUTROS': 2, 'ROUBO DE CARGA': 2, 'ROUBO A BANCO': 2,
          'ROUBO DE VEÍCULO': 3, 'LESÃO CORPORAL DOLOSA': 4, 'HOMICÍDIO DOLOSO': 5, 'LATROCÍNIO': 5, 'LESÃO CORPORAL SEGUIDA DE MORTE': 5,
          'ESTUPRO': 6, 'ESTUPRO DE VULNERÁVEL': 6}
CATS = ['Furto', 'Furto de veículo', 'Roubo', 'Roubo de veículo', 'Lesão corporal', 'Assassinato', 'Estupro']


def ler_sp(a):
    pasta, ano, n = a; z = zipfile.ZipFile(f'{pasta}/sp{ano}.xlsx'); ss = textos(z); C = Counter()
    for d in linhas(z, f'xl/worksheets/sheet{n}.xml', ['AD', 'M', 'P', 'Q', 'X', 'Y', 'Z'], ss):
        k = CAT_SP.get(d.get('X', '').strip())
        if k is None: continue
        if not ATE_OUT[0] <= f"{int(float(d['Z']))}-{int(float(d['Y'])):02d}" <= ATE_OUT[1]: continue
        try:
            la, lo = round(float(d['P']), 4), round(float(d['Q']), 4)
            if not (-26 < la < -19 and -54 < lo < -44): la = lo = 0
        except (KeyError, ValueError): la = lo = 0
        C[(int(float(d['AD'])), d.get('M', '').strip(), lo, la, k)] += 1
    return C


def cat_rs(t):
    if t.startswith('FURTO') or t == 'OUTROS FURTOS': return 1 if t.startswith('FURTO DE VEICULO') else 0
    if 'LATROCINIO' in t or 'COM MORTE' in t: return 5
    if t.startswith('ROUBO') or t == 'OUTROS ROUBOS': return 3 if t.startswith('ROUBO DE VEICULO') else 2
    if t.startswith('LESAO CORPORAL') and 'CULPOSA' not in t: return 5 if 'MORTE' in t else 4
    if t.startswith('HOMICIDIO DOLOSO') or t.startswith('FEMINICIDIO'): return 5
    if t.startswith('ESTUPRO'): return 6


def ler_rs(a):
    pasta, ano = a; z = zipfile.ZipFile(f'{pasta}/rs{ano}.zip'); C, T = Counter(), Counter()
    with z.open(z.infolist()[0]) as h:
        t = io.TextIOWrapper(h, 'latin1'); next(t)
        for l in t:
            p = l.split(';', 10)
            if len(p) < 10 or not ATE_NOV[0] <= p[1][6:10] + '-' + p[1][3:5] <= ATE_NOV[1] or p[5] != 'Consumado': continue
            k = cat_rs(p[4].strip())
            if k is not None: C[(norm(p[6]), p[8].strip(), k)] += 1; T[(k, p[4].strip())] += 1
    return C, T


def arcos(t):
    e, d = t['transform']['scale'], t['transform']['translate']; r = []
    for a in t['arcs']:
        x = y = 0; q = []
        for p in a: x += p[0]; y += p[1]; q.append((x * e[0] + d[0], y * e[1] + d[1]))
        r.append(q)
    return r


def aneis(g, A):
    def anel(ids):
        r = []
        for i in ids: a = A[i] if i >= 0 else A[~i][::-1]; r += a[1:] if r else a
        return r
    if not g.get('arcs'): return []
    return [anel(x) for x in g['arcs']] if g['type'] == 'Polygon' else [anel(x) for p in g['arcs'] for x in p]


def dentro(pts, R):
    """Par-ímpar para um conjunto de pontos. Devolve os índices que caem na área."""
    if not R: return []
    xs = [p[0] for r in R for p in r]; ys = [p[1] for r in R for p in r]
    a, b, c, d = min(xs), max(xs), min(ys), max(ys); s = []
    for i, (x, y) in pts:
        if a <= x <= b and c <= y <= d:
            f = False
            for r in R:
                for (x1, y1), (x2, y2) in zip(r, r[1:]):
                    if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: f = not f
            if f: s.append(i)
    return s


def bairros_cidade(a):
    """Monta uma cidade: por contorno quando há coordenada (SP), por nome escrito no boletim no resto."""
    ib, cidade, uf, itens, arq, prop = a
    topo = le(arq) if os.path.exists(arq) else None
    geos = list(topo['objects'].values())[0]['geometries'] if topo else []
    nome_g = [g['properties'].get(prop) or '' for g in geos]
    porchave = {}
    for i, n in enumerate(nome_g): porchave.setdefault(chave(n, cidade), i)
    total = sum(v for *_, v in itens); usou = False
    if geos and uf == 'SP':
        A = arcos(topo); pts = list({(lo, la) for _, lo, la, _, _ in itens if lo}); onde = {}; idx = list(enumerate(pts))
        for i, g in enumerate(geos):
            for j in dentro(idx, aneis(g, A)): onde.setdefault(pts[j], i)
        L, sem = defaultdict(lambda: [0] * 6), 0
        for b, lo, la, k, v in itens:
            i = onde.get((lo, la)) if lo else None
            if i is None: i = porchave.get(chave(b, cidade))
            if i is None or not nome_g[i]: sem += v
            else: L[norm(nome_g[i])][k] += v; 
        if sum(map(sum, L.values())) >= .6 * total:
            usou = True; rot = {}
            for n in nome_g: rot.setdefault(norm(n), titulo(n))
            lista = [[rot[n], sum(c), c] for n, c in L.items()]
    if not usou:
        L, N, P, sem = defaultdict(lambda: [0] * 6), defaultdict(Counter), defaultdict(lambda: defaultdict(int)), 0
        for b, lo, la, k, v in itens:
            c = chave(b, cidade)
            if not c: sem += v; continue
            L[c][k] += v; N[c][b] += v
            if lo: P[c][(lo, la)] += v
        lista = []
        for c, x in L.items():
            # nome mais usado, preferindo a versão com acento
            n = max(N[c], key=lambda s: (any(ord(q) > 127 for q in s) and N[c][s] * 8 >= max(N[c].values()), N[c][s]))
            l = [titulo(n), sum(x), x]
            if P[c]:
                q = sorted((p[0], v) for p, v in P[c].items()); w = sorted((p[1], v) for p, v in P[c].items())
                def med(q):
                    m, s = sum(v for _, v in q) / 2, 0
                    for p, v in q:
                        s += v
                        if s >= m: return round(p, 4)
                l += [med(q), med(w)]
            lista.append(l)
        if sum(1 for l in lista if l[1] > 1) > 3:
            sem += sum(l[1] for l in lista if l[1] < 2); lista = [l for l in lista if l[1] > 1]
    lista.sort(key=lambda l: (-l[1], l[0]))
    pos = {}
    for i, l in enumerate(lista): pos.setdefault(norm(l[0]) if usou else chave(l[0], cidade), i)
    mapa = False
    if geos:
        cor = 0; vis = set()
        for g, n in zip(geos, nome_g):
            i = pos.get(norm(n) if usou else chave(n, cidade), -1); g['properties'] = {'nome': titulo(n), 'i': i}
            if i >= 0 and i not in vis: vis.add(i); cor += lista[i][1]
        if usou or cor >= .4 * total:
            mapa = True; topo['objects'] = {'b': list(topo['objects'].values())[0]}; grava(f'bairros/mapa/{ib}.json', topo)
            if not usou: lista = [l[:3] for l in lista]
    return ib, total, sem, lista, mapa, usou


def montar(pasta):
    velho = le(f'{RAIZ}/ferramentas/base.json')
    cid = velho['cidades']; nome = {(c[2], norm(c[1])): c[0] for c in cid} | APELIDO; uf_de = {c[0]: c[2] for c in cid}; por6 = {c[0] // 10: c[0] for c in cid}
    pop = {int(x['localidade']['id']): int(x['serie']['2025']) for x in le(f'{pasta}/pop.json')[0]['resultados'][0]['series']}
    with mp.Pool(5) as pool:
        sp = pool.map_async(ler_sp, [(pasta, 2025, 3), (pasta, 2026, 2), (pasta, 2026, 3)], 1)
        mj = pool.map_async(ler_mj, [(pasta, 25), (pasta, 26)], 1); rs = pool.map_async(ler_rs, [(pasta, 25), (pasta, 26)], 1)
        mj, sp, rs = mj.get(), sp.get(), rs.get()

        # mortes por cidade: ano de 2025 e janeiro a novembro dos dois anos
        M = defaultdict(lambda: [0, 0, 0]); perdeu = Counter()
        for c in mj:
            for (u, m, ym), v in c.items():
                i = nome.get((u, m))
                if not i: perdeu[(u, m)] += v; continue
                if ym[:4] == '2025': M[i][0] += v; M[i][1] += v * (ym <= '2025-11')
                elif ym <= '2026-11': M[i][2] += v
        RJ = defaultdict(lambda: [0] * 7)
        for i in [i for i in M if uf_de[i] == 'RJ']: del M[i]
        for r in csv.DictReader(io.open(f'{pasta}/rjm.csv', encoding='latin1'), delimiter=';'):
            ym = f"{r['ano']}-{int(r['mes']):02d}"; i = int(r['fmun_cod']); q = lambda k: int(r[k] or 0)
            if r['ano'] == '2025': M[i][0] += q('cvli'); M[i][1] += q('cvli') * (ym <= '2025-11')
            elif '2026-01' <= ym <= '2026-11': M[i][2] += q('cvli')
            if ATE_NOV[0] <= ym <= ATE_NOV[1]:
                for k, v in enumerate((q('total_furtos') - q('furto_veiculos'), q('furto_veiculos'), q('total_roubos') - q('roubo_veiculo'), q('roubo_veiculo'), q('lesao_corp_dolosa'), q('cvli'), q('estupro'))): RJ[i][k] += v
        print('mortes sem cidade informada:', sum(perdeu.values()), [k for k in perdeu if k[1] != 'nao informado'])
        semdado = {5101837}  # Boa Esperança do Norte, instalada em 2025, ainda fora da base do MJ
        grava('cidades.json', [[*c[:5], pop[c[0]], *(M[c[0]] if c[0] not in semdado else [None] * 3)] for c in cid])

        F = {}
        def estado(u, D, cats, periodo, orgao, url, nota=''):
            F[u] = {'periodo': periodo, 'orgao': orgao, 'url': url}
            grava(f'crimes/{u}.json', {'periodo': periodo, 'orgao': orgao, 'url': url, 'nota': nota, 'cats': cats, 'c': {str(k): v for k, v in sorted(D.items())}})
            print(u, len(D), 'cidades', [sum(x) for x in zip(*D.values())])
        sem5 = lambda D: {k: v[:5] + v[6:] for k, v in D.items()}; C6 = CATS[:5] + CATS[6:]
        estado('RJ', sem5(RJ), C6, T_NOV, 'ISP-RJ', 'https://www.ispdados.rj.gov.br/')

        # SP
        S, Sb = {c[0]: [0] * 7 for c in cid if c[2] == 'SP'}, defaultdict(Counter)
        for c in sp:
            for (i, b, lo, la, k), v in c.items():
                if i not in S: continue
                S[i][k] += v
                if k < 6: Sb[i][(b, lo, la, k)] += v
        estado('SP', sem5(S), C6, T_OUT, 'SSP-SP', 'https://www.ssp.sp.gov.br/estatistica/consultas')

        # RS
        R, Rb, T = {c[0]: [0] * 7 for c in cid if c[2] == 'RS'}, defaultdict(Counter), Counter(); fora = Counter()
        for c, t in rs:
            T += t
            for (m, b, k), v in c.items():
                i = nome.get(('RS', m))
                if not i: fora[m] += v; continue
                R[i][k] += v
                if k < 6: Rb[i][(b, 0, 0, k)] += v
        print('RS sem par', fora); print('RS tipos', [(k, t, v) for (k, t), v in T.most_common(60)])
        estado('RS', sem5(R), C6, T_NOV, 'SSP-RS', 'https://www.ssp.rs.gov.br/dados-abertos')

        # MG: furto e roubo já incluem veículo
        G = {c[0]: [0] * 3 for c in cid if c[2] == 'MG'}
        for arq in ('mg25.csv', 'mg26.csv', 'mgf.csv'):
            for r in csv.DictReader(io.open(f'{pasta}/{arq}', encoding='utf-8-sig'), delimiter=';'):
                n = r['natureza']; k = {'FURTO CONSUMADO': 0, 'ROUBO CONSUMADO': 1, 'ESTUPRO CONSUMADO': 2, 'ESTUPRO DE VULNERAVEL CONSUMADO': 2}.get(n)
                if k is None or r['registros'] in ('', '0') or not ATE_NOV[0] <= f"{r.get('ano') or r.get('ano_fato')}-{int(r['mes']):02d}" <= ATE_NOV[1]: continue
                i = int(r.get('cod_municipio') or r.get('cod_ibge')); i = por6.get(i, i)
                if i in G: G[i][k] += int(r['registros'])
        estado('MG', G, ['Furto, com veículos', 'Roubo, com veículos', 'Estupro'], T_NOV, 'Sejusp-MG', 'https://dados.mg.gov.br/')

        # BA, tabela em PDF
        import pymupdf
        B = {}; ruim = 0
        for pg in pymupdf.open(f'{pasta}/ba25.pdf'):
            tx = pg.get_text()
            for m in re.finditer(r'(?m)^(29\d{4})\b(.*?)(?=^29\d{4}\b|\Z)', tx, re.S):
                nums = re.findall(r'(?m)^\s*(\d[\d.]*)\s*$', m[2]); i = por6.get(int(m[1]))
                if not i or len(nums) < 10: ruim += 1; continue
                v = [int(x.replace('.', '')) for x in nums[:10]]; B[i] = [v[0], v[1] + v[2] + v[3] + v[4], v[5], v[7]]
        print('BA linhas ruins', ruim)
        estado('BA', B, ['Furto de veículo', 'Roubo', 'Roubo de veículo', 'Estupro'], 'janeiro a dezembro de 2025', 'SSP-BA', 'https://www.ba.gov.br/ssp/', 'Roubo soma pedestre, ônibus, residência e carga. A Bahia não publica furto comum por cidade.')

        # PE
        import openpyxl
        P = {c[0]: [0] for c in cid if c[2] == 'PE'}; fora = Counter()
        for r in openpyxl.load_workbook(f'{pasta}/pe.xlsx', read_only=True).worksheets[0].iter_rows(min_row=2, values_only=True):
            if r[0] and hasattr(r[0], 'strftime') and ATE_NOV[0] <= r[0].strftime('%Y-%m') <= ATE_NOV[1]:
                i = nome.get(('PE', norm(r[2] or '')))
                if i: P[i][0] += int(r[4] or 0)
                else: fora[r[2]] += r[4] or 0
        print('PE sem par', fora)
        estado('PE', P, ['Crimes violentos contra o patrimônio'], T_NOV, 'SDS-PE', 'https://www.sds.pe.gov.br/estatisticas', 'São roubos de todo tipo, extorsão mediante sequestro e roubo a banco, somados pela própria secretaria.')

        # bairros
        cn = {c[0]: norm(c[1]) for c in cid}; tarefas = []
        for u, X in (('SP', Sb), ('RS', Rb)):
            for i, c in X.items():
                arq, prop = (f'{RAIZ}/ferramentas/distritos-sp.json', 'nome') if i == 3550308 else (f'{pasta}/contornos/{i}.json', 'NM_BAIRRO')
                tarefas.append((i, cn[i], u, [(*k, v) for k, v in c.items()], arq, prop))
        tarefas.sort(key=lambda t: -len(t[3])); busca, com, est = [], {}, Counter()
        for i, tot, sem, lista, mapa, usou in pool.imap_unordered(bairros_cidade, tarefas, 2):
            if not lista: continue
            u = uf_de[i]
            nota = ('O bairro vem do endereço do registro.' if usou else 'O bairro é o que foi escrito no boletim, então podem existir nomes parecidos em separado.')
            grava(f'bairros/{i}.json', {**F[u], 'nota': nota, 'cats': CATS[:6], 'total': tot, 'sem': sem, 'mapa': mapa, 'lista': lista})
            com[i] = len(lista); est[(u, 'contorno' if mapa else 'pontos' if len(lista[0]) > 3 else 'lista')] += 1; est[u, 'reg'] += tot; est[u, 'sem'] += sem
            busca += [[l[0], i, l[1]] for l in lista if l[1] >= 100]
        print(est)

    for i, b in velho['bairros'].items():  # Belo Horizonte e Rio, via Crime Brasil
        grava(f'bairros/{i}.json', {'periodo': b['periodo'], 'orgao': b['orgao'], 'url': b['url'], 'via': 'Crime Brasil', 'nota': b['nota'], 'cats': [], 'total': b['total'], 'sem': 0, 'mapa': True, 'tipos': b['tipos'], 'lista': b['lista']})
        com[int(i)] = len(b['lista'])
        busca += [[n, int(i), l[1]] for l in b['lista'] for n in l[0].split(', ')]
    busca.sort(key=lambda b: -b[2]); grava('busca.json', [b[:2] for b in busca])
    grava('dados.json', {'estados': velho['estados'], 'crimes': sorted(F), 'bairros': {str(k): v for k, v in sorted(com.items())}})
    print('cidades com bairro', len(com), '| busca', len(busca))


if __name__ == '__main__':
    if len(sys.argv) != 3 or sys.argv[1] not in ('baixar', 'montar'): sys.exit(__doc__)
    {'baixar': baixar, 'montar': montar}[sys.argv[1]](sys.argv[2])
