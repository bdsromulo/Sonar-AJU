from pathlib import Path
from textwrap import wrap

from PIL import Image
from reportlab.lib.colors import Color, HexColor, white
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas


ROOT = Path(__file__).resolve().parents[2]
TMP = ROOT / "tmp" / "pdfs" / "sonar-tutorial"
OUT = ROOT / "output" / "pdf" / "tutorial-sonar-caju.pdf"
W, H = A4

NAVY = HexColor("#07111f")
PANEL = HexColor("#101c2f")
CYAN = HexColor("#22d3ee")
TEAL = HexColor("#34d399")
AMBER = HexColor("#fbbf24")
ROSE = HexColor("#fb7185")
TEXT = HexColor("#e2e8f0")
MUTED = HexColor("#94a3b8")
LINE = HexColor("#26364d")


def register_fonts():
    regular = Path("C:/Windows/Fonts/segoeui.ttf")
    bold = Path("C:/Windows/Fonts/segoeuib.ttf")
    if regular.exists() and bold.exists():
        pdfmetrics.registerFont(TTFont("UI", str(regular)))
        pdfmetrics.registerFont(TTFont("UI-Bold", str(bold)))
        return "UI", "UI-Bold"
    return "Helvetica", "Helvetica-Bold"


REG, BOLD = register_fonts()


def footer(c, page):
    c.setStrokeColor(LINE)
    c.line(34, 27, W - 34, 27)
    c.setFont(REG, 7.5)
    c.setFillColor(MUTED)
    c.drawString(36, 15, "Sonar Caju - guia do gestor")
    c.drawRightString(W - 36, 15, str(page))


def header(c, title, subtitle=None):
    c.setFillColor(NAVY)
    c.rect(0, 0, W, H, fill=1, stroke=0)
    c.setFillColor(CYAN)
    c.setFont(BOLD, 11)
    c.drawString(36, H - 39, "SONAR CAJU")
    c.setFillColor(TEXT)
    c.setFont(BOLD, 22)
    c.drawString(36, H - 75, title)
    if subtitle:
        c.setFont(REG, 9.5)
        c.setFillColor(MUTED)
        c.drawString(36, H - 92, subtitle)


def paragraph(c, text, x, y, width=500, size=10, color=TEXT, leading=None, bold=False):
    leading = leading or size * 1.35
    c.setFont(BOLD if bold else REG, size)
    c.setFillColor(color)
    chars = max(22, int(width / (size * 0.52)))
    for line in wrap(text, chars, break_long_words=False, replace_whitespace=False):
        c.drawString(x, y, line)
        y -= leading
    return y


def bullet(c, text, x, y, width=490, color=TEXT, marker_color=CYAN, size=9.5):
    c.setFillColor(marker_color)
    # O centro acompanha a altura visual da primeira linha, cuja baseline é y + 7.
    c.circle(x + 4, y + 10, 2.5, fill=1, stroke=0)
    return paragraph(c, text, x + 15, y + 7, width - 15, size, color)


def box(c, x, y, width, height, title, body, accent=CYAN):
    c.setFillColor(PANEL)
    c.setStrokeColor(LINE)
    c.roundRect(x, y, width, height, 9, fill=1, stroke=1)
    c.setFillColor(accent)
    c.setFont(BOLD, 10)
    c.drawString(x + 13, y + height - 20, title)
    paragraph(c, body, x + 13, y + height - 38, width - 26, 8.5, TEXT, 11)


def crop(source, name, bounds):
    target = TMP / name
    with Image.open(source) as image:
        image.crop(bounds).save(target, quality=94)
    return target


def draw_image(c, path, x, y, max_w, max_h):
    with Image.open(path) as image:
        iw, ih = image.size
    scale = min(max_w / iw, max_h / ih)
    dw, dh = iw * scale, ih * scale
    ox = x + (max_w - dw) / 2
    oy = y + (max_h - dh) / 2
    c.setStrokeColor(LINE)
    c.roundRect(ox - 2, oy - 2, dw + 4, dh + 4, 6, fill=0, stroke=1)
    c.drawImage(str(path), ox, oy, dw, dh, preserveAspectRatio=True, mask="auto")
    return ox, oy, dw, dh


def numbered_marker(c, number, x, y, color):
    """Marcador flutuante legível, sem linhas que atravessem a captura."""
    c.setFillColor(Color(0, 0, 0, alpha=0.45))
    c.circle(x + 1.5, y - 1.5, 9, fill=1, stroke=0)
    c.setFillColor(color)
    c.setStrokeColor(white)
    c.setLineWidth(1.2)
    c.circle(x, y, 8, fill=1, stroke=1)
    c.setFillColor(NAVY)
    c.setFont(BOLD, 7)
    c.drawCentredString(x, y - 2.5, str(number))


def screenshot_page(c, page, title, subtitle, image, callouts, crop_bounds=None):
    header(c, title, subtitle)
    source = Path(image)
    if crop_bounds:
        source = crop(source, f"crop-{page}.png", crop_bounds)
    with Image.open(source) as source_image:
        source_w, source_h = source_image.size
    ox, oy, dw, dh = draw_image(c, source, 36, 315, W - 72, 405)

    # Os números ficam junto às bordas dos controles; a legenda usa cartões separados.
    # Isso evita linhas cruzadas e mantém textos e valores da captura desobstruídos.
    for i, (label, target_xy, accent) in enumerate(callouts, 1):
        tx = ox + (target_xy[0] / source_w) * dw
        ty = oy + (1 - target_xy[1] / source_h) * dh
        numbered_marker(c, i, tx, ty, accent)

    card_w = (W - 84 - 12) / 2
    card_h = 50
    top = 292
    for index, (label, _target_xy, accent) in enumerate(callouts):
        row, col = divmod(index, 2)
        x = 42 + col * (card_w + 12)
        y = top - (row + 1) * card_h - row * 8
        c.setFillColor(PANEL)
        c.setStrokeColor(LINE)
        c.roundRect(x, y, card_w, card_h, 7, fill=1, stroke=1)
        c.setFillColor(accent)
        c.circle(x + 17, y + card_h / 2, 8, fill=1, stroke=0)
        c.setFillColor(NAVY)
        c.setFont(BOLD, 7.5)
        c.drawCentredString(x + 17, y + card_h / 2 - 3, str(index + 1))
        paragraph(c, label, x + 32, y + card_h - 16, card_w - 42, 7.8, TEXT, 9.5)
    footer(c, page)
    c.showPage()


def build():
    OUT.parent.mkdir(parents=True, exist_ok=True)
    c = canvas.Canvas(str(OUT), pagesize=A4)
    c.setTitle("Tutorial do gestor - Sonar Caju")
    c.setAuthor("Rômulo Silva")
    page = 1

    # Capa
    c.setFillColor(NAVY)
    c.rect(0, 0, W, H, fill=1, stroke=0)
    c.setFillColor(Color(0.05, 0.55, 0.65, alpha=0.16))
    for radius in (82, 130, 180):
        c.circle(W - 75, H - 135, radius, fill=0, stroke=1)
    c.setFillColor(CYAN)
    c.setFont(BOLD, 14)
    c.drawString(48, H - 130, "GUIA PRÁTICO DO GESTOR")
    c.setFillColor(white)
    c.setFont(BOLD, 35)
    c.drawString(48, H - 190, "Sonar Caju")
    c.setFillColor(TEAL)
    c.setFont(BOLD, 17)
    c.drawString(48, H - 222, "Inteligência de preços na Orla de Aracaju")
    paragraph(c, "Como configurar, simular datas, interpretar o mercado, buscar preços reais e abrir ofertas no Airbnb ou Booking.", 48, H - 275, 430, 13, TEXT, 18)
    box(c, 48, 238, 230, 112, "PARA O DIA A DIA", "Escolha datas e hóspedes, leia os três indicadores, compare os imóveis no mapa e abra a oferta com a consulta já preenchida.", CYAN)
    box(c, 295, 238, 230, 112, "QUANDO ATUALIZAR", "Use Buscar preços reais quando os dados estiverem antigos, quando a data for importante ou antes de definir sua tarifa.", TEAL)
    c.setFillColor(MUTED)
    c.setFont(REG, 9)
    c.drawString(48, 82, "Versão de setembro de 2026")
    c.drawString(48, 66, "Site: https://bdsromulo.github.io/Sonar-AJU/")
    footer(c, page)
    c.showPage(); page += 1

    # Começo rápido
    header(c, "Começo rápido", "O caminho normal leva menos de cinco minutos")
    y = H - 130
    steps = [
        ("1. Abra o site", "Use um navegador atualizado no computador ou celular. Para configurar tokens pela primeira vez, prefira seu computador pessoal."),
        ("2. Configure a API uma vez", "Na aba Configuração, informe o endereço HTTPS e o Token do gestor fornecidos por Rômulo. Teste a conexão e salve."),
        ("3. Escolha a consulta", "Defina check-in, check-out, quantidade de hóspedes e se haverá pet. Os filtros de hotel, residencial e piscina são opcionais."),
        ("4. Leia o mercado", "Compare a Mediana da Orla, a Meta Arcus e Sua hospedagem. Pinos e cartões usam a mesma consulta."),
        ("5. Atualize quando necessário", "Clique em Buscar preços reais. Os resultados entram conforme o coletor trabalha; dados recentes podem ser reaproveitados."),
        ("6. Confira a oferta", "Clique em Ver oferta. Airbnb ou Booking abrirá em outra aba com datas, hóspedes e moeda já preenchidos. Sempre confira o preço final na plataforma.")
    ]
    for title, body in steps:
        box(c, 42, y - 78, W - 84, 68, title, body, CYAN if title[0] in "135" else TEAL)
        y -= 88
    footer(c, page)
    c.showPage(); page += 1

    # Configuração anotada
    screenshot_page(c, page, "Configuração inicial", "A imagem usa valores de demonstração - nunca copie o endereço localhost", TMP / "05-configuracao-preenchida.png", [
        ("Endereço da API: use o endereço HTTPS fornecido por Rômulo. Não inclua espaços; a barra final é opcional.", (954, 300), CYAN),
        ("Token do gestor: segredo específico da API. Ele fica somente neste navegador. Não é o token do worker.", (954, 374), AMBER),
        ("Testar conexão confirma se API, endereço e token estão corretos.", (500, 427), TEAL),
        ("Token PAT do GitHub é opcional e serve apenas ao Coletor manual. Quem só consulta não precisa dele.", (954, 797), ROSE),
        ("Salvar configuração grava os valores no armazenamento local deste navegador.", (512, 882), CYAN)
    ]); page += 1

    # Segurança tokens
    header(c, "Tokens: o que usar e o que proteger")
    box(c, 38, H - 210, 250, 100, "TOKEN DO GESTOR", "Permite ler anúncios e observações e pedir cotações. É o token usado normalmente pelo pai de Rômulo.", TEAL)
    box(c, 307, H - 210, 250, 100, "TOKEN DO WORKER", "Uso exclusivo do serviço automático. Nunca deve ser colocado no navegador ou enviado por mensagem comum.", ROSE)
    box(c, 38, H - 330, 250, 100, "PAT DO GITHUB", "Opcional. Só é necessário para publicar observações do bookmarklet. Exige Contents: write no repositório correto.", AMBER)
    box(c, 307, H - 330, 250, 100, "ENDEREÇO DA API", "Deve começar com https:// no site publicado. Navegadores bloqueiam API HTTP chamada por uma página HTTPS.", CYAN)
    y = H - 380
    y = bullet(c, "Não envie tokens em grupos, prints ou documentos. Peça-os diretamente a Rômulo.", 46, y, marker_color=ROSE)
    y = bullet(c, "Em computador compartilhado, não salve os tokens. Se houver suspeita de vazamento, solicite a troca.", 46, y - 8, marker_color=ROSE)
    y = bullet(c, "A mensagem verde 'dados ao vivo da API' confirma que o painel está usando o servidor.", 46, y - 8, marker_color=TEAL)
    y = bullet(c, "Se a API falhar, o site continua com o conjunto de dados incluído na última publicação.", 46, y - 8, marker_color=AMBER)
    footer(c, page); c.showPage(); page += 1

    # Consulta
    screenshot_page(c, page, "Montando a consulta", "Tudo no painel passa a representar estas datas e este grupo", TMP / "06-painel-api.png", [
        ("Defina check-in e check-out. O site mantém pelo menos três noites ao trocar o check-in.", (335, 242), CYAN),
        ("Ajuste hóspedes e pet. Um preço só é chamado de exato quando toda a consulta coincide.", (923, 242), TEAL),
        ("Filtros removem imóveis incompatíveis da mediana, sem apagar os dados existentes.", (538, 301), AMBER),
        ("Buscar preços reais aparece quando a API está configurada.", (213, 374), ROSE)
    ], (0, 0, 1264, 650)); page += 1

    # KPIs
    screenshot_page(c, page, "Lendo os indicadores", "Os valores são custo total comparável dividido pelo número de noites", TMP / "06-painel-api.png", [
        ("Mediana da Orla: valor central dos favoritos compatíveis. É menos sensível a imóveis muito caros ou muito baratos.", (420, 257), CYAN),
        ("Meta Arcus: referência equivalente a 50% do custo de dois quartos do Arcus.", (835, 257), TEAL),
        ("Sua hospedagem: preço coletado do anúncio próprio para comparação.", (1220, 257), AMBER),
        ("Aviso amarelo indica preço exato antigo. O valor continua visível, mas vale atualizar.", (1215, 122), ROSE)
    ], (0, 300, 1264, 900)); page += 1

    # Mapa e ofertas
    screenshot_page(c, page, "Mapa, cartões e Ver oferta", "A oferta abre em nova aba e não dispara coleta", TMP / "06-painel-api.png", [
        ("No mapa: verde abaixo da mediana, amarelo próximo, vermelho acima, roxo Arcus e ciano hospedagem própria.", (594, 303), CYAN),
        ("Pino vermelho vazado significa indisponível nas datas; ele não entra na mediana.", (320, 199), ROSE),
        ("O cartão mostra plataforma, diária comparável e idade/fonte do dado.", (835, 202), AMBER),
        ("Ver oferta leva à página do anúncio com datas, hóspedes, pet quando aceito e BRL configurados.", (1110, 343), TEAL),
        ("Miniaturas são opcionais. Se a plataforma remover a imagem, o cartão continua normal.", (900, 760), CYAN)
    ], (0, 500, 1264, 1320)); page += 1

    # exato estimado
    header(c, "Preço exato, estimado e indisponível")
    box(c, 40, H - 205, 515, 88, "EXATO", "Há uma observação para as mesmas datas, adultos, crianças, bebês e pets. O cartão mostra 'exato' e há quantos dias foi coletado.", TEAL)
    box(c, 40, H - 310, 515, 88, "ESTIMADO", "Sem observação idêntica, o painel usa a coleta de preço mais próxima do check-in. O símbolo ~ e a distância em dias deixam isso explícito.", AMBER)
    box(c, 40, H - 415, 515, 88, "SEM DISPONIBILIDADE", "A plataforma ou o calendário confirmou que pelo menos uma noite está ocupada ou que a estadia mínima não foi atendida. É sinal de demanda, mas não é preço.", ROSE)
    box(c, 40, H - 520, 515, 88, "AMBÍGUO / SEM DADO", "A página não entregou preço nem uma conclusão confiável. O sistema não inventa valor e o resultado não conta como recente.", MUTED)
    y = H - 570
    y = bullet(c, "A métrica entre plataformas é total da estadia / noites, porque taxas são exibidas de formas diferentes.", 45, y)
    y = bullet(c, "No Booking, o coletor usa o valor rotulado como Preço, não a linha 'por diária'.", 45, y - 8)
    y = bullet(c, "No Airbnb, o coletor lê a barra de reserva e o detalhamento carregado pela própria página.", 45, y - 8)
    footer(c, page); c.showPage(); page += 1

    # Fluxo automático
    header(c, "O que acontece em Buscar preços reais")
    y = H - 130
    stages = [
        ("1", "Site", "Envia datas, hóspedes e pets à API por HTTPS usando o Token do gestor."),
        ("2", "API", "Reaproveita observações conclusivas com menos de 7 dias e cria tarefas apenas para o que falta."),
        ("3", "Fila", "Deduplica pedidos iguais, controla tentativas, lease e o limite diário de consultas."),
        ("4", "Worker", "Abre um Chromium deslogado, visita um anúncio por vez e espera entre consultas."),
        ("5", "Plataformas", "Retornam preço, indisponibilidade ou uma resposta ambígua. Bloqueios não viram observação."),
        ("6", "Painel", "Consulta o progresso a cada poucos segundos e incorpora os resultados conforme chegam.")
    ]
    for n, title, body in stages:
        c.setFillColor(CYAN if int(n) % 2 else TEAL)
        c.circle(63, y - 14, 17, fill=1, stroke=0)
        c.setFillColor(NAVY); c.setFont(BOLD, 12); c.drawCentredString(63, y - 18, n)
        c.setFillColor(TEXT); c.setFont(BOLD, 11); c.drawString(94, y - 8, title)
        paragraph(c, body, 94, y - 25, 440, 8.8, MUTED, 11)
        if n != "6":
            c.setStrokeColor(LINE); c.setLineWidth(2); c.line(63, y - 33, 63, y - 78)
        y -= 94
    box(c, 42, 82, W - 84, 62, "TEMPO E PROGRESSO", "O site acompanha por até 20 minutos. Se parar de acompanhar, a coleta continua no servidor. 'Aguardando o coletor' normalmente significa worker ocupado ou offline.", AMBER)
    footer(c, page); c.showPage(); page += 1

    # Coletor manual
    screenshot_page(c, page, "Coletor manual", "Contingência para capturar uma observação usando o Chrome do gestor", TMP / "04-coletor.png", [
        ("Arraste Sonar Coletor para a barra de favoritos do Chrome no computador.", (458, 270), CYAN),
        ("Abra o anúncio, selecione datas e hóspedes e clique no favorito. Revise o painel antes de copiar.", (1000, 208), TEAL),
        ("Cole o JSON nesta área. O site valida formato, imóvel e consulta.", (1004, 516), AMBER),
        ("Publicar no GitHub exige o PAT opcional e atualiza o backup estático do site.", (610, 647), ROSE)
    ]); page += 1

    # Fallbacks
    header(c, "Fallbacks e continuidade")
    items = [
        ("API fora do ar", "O painel avisa e usa os JSONs incluídos na publicação. Simulação e mapa continuam, mas Buscar preços reais não funciona até a API voltar.", AMBER),
        ("Worker offline", "As tarefas ficam pendentes. Nada é perdido; a interface pode mostrar 'aguardando o coletor'.", AMBER),
        ("Dado com 10 dias ou mais", "Continua aparecendo com aviso amarelo. Atualize antes de uma decisão importante.", AMBER),
        ("Imóvel ocupado", "A indisponibilidade é exibida em seção própria e pino vazado. Não entra na mediana, mas indica demanda.", ROSE),
        ("Resposta ambígua", "Sem preço e sem confirmação de lotação, o sistema registra a incerteza e não reaproveita o resultado como fresco.", MUTED),
        ("Imagem indisponível", "A miniatura some e o cartão mantém nome, preço e link. Imagens não afetam a coleta.", CYAN)
    ]
    y = H - 130
    for title, body, accent in items:
        box(c, 42, y - 76, W - 84, 66, title, body, accent)
        y -= 84
    footer(c, page); c.showPage(); page += 1

    # Bloqueios e limites
    header(c, "Bloqueios, limites e leitura responsável")
    y = H - 125
    y = bullet(c, "A coleta é sempre deslogada. Ela não entra na conta de anfitrião do Airbnb ou Booking.", 45, y, marker_color=TEAL)
    y = bullet(c, "O risco operacional é o IP do coletor receber HTTP 403, 429 ou captcha por excesso de acesso.", 45, y - 8, marker_color=ROSE)
    y = bullet(c, "Após três bloqueios consecutivos, o worker pausa por 30 minutos. Bloqueio não gera preço falso.", 45, y - 8, marker_color=ROSE)
    y = bullet(c, "O ritmo é humano, sem paralelismo agressivo, e existe teto diário padrão de 400 consultas.", 45, y - 8, marker_color=AMBER)
    y = bullet(c, "Nunca rode o coletor no GitHub Actions. O projeto usa a VPS ou uma máquina residencial autorizada.", 45, y - 8, marker_color=ROSE)
    y = bullet(c, "Preço visto no Sonar é apoio à decisão. A plataforma pode alterar disponibilidade, impostos, descontos e regras até a reserva.", 45, y - 8, marker_color=CYAN)
    box(c, 42, 245, W - 84, 112, "ANTES DE DEFINIR A TARIFA", "1) confira datas e hóspedes; 2) veja a idade dos dados; 3) rode preços reais quando necessário; 4) observe lotação; 5) abra duas ou três ofertas; 6) confirme o total final e impostos na plataforma; 7) então ajuste os sliders da sua hospedagem.", TEAL)
    box(c, 42, 112, W - 84, 105, "O LINK NÃO RESERVA SOZINHO", "Ver oferta apenas abre a página pública com a pesquisa preenchida. Airbnb ou Booking pode pedir confirmação de quartos/hóspedes, substituir a oferta ou recalcular valores. Nenhum pagamento ou reserva é concluído pelo Sonar.", AMBER)
    footer(c, page); c.showPage(); page += 1

    # Suporte
    header(c, "Se algo não funcionar")
    box(c, 42, H - 218, W - 84, 102, "ANOTE ESTAS INFORMAÇÕES", "Data e hora do erro; tela/aba; datas escolhidas; texto exato da mensagem; se apareceu 'dados ao vivo da API'; plataforma afetada; e um print sem qualquer token visível.", CYAN)
    y = H - 265
    y = bullet(c, "API indisponível: confira internet, endereço HTTPS e Token do gestor; depois use Testar conexão.", 45, y)
    y = bullet(c, "Busca parada: veja se aparece 'aguardando o coletor'. Não clique repetidamente.", 45, y - 8)
    y = bullet(c, "Preço diferente: confirme datas, hóspedes, quartos, moeda, impostos e descontos na plataforma.", 45, y - 8)
    y = bullet(c, "Link sem datas: copie a URL aberta e informe qual anúncio foi usado.", 45, y - 8)
    y = bullet(c, "Captcha ou acesso negado: pare as tentativas e avise Rômulo.", 45, y - 8, marker_color=ROSE)
    box(c, 42, 178, W - 84, 118, "CONTATO", "Quaisquer problemas podem ser reportados ao Rômulo via WhatsApp ou pelo e-mail romulosilva@alunos.utfpr.edu.br. Nunca inclua tokens no print ou na mensagem.", TEAL)
    c.setFillColor(MUTED); c.setFont(REG, 8.5)
    c.drawString(45, 145, "Endereço do site: https://bdsromulo.github.io/Sonar-AJU/")
    c.linkURL("mailto:romulosilva@alunos.utfpr.edu.br", (42, 175, 555, 296), relative=0)
    footer(c, page); c.showPage()

    c.save()
    print(OUT)


if __name__ == "__main__":
    build()
