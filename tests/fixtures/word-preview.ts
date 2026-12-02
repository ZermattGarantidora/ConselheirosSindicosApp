import { crc32, deflateSync } from "node:zlib";
import { syntheticDocxPackage } from "./synthetic-authoring.js";

function syntheticPng(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const label = Buffer.from(type);
    const result = Buffer.alloc(data.length + 12);
    result.writeUInt32BE(data.length);
    label.copy(result, 4);
    data.copy(result, 8);
    result.writeUInt32BE(crc32(Buffer.concat([label, data])), data.length + 8);
    return result;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(24);
  header.writeUInt32BE(24, 4);
  header[8] = 8;
  header[9] = 2;
  const pixels = Buffer.alloc(24 * (1 + 24 * 3));
  for (let y = 0; y < 24; y++)
    for (let x = 0; x < 24; x++) {
      const index = y * 73 + 1 + x * 3;
      pixels[index] = 18;
      pixels[index + 1] = 39;
      pixels[index + 2] = 80;
    }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

/** Entirely invented, two-page document; no real condominium material is used. */
export function syntheticWordPreview(): Buffer {
  const w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const r = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const relationships = "http://schemas.openxmlformats.org/package/2006/relationships";
  const paragraph = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
  return syntheticDocxPackage({
    "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>`,
    "_rels/.rels": `<Relationships xmlns="${relationships}"><Relationship Id="rId1" Type="${r}/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/_rels/document.xml.rels": `<Relationships xmlns="${relationships}"><Relationship Id="header" Type="${r}/header" Target="header1.xml"/><Relationship Id="footer" Type="${r}/footer" Target="footer1.xml"/><Relationship Id="image" Type="${r}/image" Target="media/figure.png"/></Relationships>`,
    "word/header1.xml": `<w:hdr xmlns:w="${w}">${paragraph("CONDOMÍNIO FICTÍCIO - TESTE DE VISUALIZAÇÃO")}</w:hdr>`,
    "word/footer1.xml": `<w:ftr xmlns:w="${w}"><w:p><w:r><w:t>Rodapé fictício - página </w:t></w:r><w:fldSimple w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:ftr>`,
    "word/media/figure.png": syntheticPng(),
    "word/document.xml": `<w:document xmlns:w="${w}" xmlns:r="${r}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>
${paragraph("FICTÍCIO - revisão de visualização")}
${paragraph("Primeira página. Texto com acentuação: ação, manutenção e assembleia.")}
<w:p><w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/><wp:docPr id="1" name="Figura sintética"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="Figura sintética"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="image"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>
<w:p><w:r><w:br w:type="page"/></w:r></w:p>
${paragraph("Segunda página - tabela sintética")}
<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="8"/><w:left w:val="single" w:sz="8"/><w:bottom w:val="single" w:sz="8"/><w:right w:val="single" w:sz="8"/><w:insideH w:val="single" w:sz="8"/><w:insideV w:val="single" w:sz="8"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="6000"/><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc>${paragraph("Item fictício")}</w:tc><w:tc>${paragraph("Valor")}</w:tc></w:tr><w:tr><w:tc>${paragraph("Reserva sintética")}</w:tc><w:tc>${paragraph("R$ 123,45")}</w:tc></w:tr></w:tbl>
${paragraph("Fim do documento fictício.")}
<w:sectPr><w:headerReference w:type="default" r:id="header"/><w:footerReference w:type="default" r:id="footer"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720"/></w:sectPr>
</w:body></w:document>`
  });
}
