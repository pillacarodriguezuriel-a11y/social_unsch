import { inspectBinaryFile, FileValidationError } from '../../src/shared/storage/file-inspector';

function makeValidPng(width = 100, height = 80): Buffer {
  const buf = Buffer.alloc(32);
  // PNG signature
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

function makeValidJpeg(width = 200, height = 150): Buffer {
  // SOI + SOF0 segment
  const buf = Buffer.alloc(16);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xc0; // SOF0
  buf.writeUInt16BE(11, 4); // length
  buf[6] = 8; // precision
  buf.writeUInt16BE(height, 7);
  buf.writeUInt16BE(width, 9);
  return buf;
}

function makeValidWebpVP8X(width = 320, height = 240): Buffer {
  const buf = Buffer.alloc(32);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(24, 4);
  buf.write('WEBP', 8, 'ascii');
  buf.write('VP8X', 12, 'ascii');
  const wMinus1 = width - 1;
  const hMinus1 = height - 1;
  buf[24] = wMinus1 & 0xff;
  buf[25] = (wMinus1 >> 8) & 0xff;
  buf[26] = (wMinus1 >> 16) & 0xff;
  buf[27] = hMinus1 & 0xff;
  buf[28] = (hMinus1 >> 8) & 0xff;
  buf[29] = (hMinus1 >> 16) & 0xff;
  return buf;
}

describe('file-inspector (magic bytes, dimensions, safety allowlist)', () => {
  it('validates authentic PNG, JPEG and WebP images with dimensions and SHA-256', () => {
    const png = inspectBinaryFile(makeValidPng(640, 480), 'feed_image', 'foto.png');
    expect(png.mimeType).toBe('image/png');
    expect(png.width).toBe(640);
    expect(png.height).toBe(480);
    expect(png.sha256).toHaveLength(64);

    const jpg = inspectBinaryFile(makeValidJpeg(800, 600), 'marketplace_image', 'item.jpg');
    expect(jpg.mimeType).toBe('image/jpeg');
    expect(jpg.width).toBe(800);
    expect(jpg.height).toBe(600);

    const webp = inspectBinaryFile(makeValidWebpVP8X(320, 240), 'feed_image', 'foto.webp');
    expect(webp.mimeType).toBe('image/webp');
    expect(webp.width).toBe(320);
    expect(webp.height).toBe(240);
  });

  it('rejects spoofed executables, HTML, SVG, and macro-enabled Office documents', () => {
    // Windows EXE disguised as PNG
    expect(() =>
      inspectBinaryFile(Buffer.from('MZ\x90\x00fake-exe'), 'feed_image', 'malware.png')
    ).toThrow(FileValidationError);

    // HTML disguised as TXT
    expect(() =>
      inspectBinaryFile(Buffer.from('<html><script>alert(1)</script></html>'), 'wiki_document', 'apunte.txt')
    ).toThrow(FileValidationError);

    // SVG disguised as image
    expect(() =>
      inspectBinaryFile(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'feed_image', 'icon.png')
    ).toThrow(FileValidationError);

    // Macro-enabled DOCX containing vbaProject.bin
    const macroDoc = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      Buffer.from('word/document.xml ... word/vbaProject.bin'),
    ]);
    expect(() => inspectBinaryFile(macroDoc, 'wiki_document', 'tesis.docx')).toThrow(FileValidationError);
  });

  it('accepts safe academic formats (PDF, clean DOCX, TXT, MD) and rejects oversized images', () => {
    const pdf = inspectBinaryFile(Buffer.from('%PDF-1.7\n1 0 obj\nendobj'), 'wiki_document', 'examen.pdf');
    expect(pdf.mimeType).toBe('application/pdf');

    const docx = inspectBinaryFile(
      Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('word/document.xml')]),
      'wiki_document',
      'informe.docx'
    );
    expect(docx.extension).toBe('docx');

    const md = inspectBinaryFile(Buffer.from('# Apuntes de Base de Datos\nNormalización 3FN'), 'wiki_document', 'apuntes.md');
    expect(md.mimeType).toBe('text/markdown');

    // Oversized image > maxImageBytes
    expect(() =>
      inspectBinaryFile(makeValidPng(100, 100), 'feed_image', 'big.png', {
        maxImageBytes: 10,
        maxImageDimension: 4096,
        maxWikiBytes: 1024,
      })
    ).toThrow(FileValidationError);

    // Excessive dimensions
    expect(() =>
      inspectBinaryFile(makeValidPng(5000, 5000), 'feed_image', 'huge.png')
    ).toThrow(FileValidationError);
  });
});
