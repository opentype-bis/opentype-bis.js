import assert from 'assert';
import { Font, Glyph, Path, parse } from '../src/opentype-bis.mjs';
import glyphset from '../src/glyphset.mjs';
import { readFileSync } from 'fs';
import { createMockObject } from './testutil.mjs';
const loadSync = (url, opt) => parse(readFileSync(url), opt);

describe('font.mjs', function() {
    let font;

    const fGlyph = new Glyph({name: 'f', unicode: 102, path: new Path(), advanceWidth: 1});
    const iGlyph = new Glyph({name: 'i', unicode: 105, path: new Path(), advanceWidth: 1});
    const ffGlyph = new Glyph({name: 'f_f', unicode: 0xfb01, path: new Path(), advanceWidth: 1});
    const fiGlyph = new Glyph({name: 'f_i', unicode: 0xfb02, path: new Path(), advanceWidth: 1});
    const ffiGlyph = new Glyph({name: 'f_f_i', unicode: 0xfb03, path: new Path(), advanceWidth: 1});

    const glyphs = [
        new Glyph({name: '.notdef', unicode: 0, path: new Path(), advanceWidth: 1}),
        fGlyph, iGlyph, ffGlyph, fiGlyph, ffiGlyph
    ];

    glyphs.forEach((glyph, index) => glyph.index = index);

    beforeEach(function() {
        font = new Font({
            familyName: 'MyFont',
            styleName: 'Medium',
            unitsPerEm: 1000,
            ascender: 800,
            descender: 0,
            fsSelection: 42,
            tables: {
                os2: {
                    version: 4,
                    achVendID: 'TEST',
                    sxHeight: 34,
                    sCapHeight: 55,
                    yStrikeoutSize: 3,
                    yStrikeoutPosition: 20,
                    ySuperscriptXSize: 40,
                    ySuperscriptYSize: 40,
                    ySuperscriptXOffset: 30,
                    ySuperscriptYOffset: 30,
                    ySubscriptXSize: 40,
                    ySubscriptYSize: 40,
                    ySubscriptXOffset: 10,
                    ySubscriptYOffset: 10,
                },
                post: {
                    underlinePosition: -3,
                    underlineThickness: 2,
                },
                hhea: {
                    ascender: 800,
                    descender: 0,
                    lineGap: 0,
                    caretOffset: 0,
                    caretSlopeRun: 0,
                    caretSlopeRise: 800
                }},
            glyphs: glyphs
        });
    });

    describe('Font constructor', function() {
        it('should throw Error objects (not strings) for missing required options', function() {
            assert.throws(
                () => new Font({ styleName: 'Medium', unitsPerEm: 1000, ascender: 800, descender: -200 }),
                (err) => err instanceof Error
            );
        });

        it('accept 0 as descender value', function() {
            assert.equal(font.descender, 0);
        });
        it('tables definition must be supported', function() {
            assert.equal(font.tables.os2.achVendID, 'TEST');
        });
        it('tables definition must blend with default tables values', function() {
            assert.equal(font.tables.os2.usWidthClass, 5);
        });
        it('tables definition can override defaults values', function() {
            assert.equal(font.tables.os2.fsSelection, 42);
        });
        it('panose has default fallback', function() {
            assert.equal(font.tables.os2.bFamilyType, 0);
            assert.equal(font.tables.os2.bSerifStyle, 0);
            assert.equal(font.tables.os2.bWeight, 0);
            assert.equal(font.tables.os2.bProportion, 0);
            assert.equal(font.tables.os2.bContrast, 0);
            assert.equal(font.tables.os2.bStrokeVariation, 0);
            assert.equal(font.tables.os2.bArmStyle, 0);
            assert.equal(font.tables.os2.bLetterform, 0);
            assert.equal(font.tables.os2.bMidline, 0);
            assert.equal(font.tables.os2.bXHeight, 0);
        });
        it('panose values are set correctly', function () {
            let panoseFont = new Font({
                familyName: 'MyFont',
                styleName: 'Medium',
                unitsPerEm: 1000,
                ascender: 800,
                descender: 0,
                panose: [0,1,2,3,4,5,6,7,8,9],
            });
            assert.equal(panoseFont.tables.os2.bFamilyType, 0);
            assert.equal(panoseFont.tables.os2.bSerifStyle, 1);
            assert.equal(panoseFont.tables.os2.bWeight, 2);
            assert.equal(panoseFont.tables.os2.bProportion, 3);
            assert.equal(panoseFont.tables.os2.bContrast, 4);
            assert.equal(panoseFont.tables.os2.bStrokeVariation, 5);
            assert.equal(panoseFont.tables.os2.bArmStyle, 6);
            assert.equal(panoseFont.tables.os2.bLetterform, 7);
            assert.equal(panoseFont.tables.os2.bMidline, 8);
            assert.equal(panoseFont.tables.os2.bXHeight, 9);
        });
        it('fsSelection and macStyle are calcluated if no fsSelection value is provided', function() {
            let weightClassFont = new Font({
                familyName: 'MyFont',
                styleName: 'Medium',
                unitsPerEm: 1000,
                ascender: 800,
                descender: 0,
                weightClass: 600,
                fsSelection: false,
            });
            assert.equal(weightClassFont.tables.os2.fsSelection, 32);
            const weightClassHeadTable = weightClassFont.toTables().tables.find(table => table.tableName === 'head');
            assert.equal(weightClassHeadTable.macStyle, font.macStyleValues.BOLD);

            let italicAngleFont = new Font({
                familyName: 'MyFont',
                styleName: 'Medium',
                unitsPerEm: 1000,
                ascender: 800,
                descender: 0,
                italicAngle: -13,
                fsSelection: false,
            });
            assert.equal(italicAngleFont.tables.os2.fsSelection, 1);
            const italicAngleHeadTable = italicAngleFont.toTables().tables.find(table => table.tableName === 'head');
            assert.equal(italicAngleHeadTable.macStyle, font.macStyleValues.ITALIC);
        });
        it('tables definition shall be serialized', function() {
            const os2 = font.toTables().tables.find(table => table.tableName === 'OS/2');
            assert.equal(os2.achVendID, 'TEST');
        });
    });

    describe('stringToGlyphIndexes', function() {
        it('must support standard ligatures', function() {
            assert.deepEqual(font.stringToGlyphIndexes('fi'), [fGlyph.index, iGlyph.index]);
            font.substitution.add('liga', { sub: [1, 1, 2], by: 5 });
            font.substitution.add('liga', { sub: [1, 1], by: 3 });
            font.substitution.add('liga', { sub: [1, 2], by: 4 });
            assert.deepEqual(font.stringToGlyphIndexes('ff'), [ffGlyph.index]);
            assert.deepEqual(font.stringToGlyphIndexes('fi'), [fiGlyph.index]);
            assert.deepEqual(font.stringToGlyphIndexes('ffi'), [ffiGlyph.index]);
            assert.deepEqual(font.stringToGlyphIndexes('fffiffif'),
                [ffGlyph.index, fiGlyph.index, ffiGlyph.index, fGlyph.index]);
        });
    });

    describe('stringToGlyphs', function() {
        it('must support standard ligatures', function() {
            assert.deepEqual(font.stringToGlyphs('fi'), [fGlyph, iGlyph]);
            font.substitution.add('liga', { sub: [1, 1, 2], by: 5 });
            font.substitution.add('liga', { sub: [1, 1], by: 3 });
            font.substitution.add('liga', { sub: [1, 2], by: 4 });
            assert.deepEqual(font.stringToGlyphs('ff'), [ffGlyph]);
            assert.deepEqual(font.stringToGlyphs('fi'), [fiGlyph]);
            assert.deepEqual(font.stringToGlyphs('ffi'), [ffiGlyph]);
            assert.deepEqual(font.stringToGlyphs('fffiffif'), [ffGlyph, fiGlyph, ffiGlyph, fGlyph]);
        });

        it('works on fonts with coverage table format 2', function() {
            const vibur = loadSync('./test/fonts/Vibur.woff');
            const glyphs = vibur.stringToGlyphs('er');
            assert.equal(glyphs.length, 1);
            assert.equal(glyphs[0].name, 'er');
        });

        it('works on fonts with coverage table format 2 on low memory mode', function() {
            const vibur = loadSync('./test/fonts/Vibur.woff', {lowMemory: true});
            const glyphs = vibur.stringToGlyphs('er');
            assert.equal(glyphs.length, 1);
            assert.equal(glyphs[0].name, 'er');
        });

    });

    describe('hasChar', function() {
        it('returns correct results for non-CMAP fonts', function() {
            assert.equal(font.hasChar('i'), true);
            assert.equal(font.hasChar('x'), false);
        });

        it('returns correct results for CMAP fonts', function() {
            const cmapFont = loadSync('./test/fonts/TestCMAP14.otf');
            assert.equal(cmapFont.hasChar('a'), false);
            assert.equal(cmapFont.hasChar('≩'), true);
        });
    });

    describe('toTables', function() {
        it('returns an sfnt font table', function() {
            const tables = font.toTables();
            assert.ok(tables);
            assert.equal(tables.tableName, 'sfnt');
        });
    });

    describe('getMetrics', function() {
        let fira, sourceSans;

        before(function() {
            fira       = loadSync('test/fonts/FiraSansOT-Medium.otf');
            sourceSans = loadSync('test/fonts/SourceSansPro-Regular.otf');
        });

        it('returns default font metrics', function() {
            const metrics = font.getMetrics();
            assert.deepEqual(metrics, {
                ascender: 800,
                capHeight: 55,
                descender: 0,
                hCaretOffset: 0,
                hCaretSlopeRise: 800,
                hCaretSlopeRun: 0,
                lineGap: 0,
                underlinePosition: -3,
                underlineThickness: 2,
                xHeight: 34,
                yStrikeoutPosition: 20,
                yStrikeoutSize: 3,
                ySubscriptXOffset: 10,
                ySubscriptXSize: 40,
                ySubscriptYOffset: 10,
                ySubscriptYSize: 40,
                ySuperscriptXOffset: 30,
                ySuperscriptXSize: 40,
                ySuperscriptYOffset: 30,
                ySuperscriptYSize: 40,
            });
        })

        it('returns hhea values when USE_TYPO_METRICS flag is not set', function() {
            // SourceSansPro: useTypo=false, hhea.ascender=984
            const m = sourceSans.getMetrics();
            assert.equal(m.ascender,  sourceSans.tables.hhea.ascender);
            assert.equal(m.descender, sourceSans.tables.hhea.descender);
            assert.equal(m.lineGap,   sourceSans.tables.hhea.lineGap);
        });

        it('returns OS/2 typographic values when USE_TYPO_METRICS flag is set', function() {
            // FiraSansOT: useTypo=true, sTypoAscender=785, sTypoLineGap=200
            const m = fira.getMetrics();
            const os2 = fira.tables.os2;
            assert.equal(m.ascender,  os2.sTypoAscender);
            assert.equal(m.descender, os2.sTypoDescender);
            assert.equal(m.lineGap,   os2.sTypoLineGap);
        });

        it('typo ascender differs from hhea ascender when USE_TYPO_METRICS is set', function() {
            // This is the whole point of the method — hhea.ascender bakes in the line gap
            assert.notEqual(fira.getMetrics().ascender, fira.tables.hhea.ascender);
            assert.equal(fira.getMetrics().ascender, 785);
            assert.equal(fira.tables.hhea.ascender, 1050);
        });

        it('returns default font metrics for a real font', function() {
            const metrics = fira.getMetrics();
            assert.deepEqual(metrics, {
                ascender: 785,
                capHeight: 691,
                descender: -215,
                hCaretOffset: 0,
                hCaretSlopeRise: 1,
                hCaretSlopeRun: 0,
                lineGap: 200,
                underlinePosition: -75,
                underlineThickness: 50,
                xHeight: 529,
                yStrikeoutPosition: 316,
                yStrikeoutSize: 50,
                ySubscriptXOffset: 0,
                ySubscriptXSize: 650,
                ySubscriptYOffset: 75,
                ySubscriptYSize: 600,
                ySuperscriptXOffset: 0,
                ySuperscriptXSize: 650,
                ySuperscriptYOffset: 350,
                ySuperscriptYSize: 600
            });
        })
    })
});

describe('glyphset.mjs', function() {
    let font;

    const fGlyph = new Glyph({name: 'f', unicode: 102, path: new Path(), advanceWidth: 1});
    const iGlyph = new Glyph({name: 'i', unicode: 105, path: new Path(), advanceWidth: 1});
    const ffGlyph = new Glyph({name: 'f_f', unicode: 0xfb01, path: new Path(), advanceWidth: 1});
    const fiGlyph = new Glyph({name: 'f_i', unicode: 0xfb02, path: new Path(), advanceWidth: 1});
    const ffiGlyph = new Glyph({name: 'f_f_i', unicode: 0xfb03, path: new Path(), advanceWidth: 1});

    const glyphs = [
        new Glyph({name: '.notdef', unicode: 0, path: new Path(), advanceWidth: 1}),
        fGlyph, iGlyph, ffGlyph, fiGlyph, ffiGlyph
    ];

    beforeEach(function() {
        font = new Font({
            familyName: 'MyFont',
            styleName: 'Medium',
            unitsPerEm: 1000,
            ascender: 800,
            descender: 0,
            fsSelection: 42,
            tables: {os2: {achVendID: 'TEST'}},
            glyphs: glyphs
        });
    });

    describe('GlyphSet iterable', function() {
        it('must be iterable', function() {
            assert.ok(font.glyphs instanceof glyphset.GlyphSet);
            assert.equal(typeof font.glyphs[Symbol.iterator], 'function');
        });

        it('must iterate over glyphs', function() {
            let i = 0;
            for (const glyph of font.glyphs) {
                assert.ok(glyph instanceof Glyph);
                i++;
            }
            assert.equal(i, font.glyphs.length);
        });

        it('must iterate over glyphs in order', function() {
            let i = 0;
            for (const glyph of font.glyphs) {
                assert.equal(glyph.name, glyphs[i].name);
                i++;
            }
        });
    });

    
    describe('drawing', function() {
        const emojiFont = loadSync('./test/fonts/OpenMojiCOLRv0-subset.otf');
        
        it('draws layers', function() {
            let contextLogs = [];
            const ctx = createMockObject(contextLogs);
            emojiFont.getPath('🌈🔳', 0, 0, 12).draw(ctx);
            const expectedColors = [
                'rgba(234, 90, 71, 1)',
                'rgba(244, 170, 65, 1)',
                'rgba(252, 234, 43, 1)',
                'rgba(177, 204, 51, 1)',
                'rgba(146, 211, 245, 1)',
                'rgba(179, 153, 200, 1)',
                'rgba(0, 0, 0, 1)',
                'rgba(0, 0, 0, 1)',
                'rgba(0, 0, 0, 1)',
                'rgba(0, 0, 0, 1)',
                'rgba(0, 0, 0, 1)',
                'rgba(0, 0, 0, 1)',
                'rgba(0, 0, 0, 1)',
                'rgba(255, 255, 255, 1)',
                'rgba(63, 63, 63, 1)',
                'rgba(0, 0, 0, 1)',
                'rgba(0, 0, 0, 1)'
            ];
            const fillLogs = contextLogs
                .filter(log => log.property === 'fillStyle')
                .map(log => log.value);
            assert.deepEqual(fillLogs, expectedColors);
        });
    });
});
