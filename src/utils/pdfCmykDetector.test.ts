import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pdfOpListUsesCmyk,
  rawBytesIndicateCmyk,
  renderedCanvasHasLiftedCmykBlack,
  xmpMetadataIndicatesCmyk,
} from './pdfCmykDetector';

const encoder = new TextEncoder();

test('rawBytesIndicateCmyk detects Illustrator DSC header before %PDF-, /DeviceCMYK, and trailing XMP ColorMode=4', () => {
  const aiWithDscBeforePdf = encoder.encode(
    '%!PS-Adobe-3.0\n%%Creator: Adobe Illustrator(R) 28.0\n%%DocumentProcessColors: Cyan Magenta Yellow Black\n%%EndComments\n%PDF-1.6\n1 0 obj << /Type /Catalog >> endobj\n'
  );
  assert.equal(rawBytesIndicateCmyk(aiWithDscBeforePdf), true);

  const pdfWithDeviceCmyk = encoder.encode('%PDF-1.5\n/ColorSpace /DeviceCMYK\n');
  assert.equal(rawBytesIndicateCmyk(pdfWithDeviceCmyk), true);

  const pureRgbPdf = encoder.encode(
    '%PDF-1.6\n<rdf:Description photoshop:ColorMode="3"/>\n/ColorSpace /DeviceRGB\n'
  );
  assert.equal(rawBytesIndicateCmyk(pureRgbPdf), false);
});

test('xmpMetadataIndicatesCmyk distinguishes CMYK ColorMode=4 from RGB ColorMode=3 with default swatches', () => {
  const cmykXmp = `<x:xmpmeta><rdf:Description photoshop:ColorMode="4"><xmpTPg:Colorants><rdf:li xmpG:mode="CMYK"/></xmpTPg:Colorants></rdf:Description></x:xmpmeta>`;
  assert.equal(xmpMetadataIndicatesCmyk(cmykXmp), true);

  const rgbXmpWithDefaultSwatches = `<x:xmpmeta><rdf:Description photoshop:ColorMode="3"><xmpTPg:Colorants><rdf:li xmpTPg:mode="CMYK"/></xmpTPg:Colorants></rdf:Description></x:xmpmeta>`;
  assert.equal(xmpMetadataIndicatesCmyk(rgbXmpWithDefaultSwatches), false);
});

test('pdfOpListUsesCmyk detects pdf.js pre-converted DeviceCMYK K100 fills (#2c2e35, #30292b, #231f20) and ICCBased 4-ch spaces', () => {
  const ops = {
    setFillColorSpace: 51,
    setStrokeColorSpace: 50,
    setStrokeRGBColor: 58,
    setFillRGBColor: 59,
    setStrokeCMYKColor: 60,
    setFillCMYKColor: 61,
  };

  assert.equal(
    pdfOpListUsesCmyk({ fnArray: [59], argsArray: [['#2c2e35']] }, ops),
    true,
    'pdf.js converts DeviceCMYK K100 into setFillRGBColor ["#2c2e35"]'
  );
  assert.equal(
    pdfOpListUsesCmyk({ fnArray: [59], argsArray: [['#30292b']] }, ops),
    true
  );
  assert.equal(
    pdfOpListUsesCmyk({ fnArray: [51], argsArray: [['ICCBased', 4]] }, ops),
    true
  );
  assert.equal(
    pdfOpListUsesCmyk({ fnArray: [59], argsArray: [['#000000']] }, ops),
    false,
    'Pure sRGB #000000 must not be flagged as lifted CMYK'
  );
});

test('renderedCanvasHasLiftedCmykBlack detects Illustrator RGB/Preview #30292B [48,41,43] and SWOP #231F20 [35,31,32] clusters', () => {
  const cmykRendered = new Uint8ClampedArray(64 * 4);
  for (let i = 0; i < 32; i++) {
    cmykRendered[i * 4] = 48;
    cmykRendered[i * 4 + 1] = 41;
    cmykRendered[i * 4 + 2] = 43;
    cmykRendered[i * 4 + 3] = 255;
  }
  assert.equal(renderedCanvasHasLiftedCmykBlack(cmykRendered, 1), true);

  const pureRgbCanvas = new Uint8ClampedArray(64 * 4);
  for (let i = 0; i < 64; i++) {
    pureRgbCanvas[i * 4] = 0;
    pureRgbCanvas[i * 4 + 1] = 0;
    pureRgbCanvas[i * 4 + 2] = 0;
    pureRgbCanvas[i * 4 + 3] = 255;
  }
  assert.equal(renderedCanvasHasLiftedCmykBlack(pureRgbCanvas, 1), false);
});
