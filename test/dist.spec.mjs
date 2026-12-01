import assert from 'assert';
import { readFileSync } from 'fs';
import vm from 'vm';

import distOpentype, { parse as parseBufferMod } from '../dist/opentype-bis.mjs';
import srcOpentype, { parse as parseBufferSrc } from '../src/opentype-bis.mjs';

// The CDN build is an IIFE that assigns a global `opentype`; evaluate it in a sandbox.
function loadIIFE(file) {
    const context = {};
    vm.runInNewContext(readFileSync(file, 'utf8') + '\nthis.opentype = opentype;', context);
    return context.opentype;
}
const distOpentypeMin = loadIIFE('./dist/opentype-bis.min.js');

describe('opentype-bis.js dist', function () {
    const dist_matrix = [
        [parseBufferMod, 'dist .mjs'],
        [distOpentype.parse, 'dist .mjs default export'],
        [distOpentypeMin.parse, 'dist .min.js global'],
        [parseBufferSrc, 'src .mjs'],
        [srcOpentype.parse, 'src .mjs default export'],
    ];

    for (const [parse, ext] of dist_matrix) {
        for (const lowMemory of [true, false]) {
            it('can work with the ' + ext + ' distribution in lowMemory=' + lowMemory, function () {
                const font = parse(readFileSync('./test/fonts/Roboto-Black.ttf'), { lowMemory });
                assert.deepEqual(font.names.macintosh.fontFamily, { en: 'Roboto Black' });
                assert.deepEqual(font.names.windows.fontFamily, { en: 'Roboto Black' });
                assert.equal(font.unitsPerEm, 2048);
                assert.equal(font.glyphs.length, lowMemory ? 0 : 1294);
            });
        }
    }

    it('exposes the same public API from named, default and global exports', function () {
        const expected = ['BoundingBox', 'Font', 'Glyph', 'Path', 'parse'];
        const named = Object.keys(distOpentype).sort();
        assert.deepEqual(named, expected);
        assert.deepEqual(Object.keys(distOpentypeMin).filter(k => k !== 'default').sort(), expected);
    });
});
