'use strict';
// One-page-per-picture PDF, written here with no library: the picture is embedded as a JPEG (DCTDecode), which is
// what a PDF reader already knows how to draw, so nothing is re-encoded, shrunk or given a margin. A page is exactly
// the picture's size in points (1 px = 1 pt), which keeps a screenshot's own proportions.
// A side larger than 14400 pt (200 in) is the largest page Adobe Reader accepts: those pictures are cut into
// consecutive pages at most 14400 px each, never cropped, so every part of the picture is on exactly one page.
// Node only (Buffer), no Electron: scripts/capture-pdf-qa.js checks the bytes it writes.
const MAX_SIDE_POINTS = 14400;
const MAX_SIDE_PX = MAX_SIDE_POINTS; // 1 px = 1 pt
function tilesFor(width, height) {
  const w = Math.max(1, Math.floor(Number(width) || 0)), h = Math.max(1, Math.floor(Number(height) || 0));
  const out = [];
  for (let y = 0; y < h; y += MAX_SIDE_PX) {
    const th = Math.min(MAX_SIDE_PX, h - y);
    for (let x = 0; x < w; x += MAX_SIDE_PX) {
      const tw = Math.min(MAX_SIDE_PX, w - x);
      out.push({ x, y, width: tw, height: th });
    }
  }
  return out;
}
function isJpeg(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[buffer.length - 2] === 0xff && buffer[buffer.length - 1] === 0xd9;
}
// pages: [{width, height, jpeg}] in page order. Returns the PDF as a Buffer.
// `id`/`date` are fixed so the same input always writes the same bytes (the QA compares exact sizes).
function buildImagePdf(pages) {
  if (!Array.isArray(pages) || !pages.length) throw new Error('pdf-no-pages');
  for (const page of pages) {
    if (!page || !Number.isFinite(page.width) || !Number.isFinite(page.height) || page.width < 1 || page.height < 1) throw new Error('pdf-bad-size');
    if (!isJpeg(page.jpeg)) throw new Error('pdf-not-jpeg');
    if (page.width > MAX_SIDE_POINTS || page.height > MAX_SIDE_POINTS) throw new Error('pdf-page-too-large');
  }
  const count = pages.length;
  const catalogId = 1, pagesId = 2;
  const objs = [];
  const kids = [];
  let next = 3;
  for (const page of pages) {
    const pageId = next++, contentId = next++, imageId = next++;
    const w = Math.round(page.width), h = Math.round(page.height);
    const content = Buffer.from('q\n' + w + ' 0 0 ' + h + ' 0 0 cm\n/Im0 Do\nQ\n', 'latin1');
    objs[pageId - 1] = Buffer.concat([
      Buffer.from('<< /Type /Page /Parent ' + pagesId + ' 0 R /MediaBox [0 0 ' + w + ' ' + h + '] /Resources << /XObject << /Im0 ' + imageId + ' 0 R >> >> /Contents ' + contentId + ' 0 R >>', 'latin1'),
    ]);
    objs[contentId - 1] = Buffer.concat([
      Buffer.from('<< /Length ' + content.length + ' >>\nstream\n', 'latin1'), content, Buffer.from('\nendstream', 'latin1'),
    ]);
    objs[imageId - 1] = Buffer.concat([
      Buffer.from('<< /Type /XObject /Subtype /Image /Width ' + w + ' /Height ' + h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + page.jpeg.length + ' >>\nstream\n', 'latin1'),
      page.jpeg, Buffer.from('\nendstream', 'latin1'),
    ]);
    kids.push(pageId + ' 0 R');
  }
  objs[catalogId - 1] = Buffer.from('<< /Type /Catalog /Pages ' + pagesId + ' 0 R >>', 'latin1');
  objs[pagesId - 1] = Buffer.from('<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + count + ' >>', 'latin1');
  const header = Buffer.from('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n', 'latin1');
  const parts = [header];
  let offset = header.length;
  const xref = [];
  for (let i = 0; i < objs.length; i++) {
    xref[i] = offset;
    const body = Buffer.concat([Buffer.from((i + 1) + ' 0 obj\n', 'latin1'), objs[i], Buffer.from('\nendobj\n', 'latin1')]);
    parts.push(body);
    offset += body.length;
  }
  const startxref = offset;
  let table = 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
  for (const at of xref) table += String(at).padStart(10, '0') + ' 00000 n \n';
  table += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root ' + catalogId + ' 0 R >>\nstartxref\n' + startxref + '\n%%EOF\n';
  parts.push(Buffer.from(table, 'latin1'));
  return Buffer.concat(parts);
}
module.exports = { MAX_SIDE_POINTS, tilesFor, buildImagePdf, isJpeg };
