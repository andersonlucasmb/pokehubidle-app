"""Gera a marca do PokeHubIdle (emblema "Visor PH") a partir dos mapas de pixels abaixo.

Saídas: ícones e telas de abertura do Android, ícone da versão de PC e os SVG usados na tela.
Rodar da pasta do projeto:  python ferramentas/marca.py   (precisa do Pillow)
"""
from pathlib import Path
from PIL import Image, ImageDraw

RAIZ = Path(__file__).resolve().parent.parent
CORES = {
    'o': '#2b0f3d', 'l': '#a548ba', 'p': '#8c3aa3', 'c': '#f3ece0', 't': '#33202b', 'a': '#ffd166',
    'h': '#e7b8f2', 'w': '#fff6ef', 'r': '#d8574a', 'm': '#b7791f',
}
# o visor do hub, em roxo, com as letras P e H e dois botões
VISOR = [
    '.oooooooooooooo.', '.ollllllllllllo.', '.olcccccccccclo.', '.olctttcctctclo.', '.olctctcctctclo.',
    '.olctttcctttclo.', '.olctcccctctclo.', '.olctcccctctclo.', '.olcccccccccclo.', '.ollllllllllllo.',
    '.ollaallllhhllo.', '.oppppppppppppo.', '..oooooooooooo..',
]
BRILHO = ['..w..', '..w..', 'ww.ww', '..w..', '..w..']
BRILHO_P = ['.h.', 'hwh', '.h.']
MOEDA = ['.mmm.', 'maaam', 'mawam', 'maaam', '.mmm.']
CORACAO = ['.r.r.', 'rrrrr', '.rrr.', '..r..']
# emblema com os desenhos em volta (26 x 22)
LOGO = [(VISOR, 5, 5), (CORACAO, 20, 1), (BRILHO, 1, 1), (BRILHO_P, 21, 17), (MOEDA, 1, 16)]
XADREZ = ('#22348f', '#2a40a8')
MADEIRA, VINHO = '#8e4232', '#480e1e'


def pixels(camadas):
    for mapa, ox, oy in camadas:
        for y, linha in enumerate(mapa):
            for x, ch in enumerate(linha):
                if ch in CORES:
                    yield x + ox, y + oy, CORES[ch]


def desenhar(img, camadas, escala, x0, y0):
    d = ImageDraw.Draw(img)
    for x, y, cor in pixels(camadas):
        d.rectangle([x0 + x * escala, y0 + y * escala, x0 + (x + 1) * escala - 1, y0 + (y + 1) * escala - 1], fill=cor)


def xadrez(w, h, lado):
    img = Image.new('RGBA', (w, h), XADREZ[0])
    d = ImageDraw.Draw(img)
    for y in range(0, h, lado):
        for x in range(0, w, lado):
            if (x // lado + y // lado) % 2:
                d.rectangle([x, y, x + lado - 1, y + lado - 1], fill=XADREZ[1])
    return img


def icone(tam, redondo=False):
    """Ícone de app: xadrez azul com moldura de madeira e o visor no meio."""
    fundo = xadrez(tam, tam, max(4, tam // 6))
    d = ImageDraw.Draw(fundo)
    aro = max(2, round(tam * 0.045))
    raio = tam // 2 if redondo else round(tam * 0.22)
    d.rounded_rectangle([0, 0, tam - 1, tam - 1], radius=raio, outline=VINHO, width=aro + max(1, aro // 2))
    d.rounded_rectangle([aro // 2, aro // 2, tam - 1 - aro // 2, tam - 1 - aro // 2], radius=raio, outline=MADEIRA, width=aro)
    esc = max(1, int(tam * 0.66 / 16))
    desenhar(fundo, [(VISOR, 0, 0)], esc, (tam - 16 * esc) // 2, (tam - 13 * esc) // 2)
    mascara = Image.new('L', (tam, tam), 0)
    ImageDraw.Draw(mascara).rounded_rectangle([0, 0, tam - 1, tam - 1], radius=raio, fill=255)
    saida = Image.new('RGBA', (tam, tam), (0, 0, 0, 0))
    saida.paste(fundo, (0, 0), mascara)
    return saida


def frente_adaptativa(tam):
    """Camada da frente do ícone adaptativo: só o visor, dentro da zona segura (66 de 108)."""
    img = Image.new('RGBA', (tam, tam), (0, 0, 0, 0))
    esc = int(tam * 66 / 108 / 20.62)
    desenhar(img, [(VISOR, 0, 0)], esc, (tam - 16 * esc) // 2, (tam - 13 * esc) // 2)
    return img


def abertura(w, h):
    img = xadrez(w, h, max(16, min(w, h) // 8))
    esc = max(2, int(min(w, h) * 0.5 / 26))
    desenhar(img, LOGO, esc, (w - 26 * esc) // 2, (h - 22 * esc) // 2)
    return img.convert('RGB')


def svg(camadas, w, h, rotulo):
    por_cor = {}
    for x, y, cor in pixels(camadas):
        por_cor.setdefault(cor, []).append(f'M{x} {y}h1v1h-1z')
    caminhos = ''.join(f'<path fill="{cor}" d="{"".join(d)}"/>' for cor, d in por_cor.items())
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" shape-rendering="crispEdges" '
            f'role="img" aria-label="{rotulo}">{caminhos}</svg>\n')


def main():
    res = RAIZ / 'android/app/src/main/res'
    for pasta, tam in {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}.items():
        icone(tam).save(res / f'mipmap-{pasta}/ic_launcher.png')
        icone(tam, redondo=True).save(res / f'mipmap-{pasta}/ic_launcher_round.png')
        frente_adaptativa(tam * 9 // 4).save(res / f'mipmap-{pasta}/ic_launcher_foreground.png')
    (res / 'drawable-nodpi').mkdir(exist_ok=True)
    xadrez(432, 432, 54).convert('RGB').save(res / 'drawable-nodpi/fundo_icone.png')
    for arq in res.glob('drawable*/splash.png'):
        w, h = Image.open(arq).size
        abertura(w, h).save(arq)
    icone(256).save(RAIZ / 'desktop/icone.png')
    (RAIZ / 'web/emblema.svg').write_text(svg([(VISOR, 0, 0)], 16, 13, 'PokeHubIdle'), encoding='utf-8')
    (RAIZ / 'web/logo.svg').write_text(svg(LOGO, 26, 22, 'PokeHubIdle'), encoding='utf-8')


if __name__ == '__main__':
    main()
