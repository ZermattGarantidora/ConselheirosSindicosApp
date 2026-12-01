"""Gera somente documentos fictícios, com PDF rasterizado e gabarito independente do OCR."""
from pathlib import Path
import hashlib
import io
import json
import textwrap
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "output" / "pdf" / "pilot-visual-synthetic"
OUTPUT.mkdir(parents=True, exist_ok=True)
FONT = Path("C:/Windows/Fonts/arial.ttf")
if not FONT.exists():
    raise SystemExit("Fonte local Arial ausente; fornecer fonte equivalente antes de gerar.")

PAGES = [
    ("Regimento fictício - Quadra", [
        "Condominio Sintetico Alfa",
        "Artigo 1. A quadra esportiva pode ser utilizada diariamente das 07h00 às 21h00. O agendamento é feito na portaria, com antecedência máxima de três dias. Cada reserva permite até noventa minutos de uso.",
        "Artigo 2. Depois da atividade, os participantes devem recolher seus materiais e deixar o espaço organizado. Ruído excessivo deve ser evitado. A presença de uma reserva não autoriza ultrapassar o horário de encerramento.",
        "Artigo 3. Qualquer irregularidade deve ser comunicada à administração pelo canal interno da equipe. Este material é inteiramente fictício e serve apenas para verificar leitura, página, fonte e isolamento do aplicativo. Não representa norma de condomínio real."
    ], ["07h00", "21h00", "noventa minutos"]),
    ("Regimento fictício - Biblioteca", [
        "Condominio Sintetico Alfa",
        "Artigo 4. A biblioteca coletiva funciona às terças e quintas, das 09h00 às 18h00. O empréstimo de cada livro tem duração máxima de oito dias. A devolução deve ser registrada na portaria.",
        "Artigo 5. Livros devolvidos ficam na caixa identificada junto ao balcão, para conferência. O registro de retirada contém apenas os dados fictícios necessários ao teste; nenhum nome de morador ou dado pessoal real é usado neste documento.",
        "Artigo 6. Estas regras são exemplos de um corpus sintético de homologação. Não criam obrigações, multas, contratos ou decisões reais. A página deve continuar recuperável junto de sua versão original e suas fontes verificáveis."
    ], ["terças e quintas", "09h00", "18h00", "oito dias"]),
    ("Aviso fictício - Iluminação", [
        "Condominio Sintetico Alfa",
        "A vistoria de iluminação do bloco Azul está marcada para 17/12/2026 às 14h30. O ponto de encontro da equipe é a portaria. A atividade prevista é a conferência das luminárias e dos interruptores das áreas comuns.",
        "Durante o atendimento, a passagem permanece livre. O responsável pelo teste registra apenas o resultado fictício da conferência, sem nomes, telefones ou fotografias de pessoas. Dúvidas devem ser levadas à administração do ambiente de demonstração.",
        "Este aviso foi criado exclusivamente para testar o envio de uma foto documental em PNG, a leitura integral acima de duzentos e cinquenta caracteres e a recuperação posterior com citação da página e do original."
    ], ["17/12/2026", "14h30", "portaria"]),
    ("Aviso fictício - Coleta", [
        "Condominio Sintetico Alfa",
        "A coleta experimental de eletrônicos acontecerá em 19/12/2026, das 10h00 às 12h00, no ponto identificado ao lado da garagem. A equipe deverá separar os itens por categoria e conservar o caminho de acesso desobstruído.",
        "O comunicado não apresenta instrução de descarte para materiais perigosos. Situações de risco exigem validação humana competente. Nenhum equipamento, contato de fornecedor ou pessoa real participa deste cenário de teste.",
        "Este aviso é um documento fictício para testar a fotografia em JPEG, sua leitura como página documental, o armazenamento privado do original e a consulta da fonte na conversa autorizada. Não corresponde a evento real."
    ], ["19/12/2026", "10h00", "12h00", "garagem"])
]

def raster(title, paragraphs, page):
    image = Image.new("RGB", (1240, 1754), "white")
    draw = ImageDraw.Draw(image)
    body = ImageFont.truetype(str(FONT), 29)
    heading = ImageFont.truetype(str(FONT), 39)
    label = ImageFont.truetype(str(FONT), 22)
    draw.text((86, 80), "MATERIAL FICTÍCIO - TESTE INTERNO", font=label, fill="#555555")
    y = 145
    for line in textwrap.wrap(title, width=46):
        draw.text((86, y), line, font=heading, fill="#12263a")
        y += 53
    y += 24
    for paragraph in paragraphs:
        for line in textwrap.wrap(paragraph, width=65):
            draw.text((86, y), line, font=body, fill="#111111")
            y += 43
        y += 24
    if y > 1610:
        raise RuntimeError("Texto excede a área da página; ajustar fonte e conferir render.")
    draw.line((86, 1640, 1154, 1640), fill="#aaaaaa", width=2)
    draw.text((86, 1665), f"Corpus sintético Alvitra | Página {page}", font=label, fill="#555555")
    return image

images = [raster(title, paragraphs, i + 1 if i < 2 else 1) for i, (title, paragraphs, facts) in enumerate(PAGES)]
pdf = OUTPUT / "FICTICIO-regimento-digitalizado-2p.pdf"
document = canvas.Canvas(str(pdf), pagesize=A4, invariant=1, pageCompression=1)
for image in images[:2]:
    data = io.BytesIO()
    image.save(data, format="PNG", optimize=False)
    document.drawImage(ImageReader(io.BytesIO(data.getvalue())), 0, 0, width=A4[0], height=A4[1])
    document.showPage()
document.save()
png = OUTPUT / "FICTICIO-aviso-iluminacao.png"
jpeg = OUTPUT / "FICTICIO-aviso-coleta.jpg"
images[2].save(png, format="PNG", optimize=False)
images[3].save(jpeg, format="JPEG", quality=94, subsampling=0, optimize=False)
for i, image in enumerate(images):
    image.save(OUTPUT / f"preview-{i + 1}.png", format="PNG")
entries = []
for file, media, pages in [(pdf, "application/pdf", PAGES[:2]), (png, "image/png", [PAGES[2]]), (jpeg, "image/jpeg", [PAGES[3]])]:
    data = file.read_bytes()
    if len(data) > 4 * 1024 * 1024:
        raise RuntimeError("Fixture excedente.")
    entries.append({"file": str(file.relative_to(ROOT)).replace("\\", "/"), "mediaType": media, "contentSha256": hashlib.sha256(data).hexdigest(), "sizeBytes": len(data), "pageCount": len(pages), "pages": [{"pageNumber": i + 1, "expectedText": "\n\n".join([title, *paragraphs]), "requiredFacts": facts} for i, (title, paragraphs, facts) in enumerate(pages)]})
(OUTPUT / "oracle.json").write_text(json.dumps({"dataPolicy": "synthetic-only", "providerCalled": False, "entries": entries}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"created": len(entries), "output": str(OUTPUT), "providerCalls": 0, "syntheticOnly": True}))
