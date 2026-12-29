'use strict';
const $ = i => document.getElementById(i);
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt() + ';');
const f1 = x => x.toLocaleString('pt-BR', {minimumFractionDigits: 1, maximumFractionDigits: 1});
const F = x => x.toLocaleString('pt-BR', {maximumFractionDigits: 0});
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const slug = s => norm(s).replace(/ /g, '-');
const ic = n => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;

const NU = {AC:'Acre',AL:'Alagoas',AP:'Amapá',AM:'Amazonas',BA:'Bahia',CE:'Ceará',DF:'Distrito Federal',ES:'Espírito Santo',GO:'Goiás',MA:'Maranhão',MT:'Mato Grosso',MS:'Mato Grosso do Sul',MG:'Minas Gerais',PA:'Pará',PB:'Paraíba',PR:'Paraná',PE:'Pernambuco',PI:'Piauí',RJ:'Rio de Janeiro',RN:'Rio Grande do Norte',RS:'Rio Grande do Sul',RO:'Rondônia',RR:'Roraima',SC:'Santa Catarina',SP:'São Paulo',SE:'Sergipe',TO:'Tocantins'};
const UFS = Object.keys(NU);
const IND = {
  mv: ['Mortes violentas', 'mortes violentas por 100 mil habitantes'],
  rc: ['Roubo de celular', 'roubos de celular por 100 mil habitantes'],
  fc: ['Furto de celular', 'furtos de celular por 100 mil habitantes'],
  rv: ['Roubo de veículo', 'roubos por 100 mil veículos'],
  fv: ['Furto de veículo', 'furtos por 100 mil veículos'],
};
const ANUARIO = 'https://forumseguranca.org.br/wp-content/uploads/2026/07/anuario-2026.pdf';
const SINESP = 'https://www.gov.br/mj/pt-br/assuntos/sua-seguranca/seguranca-publica/estatistica';
const MORTE = 'Assassinatos', MINPOP = 50000, RIO = 3304557, SAMPA = 3550308;
// posições em cidades.json
const ID = 0, NOME = 1, UF = 2, LON = 3, LAT = 4, POP = 5, M25 = 6, M25P = 7, M26P = 8;

let D, C, CI, BUSCA = [];
let uf = null, cid = null, bai = null, outro = null;   // onde a pessoa está
let ind = 'mv', met = MORTE, cat = -1;                  // o que o mapa mostra
let crimes = null, B = null;                            // arquivos do estado e da cidade
let todas = false, pequenas = false, vez = 0, map, pronto = false;

const cache = {};
const pega = u => cache[u] ??= fetch(u).then(r => { if (!r.ok) throw Error(u); return r.json(); }).catch(e => { delete cache[u]; throw e; });
const topo = async u => { const t = await pega(u); return topojson.feature(t, Object.values(t.objects)[0]); };

/* ---------- números ---------- */
const taxa = (n, pop) => n == null ? null : n / pop * 1e5;
const cidadesDe = u => C.filter(c => c[UF] === u);
/** Contagem de uma cidade na medida escolhida. null quando a fonte não tem o número. */
function conta(c, m = met) {
  if (m === MORTE) return c[M25];
  const k = crimes ? crimes.cats.indexOf(m) : -1;
  return k < 0 ? null : crimes.c[c[ID]]?.[k] ?? null;
}
function taxaGrupo(l, m) {
  let n = 0, p = 0;
  for (const c of l) { const v = conta(c, m); if (v != null) { n += v; p += c[POP]; } }
  return p ? n / p * 1e5 : null;
}
const valBairro = x => cat < 0 ? x[1] : x[2][cat];
const compara = (v, b) => {
  if (!b) return '';
  const d = Math.round((v / b - 1) * 100);
  return Math.abs(d) < 5 ? 'na média' : d >= 100 ? `${f1(v / b)} vezes` : `${F(Math.abs(d))}% ${d > 0 ? 'acima' : 'abaixo'}`;
};

/* ---------- placa (filtro) ---------- */
function placa() {
  const b = bai != null && B ? B.lista[bai] : null, tem = cid && D.bairros[cid];
  const linha = (id, rot, val, vago, off) => `<button type="button" data-f="${id}" class="${val ? '' : 'vago'}" ${off ? 'disabled' : ''} aria-haspopup="dialog"><small>${rot}</small><b>${esc(val || vago)}</b>${ic('seta')}</button>`;
  $('limpar').hidden = !uf;
  $('filtro').innerHTML = '<div class="aro">' +
    linha('uf', 'Estado', uf && NU[uf], 'Escolher') +
    linha('cid', 'Cidade', cid && CI[cid][NOME], uf ? 'Escolher' : '–', !uf) +
    linha('bai', 'Bairro', b && b[0], !cid ? '–' : tem ? 'Escolher' : 'Sem dados', !tem) + '</div>';
}

/* ---------- janela de escolha ---------- */
let modo, itens = [], vistos = [], at = 0, dono;
const LIM = 300;
function abre(m, el) {
  modo = m; dono = el;
  const t = {uf: 'Escolha o estado', cid: `Cidades: ${NU[uf]}`, bai: cid ? `Bairros: ${CI[cid][NOME]}` : '', cmp: 'Comparar com', tudo: 'Buscar pelo nome'}[m];
  if (m === 'uf') itens = UFS.map(u => ({n: NU[u], d: u, h: 'uf-' + u.toLowerCase()})).sort((a, b) => a.n.localeCompare(b.n, 'pt'));
  if (m === 'cid') itens = cidadesDe(uf).map(c => ({n: c[NOME], d: D.bairros[c[ID]] ? 'com bairros' : '', h: 'c-' + c[ID]})).sort((a, b) => a.n.localeCompare(b.n, 'pt'));
  if (m === 'bai' || m === 'cmp') itens = B.lista.map((x, i) => ({n: x[0], d: F(x[1]), i})).filter(x => m === 'bai' || x.i !== bai);
  if (m === 'tudo') itens = [
    ...UFS.map(u => ({n: NU[u], d: 'Estado', h: 'uf-' + u.toLowerCase()})),
    ...[...C].sort((a, b) => b[POP] - a[POP]).map(c => ({n: c[NOME], d: 'Cidade, ' + c[UF], h: 'c-' + c[ID]})),
    ...BUSCA.map(([n, id]) => ({n, d: `Bairro, ${CI[id][NOME]}`, h: `c-${id}/${slug(n)}`}))];
  // primeira linha: volta um nível
  if (m === 'uf' && uf) itens.unshift({n: 'Brasil inteiro', d: '', h: ''});
  if (m === 'cid' && cid) itens.unshift({n: 'Todas as cidades', d: '', h: 'uf-' + uf.toLowerCase()});
  if (m === 'bai' && bai != null) itens.unshift({n: 'Todos os bairros', d: '', h: 'c-' + cid});
  for (const x of itens) x.k = norm(x.n);
  $('esc-t').textContent = t;
  $('esc-q').value = '';
  $('esc-q').placeholder = {uf: 'Digite o estado', cid: 'Digite a cidade', tudo: 'Estado, cidade ou bairro'}[m] || 'Digite o bairro';
  filtra();
  const d = $('esc'); d.style.cssText = '';
  d.showModal();
  if (innerWidth > 760) {
    const r = el.getBoundingClientRect(), topoY = Math.max(12, Math.min(r.bottom + 6, innerHeight - d.offsetHeight - 12));
    d.style.left = Math.max(12, Math.min($('filtro').getBoundingClientRect().left, innerWidth - d.offsetWidth - 12)) + 'px'; d.style.top = topoY + 'px';
  }
  $('esc-q').focus();
}
function filtra() {
  const q = norm($('esc-q').value); at = 0;
  if (!q) vistos = modo === 'tudo' ? [] : itens;
  else {
    const peso = k => k === q ? 0 : k.startsWith(q) ? 1 : (' ' + k).includes(' ' + q) ? 2 : k.includes(q) ? 3 : 9;
    vistos = itens.map((x, i) => [x, peso(x.k), i]).filter(x => x[1] < 9).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(x => x[0]);
  }
  const resto = vistos.length - LIM; vistos = vistos.slice(0, LIM);
  $('esc-l').innerHTML = vistos.map((x, i) => `<div role="option" id="op${i}" data-i="${i}" aria-selected="${!i}"><span>${esc(x.n)}</span><small>${esc(x.d)}</small></div>`).join('')
    + (resto > 0 ? `<p>Mais ${F(resto)}. Digite para encontrar.</p>` : '')
    || (q ? `<p>Nada com “${esc($('esc-q').value)}”. Confira a grafia${modo === 'tudo' ? ' ou busque pela cidade' : modo === 'bai' ? ' ou veja a lista no painel' : ''}.</p>` : '<p>Digite o nome de um estado, cidade ou bairro.</p>');
  $('esc-l').scrollTop = 0; marca(0);
}
function marca(i) {
  $('esc-l').querySelector('[aria-selected=true]')?.setAttribute('aria-selected', 'false');
  at = i; const e = $('op' + i);
  if (e) { e.setAttribute('aria-selected', 'true'); e.scrollIntoView({block: 'nearest'}); $('esc-q').setAttribute('aria-activedescendant', 'op' + i); }
  else $('esc-q').removeAttribute('aria-activedescendant');
}
function usa(i) {
  const x = vistos[i]; if (!x) return;
  const m = modo; $('esc').close();
  if (m === 'cmp') { outro = x.i; painel(false); }
  else if (m === 'bai' && x.h == null) escolhe(x.i, true);
  else ir(x.h);
}
$('esc-q').addEventListener('input', filtra);
$('esc-q').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); usa(at); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (vistos.length) marca((at + (e.key === 'ArrowDown' ? 1 : -1) + vistos.length) % vistos.length); }
});
$('esc-l').addEventListener('click', e => { const o = e.target.closest('[data-i]'); if (o) usa(+o.dataset.i); });
$('esc-x').addEventListener('click', () => $('esc').close());
$('esc').addEventListener('click', e => { if (e.target === $('esc')) $('esc').close(); });
$('filtro').addEventListener('click', e => { const b = e.target.closest('button'); if (b) abre(b.dataset.f, b); });
$('direto').addEventListener('click', e => abre('tudo', e.currentTarget));
$('inicio').addEventListener('click', () => ir(''));
$('limpar').addEventListener('click', () => { ir(''); $('filtro').querySelector('button').focus(); });

/* ---------- painel ---------- */
const barra = (p, n, v, w, a = '', on) => `<${a ? 'button type="button"' : 'div'} class="r ${p == null ? 's' : ''} ${on ? 'on' : ''}" ${a} ${on ? 'aria-current="true"' : ''}>${p == null ? '' : `<span class="p">${p}</span>`}<span>${n}</span><b>${v}</b><i style="--w:${w}%"></i></${a ? 'button' : 'div'}>`;
const chips = (l, sel, attr) => `<div class="chips">${l.map(([k, n]) => `<button type="button" data-${attr}="${esc(k)}" aria-pressed="${k === sel}">${esc(n)}</button>`).join('')}</div>`;
const link = (u, t) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`;
const fonteMorte = u => u === 'RJ' ? `Assassinatos de 2025: ${link('https://www.ispdados.rj.gov.br/', 'ISP-RJ')}.` : `Assassinatos de 2025: ${link(SINESP, 'Ministério da Justiça, Sinesp')}.`;
const EXPLICA = 'Assassinatos somam homicídio doloso, feminicídio, latrocínio e lesão seguida de morte.';
const fecho = '<p>População: estimativa do IBGE para 2025. Em emergência, ligue 190.</p>';

function painelBrasil() {
  const l = UFS.map(u => [u, D.estados[u][ind]]).sort((a, b) => b[1] - a[1]);
  return `<h1>${IND[ind][0]} no Brasil</h1>
    <p class="sub"><b>${f1(D.estados.BR[ind])}</b> ${IND[ind][1]} em 2025. A maior taxa é ${artigo(l[0][0])} ${NU[l[0][0]]}.</p>
    ${chips(Object.entries(IND).map(([k, v]) => [k, v[0]]), ind, 'ind')}
    ${l.map(([u, v], i) => barra(i + 1 + 'º', NU[u], f1(v), v / l[0][1] * 100, `data-ir="uf-${u.toLowerCase()}"`)).join('')}
    <div class="fontes"><p>Taxas de 2025 do ${link(ANUARIO, 'Anuário Brasileiro de Segurança Pública 2026')}. Mortes violentas incluem as causadas por policiais.</p>
    <p>Todas as cidades têm assassinatos. ${lista(D.crimes.map(u => NU[u]))} têm também roubos e outros crimes. São Paulo e Rio Grande do Sul têm bairros em quase todas as cidades, e há bairros também em Belo Horizonte e no Rio.</p>${fecho}</div>`;
}
const artigo = u => ({BA:'a da', PB:'a da', DF:'a do', AC:'a do', AP:'a do', AM:'a do', CE:'a do', ES:'a do', MA:'a do', PA:'a do', PR:'a do', PI:'a do', RJ:'a do', RN:'a do', RS:'a do', TO:'a do'}[u] || 'a de');
const lista = l => l.slice(0, -1).join(', ') + ' e ' + l.at(-1);
const medidas = () => [MORTE, ...(crimes ? crimes.cats : [])];

function painelEstado() {
  const cs = cidadesDe(uf), ms = medidas(), media = taxaGrupo(cs, met);
  let l = cs.map(c => [c, taxa(conta(c), c[POP])]).filter(x => x[1] != null);
  const grandes = l.filter(x => x[0][POP] >= MINPOP), filtra = !pequenas && grandes.length >= 3, tot = l.length;
  if (filtra) l = grandes;
  l.sort((a, b) => b[1] - a[1] || b[0][POP] - a[0][POP]);
  const v = todas ? l : l.slice(0, 10), max = l[0]?.[1] || 1, E = D.estados[uf];
  return `<h1>${met} em cada cidade</h1>
    <p class="sub">${NU[uf]}: <b>${f1(media)}</b> por 100 mil habitantes, ${met === MORTE ? 'em 2025' : 'de ' + crimes.periodo}.</p>
    ${ms.length > 1 ? chips(ms.map(m => [m, m]), met, 'met') : ''}
    ${v.map(([c, t], i) => barra(i + 1 + 'º', `${esc(c[NOME])} <small>${F(conta(c))} ${conta(c) === 1 ? 'caso' : 'casos'}</small>`, f1(t), t / max * 100, `data-ir="c-${c[ID]}"`)).join('')}
    ${l.length > 10 ? `<button type="button" class="bot mais" data-todas>${todas ? 'Mostrar só as 10 primeiras' : `Mostrar as ${F(l.length)}`}</button>` : ''}
    ${grandes.length >= 3 && grandes.length < tot ? `<button type="button" class="bot mais" data-peq>${pequenas ? 'Tirar cidades com menos de 50 mil habitantes' : 'Incluir cidades com menos de 50 mil habitantes'}</button>` : ''}
    ${filtra ? '' : '<p class="nota">Em cidade pequena, um único caso já faz a taxa disparar. Olhe também o número de casos.</p>'}
    <section><h2>${NU[uf]} e o Brasil</h2><table><thead><tr><th scope="col">Taxa de 2025</th><th scope="col">Estado</th><th scope="col">Brasil</th></tr></thead><tbody>
    ${Object.keys(IND).map(k => `<tr><th scope="row">${IND[k][0]}</th><td>${f1(E[k])}</td><td>${f1(D.estados.BR[k])}</td></tr>`).join('')}</tbody></table>
    <p class="sub">Por 100 mil habitantes. Nos dois de veículo, por 100 mil veículos.</p></section>
    <div class="fontes"><p>${EXPLICA} ${fonteMorte(uf)}</p>
    ${crimes ? `<p>Outros crimes: ${link(crimes.url, crimes.orgao)}, ${crimes.periodo}. ${esc(crimes.nota)}</p>` : `<p>Este estado não tem base pública conhecida de roubos e furtos por cidade. Por isso as cidades mostram só assassinatos.</p>`}
    <p>Estado e Brasil: ${link(ANUARIO, 'Anuário 2026')}. Mortes violentas incluem as causadas por policiais, e assassinatos não.</p>${fecho}</div>`;
}

function painelCidade() {
  const c = CI[cid], cs = cidadesDe(uf), linhas = medidas().map(m => [m, conta(c, m), taxaGrupo(cs, m)]).filter(x => x[1] != null);
  let h = `<h1>${esc(c[NOME])}, ${c[UF]}</h1><p class="sub">${F(c[POP])} habitantes</p>`;
  if (B) h += blocoBairros();
  h += `<section><h2>${B ? 'A cidade toda' : 'Crimes registrados'}</h2>`;
  if (linhas.length) h += `<table><thead><tr><th scope="col">Crime</th><th scope="col">Casos</th><th scope="col">Por 100 mil hab.</th><th scope="col">Média do estado</th></tr></thead><tbody>
    ${linhas.map(([m, n, e]) => `<tr><th scope="row">${m}</th><td>${F(n)}</td><td>${f1(taxa(n, c[POP]))}</td><td>${f1(e)}${n && c[POP] >= 20000 ? `<br><small>${compara(taxa(n, c[POP]), e)}</small>` : ''}</td></tr>`).join('')}</tbody></table>`;
  if (c[M25] == null) h += '<p class="nota">Esta cidade foi instalada em 2025 e ainda não aparece na base do Ministério da Justiça.</p>';
  else h += `<p class="sub">Assassinatos de janeiro a novembro: ${F(c[M25P])} em 2025 e ${F(c[M26P])} em 2026.</p>`;
  if (c[POP] < 20000 && linhas.length) h += '<p class="nota">Cidade pequena: um único caso já muda muito a taxa. Olhe mais o número de casos.</p>';
  h += '</section>';
  if (!B) h += `<p class="nota">${D.bairros[cid] ? 'Não consegui carregar os bairros agora. Recarregue a página para tentar de novo.' : `${uf === 'SP' || uf === 'RS' ? 'Esta cidade não tem registros com bairro informado.' : `${esc(c[NOME])} não tem base pública conhecida com os crimes por bairro.`}`}</p>`;
  h += `<div class="fontes"><p>${EXPLICA} ${fonteMorte(uf)}</p>`;
  if (crimes) h += `<p>Outros crimes: ${link(crimes.url, crimes.orgao)}, ${crimes.periodo}. ${esc(crimes.nota)}</p>`;
  else h += '<p>Este estado não tem base pública conhecida de roubos e furtos por cidade.</p>';
  if (B) h += `<p>Bairros: ${B.via ? `${B.orgao}, compilados pela ${link(B.url, B.via)}` : link(B.url, B.orgao)}, ${esc(B.periodo.replace(/^Dados por bairro /, '').toLowerCase())}. ${esc(B.nota)}${B.mapa ? ` Contornos: ${+cid === SAMPA ? 'distritos da Prefeitura de São Paulo' : 'IBGE, Censo 2022'}.` : ''}</p>`;
  return h + fecho + '</div>';
}

function blocoBairros() {
  const rio = +cid === RIO, L = B.lista, s = bai != null ? L[bai] : null, o = s && outro != null ? L[outro] : null;
  const ord = L.map((x, i) => [x, i, valBairro(x)]).filter(x => x[2] > 0).sort((a, b) => b[2] - a[2]), v = todas ? ord : ord.slice(0, 10), max = ord[0]?.[2] || 1;
  const lugar = i => 1 + L.filter(x => x[1] > L[i][1]).length;
  let h = '';
  if (s) {
    h += `<div class="bai"><h2>${esc(s[0])}</h2><p>${F(s[1])} ${s[1] === 1 ? 'registro' : 'registros'}${rio ? ' na área da delegacia' : ''}, ${lugar(bai)}º de ${F(L.length)} ${rio ? 'áreas' : 'bairros'}.</p>`;
    if (B.cats.length) h += `<table><thead><tr><th scope="col">Crime</th><th scope="col">${o ? esc(s[0]) : 'Casos'}</th>${o ? `<th scope="col">${esc(o[0])}</th>` : ''}</tr></thead><tbody>
      ${B.cats.map((n, k) => `<tr><th scope="row">${n}</th><td>${F(s[2][k])}</td>${o ? `<td>${F(o[2][k])}</td>` : ''}</tr>`).join('')}</tbody></table>`;
    else if (o) h += [s, o].map(x => barra(null, esc(x[0]), F(x[1]), x[1] / Math.max(s[1], o[1]) * 100)).join('');
    h += `<div class="acoes"><button type="button" class="bot" data-cmp>${o ? 'Trocar a comparação' : 'Comparar com outro bairro'}</button>${o ? '<button type="button" class="bot" data-semcmp>Tirar comparação</button>' : ''}<button type="button" class="bot" data-limpa>Ver todos</button></div></div>`;
  }
  h += `<section><h2>${rio ? 'Áreas' : 'Bairros'} com mais registros</h2><p class="sub">${esc(B.periodo.replace(/^Dados/, 'dados')).replace(/^./, x => x.toUpperCase())}${B.cats.length ? `, ${F(B.total - B.sem)} registros com bairro${B.sem ? ` e ${F(B.sem)} sem` : ''}` : ''}.</p>
    ${B.cats.length ? chips([['-1', 'Todos'], ...B.cats.map((n, k) => [String(k), n])], String(cat), 'cat') : ''}
    ${v.map(([x, i, n]) => barra(1 + ord.filter(y => y[2] > n).length + 'º', esc(x[0]), F(n), n / max * 100, `data-bai="${i}"`, i === bai)).join('') || '<p class="sub">Nenhum registro deste crime com bairro informado.</p>'}
    ${ord.length > 10 ? `<button type="button" class="bot mais" data-todas>${todas ? 'Mostrar só os 10 primeiros' : `Mostrar os ${F(ord.length)}`}</button>` : ''}
    <p class="nota">Mais registros não quer dizer, sozinho, mais perigo. Centro e comércio recebem muita gente de fora, bairro grande soma mais, e só conta o que virou boletim.</p></section>`;
  if (B.tipos) h += `<section><h2>Crimes mais comuns na cidade</h2>${B.tipos.map(([t, q]) => barra(null, esc(t), F(q), q / B.tipos[0][1] * 100)).join('')}</section>`;
  return h;
}
function painel(topoP = true) {
  const P = $('painel'), foco = document.activeElement?.closest?.('#painel button')?.dataset, y = P.scrollTop;
  P.innerHTML = !uf ? painelBrasil() : !cid ? painelEstado() : painelCidade();
  P.scrollTop = topoP ? 0 : y;
  const ch = P.querySelector('.chips [aria-pressed=true]'); if (ch) ch.parentElement.scrollLeft = ch.offsetLeft - ch.parentElement.clientWidth / 2 + ch.offsetWidth / 2;
  // mantém o foco do teclado no mesmo botão depois de redesenhar
  if (foco && !topoP) for (const [k, v] of Object.entries(foco)) P.querySelector(`[data-${k}="${CSS.escape(v)}"]`)?.focus({preventScroll: true});
  placa();
  document.title = (bai != null && B ? B.lista[bai][0] + ', ' : '') + (cid ? `${CI[cid][NOME]}, ${uf}` : uf ? NU[uf] : 'Crimes por estado, cidade e bairro') + ' · Segurança no Brasil';
}
$('painel').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if ('ir' in d) ir(d.ir);
  else if (d.ind) { ind = d.ind; painel(false); pinta(false); }
  else if (d.met) { met = d.met; painel(false); pinta(false); }
  else if (d.cat) { cat = +d.cat; painel(false); pinta(false); }
  else if (d.bai) escolhe(+d.bai, true);
  else if ('todas' in d) { todas = !todas; painel(false); }
  else if ('peq' in d) { pequenas = !pequenas; painel(false); }
  else if ('cmp' in d) abre('cmp', b);
  else if ('semcmp' in d) { outro = null; painel(false); }
  else if ('limpa' in d) ir('c-' + cid);
});

/* ---------- endereço da página ---------- */
const ir = h => { if (location.hash.slice(1) === h) rota(); else location.hash = h; };
function escolhe(i, foca) {
  bai = i; if (outro === i) outro = null;
  history.replaceState(null, '', `#c-${cid}/${slug(B.lista[i][0])}`);
  painel(); marcaMapa(foca);
}
async function rota() {
  const h = decodeURIComponent(location.hash.slice(1)), m = h.match(/^c-(\d{7})(?:\/(.+))?$/), v = ++vez;
  let u = null, c = null;
  if (/^uf-[a-z]{2}$/.test(h) && NU[h.slice(3).toUpperCase()]) u = h.slice(3).toUpperCase();
  else if (m && CI[m[1]]) { c = +m[1]; u = CI[c][UF]; }
  const [cr, ba] = await Promise.all([
    u && D.crimes.includes(u) ? pega(`crimes/${u}.json`).catch(() => null) : null,
    c && D.bairros[c] ? pega(`bairros/${c}.json`).catch(() => null) : null]);
  if (v !== vez) return;
  if (u !== uf || c !== cid) { todas = false; pequenas = false; cat = -1; }
  uf = u; cid = c; crimes = cr; B = ba; outro = null; bai = null;
  if (!medidas().includes(met)) met = MORTE;
  if (B && m?.[2]) { const i = B.lista.findIndex(x => x[0].split(', ').some(n => slug(n) === m[2]) || slug(x[0]) === m[2]); if (i >= 0) bai = i; }
  painel(); pinta();
}

/* ---------- mapa ---------- */
const escuro = matchMedia('(prefers-color-scheme:dark)'), calmo = matchMedia('(prefers-reduced-motion:reduce)').matches;
const pal = () => escuro.matches
  ? {r: ['#7d3b2c', '#a04a32', '#c4603f', '#e58d66', '#f8c5a3'], n: '#2a3446', l: '#141a26', a: '#0d121b', s: '#ffd84d'}
  : {r: ['#e2a47e', '#d17f57', '#b85a38', '#943824', '#601913'], n: '#c9d1dc', l: '#ffffff', a: '#dfe7f0', s: '#123a7c'};
const vazio = {type: 'FeatureCollection', features: []};
const quebras = v => { const s = v.filter(x => x > 0).sort((a, b) => a - b); return [...new Set([.2, .4, .6, .8].map(q => s[Math.floor(q * s.length)]))].filter(x => x > s[0]); };
const cor = q => { const p = pal(), e = ['step', ['get', 'v'], p.r[0]]; q.forEach((x, i) => e.push(x, p.r[i + 1])); return ['case', ['<', ['get', 'v'], 0], p.n, q.length ? e : p.r[0]]; };
function legenda(t, q, d, sem) {
  const p = pal(), g = d ? f1 : F;
  $('leg').innerHTML = esc(t) + `<div>${[...q, null].map((x, i) => `<span><i style="background:${p.r[i]}"></i>${!q.length ? 'até o máximo' : !i ? 'até ' + g(q[0]) : x === null ? g(q[i - 1]) + '+' : g(q[i - 1])}</span>`).join('')}${sem ? `<span><i style="background:${p.n}"></i>sem dado</span>` : ''}</div>`;
}
function caixa(fs) { const b = [180, 90, -180, -90], a = c => typeof c[0] === 'number' ? (b[0] = Math.min(b[0], c[0]), b[1] = Math.min(b[1], c[1]), b[2] = Math.max(b[2], c[0]), b[3] = Math.max(b[3], c[1])) : c.forEach(a); fs.forEach(x => x.geometry && a(x.geometry.coordinates)); return b; }
const vai = b => map.fitBounds([[b[0], b[1]], [b[2], b[3]]], {padding: innerWidth <= 760 ? {top: 12, left: 12, right: 12, bottom: 80} : {top: 40, left: 40, right: 60, bottom: 90}, duration: calmo ? 0 : 700, maxZoom: 13});
function centro(g) { let m = null, ma = 0; for (const p of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) { let a = 0, x = 0, y = 0; const r = p[0]; for (let i = 0; i < r.length - 1; i++) { const k = r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; a += k; x += (r[i][0] + r[i + 1][0]) * k; y += (r[i][1] + r[i + 1][1]) * k; } if (Math.abs(a) > ma) { ma = Math.abs(a); m = [x / 3 / a, y / 3 / a]; } } return m; }
const FORA = {RN: [24, -6], PB: [28, 0], PE: [36, 4], AL: [24, 8], SE: [22, 12], ES: [22, 0], RJ: [18, 14], GO: [-14, 16], DF: [0, -2], SC: [16, 2]};
let marcas = [], esta, geoB = null;
function rotulos(l) { marcas.forEach(m => m.remove()); marcas = l.map(([t, c, o]) => { const e = document.createElement('div'); e.className = 'rot'; e.textContent = t; return new maplibregl.Marker({element: e, offset: o || [0, 0]}).setLngLat(c).addTo(map); }); }
/** Nomes dos maiores bairros, sem deixar um em cima do outro. */
function semColisao(l, b, n) { const w = (b[2] - b[0]) || 1, h = (b[3] - b[1]) || 1, ok = []; for (const x of l) { if (ok.length >= n) break; if (!ok.some(y => Math.abs(x[1][0] - y[1][0]) < w * .24 && Math.abs(x[1][1] - y[1][1]) < h * .06)) ok.push(x); } return ok; }

async function pinta(mover = true) {
  if (!pronto) return; const v = vez, p = pal();
  try {
    esta ??= await topo('estados.json');
    const mun = uf ? await topo(`mun/${uf}.json`) : null, bg = B?.mapa ? await topo(`bairros/mapa/${cid}.json`) : null;
    if (v !== vez) return;
    const pontos = B && !bg ? B.lista.map((x, i) => [x, i]).filter(([x]) => x.length > 3) : [], bairros = bg || pontos.length;
    const qe = quebras(UFS.map(u => D.estados[u][ind]));
    map.getSource('uf').setData({...esta, features: esta.features.map(x => ({...x, properties: {uf: x.properties.uf, v: D.estados[x.properties.uf][ind]}}))});
    map.setPaintProperty('uf', 'fill-color', uf ? p.n : cor(qe)); map.setPaintProperty('uf', 'fill-opacity', uf ? .45 : 1);
    map.setPaintProperty('fundo', 'background-color', p.a);
    for (const l of ['ufl', 'munl', 'bail']) map.setPaintProperty(l, 'line-color', p.l);
    let qm = [];
    if (mun) {
      const t = {}; for (const c of cidadesDe(uf)) t[c[ID]] = taxa(conta(c), c[POP]);
      qm = quebras(Object.values(t).filter(x => x != null));
      map.getSource('mun').setData({...mun, features: mun.features.map(x => ({...x, properties: {id: x.properties.id, v: t[x.properties.id] ?? -1}}))});
    } else map.getSource('mun').setData(vazio);
    map.setPaintProperty('mun', 'fill-color', bairros ? p.n : cor(qm)); map.setPaintProperty('mun', 'fill-opacity', bairros ? .55 : 1);
    map.setPaintProperty('munl', 'line-width', uf === 'MG' || uf === 'SP' ? .5 : .8);
    let qb = []; geoB = bg;
    if (bairros) qb = quebras(B.lista.map(valBairro));
    map.getSource('bai').setData(bg ? {...bg, features: bg.features.map(x => ({...x, properties: {nome: x.properties.nome, i: x.properties.i, v: x.properties.i < 0 ? -1 : valBairro(B.lista[x.properties.i])}}))} : vazio);
    map.setPaintProperty('bai', 'fill-color', cor(qb));
    const mb = Math.max(1, ...pontos.map(([x]) => valBairro(x)));
    map.getSource('pon').setData({type: 'FeatureCollection', features: pontos.filter(([x]) => valBairro(x) > 0).sort((a, b) => valBairro(b[0]) - valBairro(a[0])).map(([x, i]) => ({type: 'Feature', geometry: {type: 'Point', coordinates: [x[3], x[4]]}, properties: {nome: x[0], i, v: valBairro(x), r: 5 + 17 * Math.sqrt(valBairro(x) / mb)}}))});
    map.setPaintProperty('pon', 'circle-color', cor(qb)); map.setPaintProperty('pon', 'circle-stroke-color', p.l);
    map.setFilter('muns', ['==', ['get', 'id'], cid || 0]); map.setPaintProperty('muns', 'line-width', bg ? 0 : bairros ? 1.5 : 3);
    for (const [l, k] of [['muns', 'line-color'], ['bais', 'line-color'], ['pons', 'circle-stroke-color']]) map.setPaintProperty(l, k, p.s);
    if (bairros) legenda((cat < 0 ? 'Registros' : B.cats[cat]) + (+cid === RIO ? ' por área' : ' por bairro'), qb, false, !!bg);
    else if (uf) legenda(met + ' por 100 mil hab.', qm, true, false);
    else legenda(IND[ind][0] + (ind[1] === 'v' && ind !== 'mv' ? ' por 100 mil veículos' : ' por 100 mil hab.'), qe, true, false);
    if (bairros) {
      const b = bg ? caixa(bg.features) : miolo(pontos), viu = new Set();
      const c = bg ? bg.features.filter(x => x.properties.i >= 0 && !viu.has(x.properties.i) && viu.add(x.properties.i)).sort((a, b) => valBairro(B.lista[b.properties.i]) - valBairro(B.lista[a.properties.i])).map(x => [x.properties.nome, centro(x.geometry)])
        : pontos.slice().sort((a, b) => valBairro(b[0]) - valBairro(a[0])).slice(0, 30).map(([x]) => [x[0], [x[3], x[4]]]);
      rotulos(semColisao(c, b, innerWidth <= 760 ? 4 : 9));
      if (mover) vai(b);
    } else {
      const maiores = mun ? cidadesDe(uf).sort((a, b) => b[POP] - a[POP]).slice(0, 25).map(c => [c[NOME], [c[LON], c[LAT]]]) : [];
      rotulos(cid ? [[CI[cid][NOME], [CI[cid][LON], CI[cid][LAT]]]] : uf ? semColisao(maiores, caixa(mun.features), innerWidth <= 760 ? 4 : 8) : esta.features.map(x => [x.properties.uf, centro(x.geometry), FORA[x.properties.uf]]));
      if (mover) { const x = cid && mun.features.filter(x => x.properties.id === cid); if (x?.length) vai(caixa(x)); else if (cid) map.jumpTo({center: [CI[cid][LON], CI[cid][LAT]], zoom: 9}); else vai(caixa((mun || esta).features)); }
    }
    marcaMapa(bai != null && mover); $('carga').textContent = '';
  } catch (e) { console.error(e); if (v === vez) $('carga').textContent = 'Não consegui carregar esta parte do mapa. Os números do painel continuam valendo.'; }
}
/** Onde está a maior parte dos registros, para o zoom não ir atrás de um ponto isolado. */
function miolo(pts) {
  const fx = k => { const s = pts.map(([x]) => [x[k], x[1]]).sort((a, b) => a[0] - b[0]), t = s.reduce((n, x) => n + x[1], 0); let n = 0, a, b; for (const [q, w] of s) { n += w; if (a == null && n >= t * .03) a = q; if (b == null && n >= t * .97) b = q; } return [a, b]; };
  const [x1, x2] = fx(3), [y1, y2] = fx(4), m = .004; return [x1 - m, y1 - m, x2 + m, y2 + m];
}
function marcaMapa(foca) {
  if (!pronto) return;
  map.setFilter('bais', ['==', ['get', 'i'], bai ?? -9]); map.setFilter('pons', ['==', ['get', 'i'], bai ?? -9]);
  if (!foca || bai == null) return;
  const x = B.lista[bai], g = geoB?.features.filter(q => q.properties.i === bai);
  if (g?.length) { const b = caixa(g), dx = (b[2] - b[0]) * .8, dy = (b[3] - b[1]) * .8; vai([b[0] - dx, b[1] - dy, b[2] + dx, b[3] + dy]); }
  else if (x.length > 3) map.easeTo({center: [x[3], x[4]], zoom: Math.max(map.getZoom(), 13), duration: calmo ? 0 : 700});
}
function mapa() {
  const fonte = {type: 'geojson', data: vazio}, contorno = (id, s, w, c = '#fff', x = {}) => ({id, type: 'line', source: s, paint: {'line-color': c, 'line-width': w}, ...x}), fill = s => ({id: s, type: 'fill', source: s, paint: {'fill-color': '#ccc'}});
  try {
    map = new maplibregl.Map({container: 'gl', attributionControl: false, dragRotate: false, pitchWithRotate: false, minZoom: 2, maxZoom: 15, center: [-54, -14.5], zoom: 3,
      locale: {'NavigationControl.ZoomIn': 'Aproximar', 'NavigationControl.ZoomOut': 'Afastar', 'Map.Title': 'Mapa'},
      style: {version: 8, sources: {uf: fonte, mun: fonte, bai: fonte, pon: fonte}, layers: [{id: 'fundo', type: 'background', paint: {'background-color': pal().a}},
        fill('uf'), contorno('ufl', 'uf', 1.2), fill('mun'), contorno('munl', 'mun', .8), fill('bai'), contorno('bail', 'bai', .8),
        contorno('muns', 'mun', 3, '#000', {filter: ['==', ['get', 'id'], 0]}), contorno('bais', 'bai', 3.5, '#000', {filter: ['==', ['get', 'i'], -9]}),
        {id: 'pon', type: 'circle', source: 'pon', paint: {'circle-radius': ['get', 'r'], 'circle-color': '#ccc', 'circle-opacity': .88, 'circle-stroke-width': 1, 'circle-stroke-color': '#fff'}},
        {id: 'pons', type: 'circle', source: 'pon', filter: ['==', ['get', 'i'], -9], paint: {'circle-radius': ['+', ['get', 'r'], 3], 'circle-opacity': 0, 'circle-stroke-width': 3.5, 'circle-stroke-color': '#000'}}]}});
  } catch (e) { $('carga').textContent = 'O mapa precisa de aceleração gráfica, que não está ativa neste navegador. O filtro e os números funcionam normalmente.'; return; }
  map.touchZoomRotate.disableRotation(); map.addControl(new maplibregl.NavigationControl({showCompass: false}), 'top-right');
  const pop = new maplibregl.Popup({closeButton: false, closeOnClick: false, offset: 12, maxWidth: '240px'}), semHover = matchMedia('(hover:none)');
  const alvo = p => map.queryRenderedFeatures(p, {layers: ['pon', 'bai', 'mun', 'uf']})[0];
  map.on('mousemove', e => {
    const x = alvo(e.point); map.getCanvas().style.cursor = x ? 'pointer' : ''; if (!x || semHover.matches) { pop.remove(); return; }
    const q = x.properties, l = x.layer.id; let n, t;
    if (l === 'bai' || l === 'pon') { n = q.nome; t = q.v < 0 ? 'Sem registro com este nome' : F(q.v) + (+cid === RIO ? ' na área da delegacia' : q.v === 1 ? ' registro' : ' registros'); }
    else if (l === 'mun') { const c = CI[q.id], k = c && conta(c); n = c?.[NOME] || ''; t = q.v < 0 ? 'Sem dado' : `${F(k)} ${k === 1 ? 'caso' : 'casos'}, ${f1(q.v)} por 100 mil`; }
    else { n = NU[q.uf]; t = uf ? 'Ir para o estado' : f1(q.v) + ' ' + IND[ind][1]; }
    pop.setLngLat(e.lngLat).setHTML(`<b>${esc(n)}</b>${esc(t)}`).addTo(map);
  });
  map.on('mouseout', () => pop.remove());
  map.on('click', e => {
    const x = alvo(e.point); pop.remove(); if (!x) return; const q = x.properties, l = x.layer.id;
    if (l === 'bai' || l === 'pon') { if (q.i >= 0) escolhe(q.i); } else if (l === 'mun') ir('c-' + q.id); else ir('uf-' + q.uf.toLowerCase());
  });
  map.on('load', () => { pronto = true; pinta(); });
  escuro.addEventListener('change', () => pinta(false));
}

Promise.all([pega('dados.json'), pega('cidades.json')]).then(async ([d, c]) => {
  D = d; C = c; CI = Object.fromEntries(c.map(x => [x[ID], x]));
  pega('busca.json').then(b => BUSCA = b).catch(() => {});
  await rota(); addEventListener('hashchange', rota);
  if (window.maplibregl && window.topojson) mapa(); else $('carga').textContent = 'O mapa não carregou. Recarregue a página para tentar de novo.';
}).catch(e => { console.error(e); $('carga').textContent = ''; $('painel').innerHTML = '<h1>Os números não carregaram</h1><p class="sub">Verifique a conexão e recarregue a página.</p>'; });
