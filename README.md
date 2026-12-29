# Segurança no Brasil

Mapa com os crimes registrados no Brasil. A pessoa escolhe o **estado**, depois a **cidade** e depois o **bairro**.

## Rodar no computador

Abrir o `index.html` com dois cliques não funciona, porque a página carrega arquivos JSON. Use um servidor local:

```bash
python -m http.server 8000
```

Depois abra http://localhost:8000.

## Colocar no ar com GitHub Pages

Em **Settings > Pages**, escolha **Deploy from a branch**, a branch `main` e a pasta `/ (root)`. Não há etapa de build.

## O que tem em cada lugar

| Nível | Cobertura | Fonte |
|---|---|---|
| Estado | 27 | Anuário Brasileiro de Segurança Pública 2026 (dados de 2025) |
| Assassinatos por cidade | 5.570 de 5.571 | Ministério da Justiça, Sinesp VDE. No Rio de Janeiro, ISP-RJ |
| Roubos, furtos e outros por cidade | SP, RJ, MG, RS, BA e PE | SSP-SP, ISP-RJ, Sejusp-MG, SSP-RS, SSP-BA e SDS-PE |
| Bairro | 1.143 cidades: quase todas de SP e RS, mais Belo Horizonte e Rio | SSP-SP e SSP-RS. BH e Rio via [Crime Brasil](https://crimebrasil.com.br) |

A cidade que falta é Boa Esperança do Norte (MT), instalada em 2025 e ainda fora da base do Ministério.

## Arquivos

| Caminho | Conteúdo |
|---|---|
| `index.html`, `estilo.css`, `app.js` | Página, visual e código |
| `dados.json` | Taxas por estado e lista de cidades com bairro |
| `cidades.json` | Código IBGE, nome, UF, longitude, latitude, população, assassinatos em 2025, em jan-nov de 2025 e em jan-nov de 2026 |
| `crimes/` | Outros crimes por cidade, um arquivo por estado |
| `bairros/` | Crimes por bairro, um arquivo por cidade |
| `bairros/mapa/`, `mun/`, `estados.json` | Contornos |
| `ferramentas/gerar.py` | Baixa as bases e gera os números de novo |
| `vendor/` | MapLibre, TopoJSON e fonte Barlow, com as licenças |

## Atualizar os números

Os dados são uma cópia de 29 de dezembro de 2026 e não se atualizam sozinhos. No começo de `ferramentas/gerar.py`, troque os links e os períodos e rode:

```bash
pip install openpyxl pymupdf
python ferramentas/gerar.py baixar pasta-das-bases
python ferramentas/gerar.py montar pasta-das-bases
```

Os contornos de bairro só precisam ser refeitos se o IBGE mudar a malha. O comando está no início do arquivo.

## Limites

- Mais registros não significam, sozinhos, mais perigo. Os números por bairro não descontam população nem movimento.
- Cada estado conta crimes do seu jeito e em períodos próprios. Compare cidades dentro do mesmo estado.
- Em cidade pequena, um único caso muda muito a taxa.
- **Assassinatos** (cidades) somam homicídio doloso, feminicídio, latrocínio e lesão seguida de morte. **Mortes violentas** (estados) incluem também as causadas por policiais.
- Em SP, nas cidades com contorno, o bairro vem da coordenada do registro. Nas outras e no RS, é o nome escrito no boletim, com grafias parecidas reunidas.
- Estupro aparece só por cidade, nunca por bairro, para não expor vítimas.

## Créditos

- Contornos de bairro: IBGE, Censo 2022. Belo Horizonte e Rio: adaptação de [Henrique Malvar](https://github.com/henriquemalvar/br-geojson-bairros) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/legalcode)). Distritos de São Paulo: [codigourbano/distritos-sp](https://github.com/codigourbano/distritos-sp).
- Municípios: [tbrugz/geodata-br](https://github.com/tbrugz/geodata-br) e [kelvins/municipios-brasileiros](https://github.com/kelvins/municipios-brasileiros). Estados: [click_that_hood](https://github.com/codeforgermany/click_that_hood).
- População: IBGE, estimativa de 2025.
