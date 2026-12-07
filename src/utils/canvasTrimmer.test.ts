import test from 'node:test';
import assert from 'node:assert/strict';
import { generateIllustratorPasteboardJsx } from './canvasTrimmer';

test('generateIllustratorPasteboardJsx creates tight object-fit artboards with zero margin', () => {
  const jsx = generateIllustratorPasteboardJsx();
  assert.match(jsx, /var marginPt = 0;/);
  assert.doesNotMatch(jsx, /marginPt = 5\.67/);
  assert.match(jsx, /function getExactBounds\(item\)/);
  assert.match(jsx, /item\.typename === "GroupItem" && item\.clipped/);
  assert.match(jsx, /doc\.artboards\.add\(newRect\)/);
});
