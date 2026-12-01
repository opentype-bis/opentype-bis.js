import assert from 'assert';
import { parse } from '../src/opentype-bis.mjs';
import { readFileSync } from 'fs';

const loadSync = path => parse(readFileSync(path));

describe('gsub features', function() {
    let fira, abril;

    before(function() {
        fira       = loadSync('test/fonts/FiraSansOT-Medium.otf');
        abril      = loadSync('test/fonts/AbrilFatface-Regular.otf');
    });

    describe('Font.prototype.supportsFeature', function() {
        it('returns true for a feature present in the font GSUB table', function() {
            assert.equal(fira.supportsFeature('smcp'), true);
            assert.equal(fira.supportsFeature('c2sc'), true);
            assert.equal(fira.supportsFeature('onum'), true);
            assert.equal(fira.supportsFeature('liga'), true);
            assert.equal(fira.supportsFeature('dlig'), true);
        });

        it('returns false for a feature not in the font GSUB table', function() {
            assert.equal(abril.supportsFeature('smcp'), false);
            assert.equal(abril.supportsFeature('onum'), false);
            assert.equal(fira.supportsFeature('xxxx'), false);
        });

        it('accepts an explicit script tag', function() {
            assert.equal(fira.supportsFeature('smcp', 'latn'), true);
            assert.equal(fira.supportsFeature('smcp', 'arab'), false);
        });

        it('returns false when the font has no GSUB table', function() {
            const noGsubFont = parse(readFileSync('test/fonts/source-gen.otf'));
            // source-gen is a minimal programmatically-generated font with no GSUB
            assert.equal(noGsubFont.supportsFeature('liga'), false);
        });
    });

    describe('GSUB single substitution features (smcp, c2sc)', function() {
        it('smcp: lowercase letters are replaced with small cap glyph indexes', function() {
            const normal = fira.stringToGlyphs('hello', { features: {} });
            const small  = fira.stringToGlyphs('hello', { features: { smcp: true } });
            assert.equal(normal.length, small.length);
            // Every glyph should be different — smcp has full coverage for a-z in FiraSans
            for (let i = 0; i < normal.length; i++) {
                assert.notEqual(normal[i].index, small[i].index,
                    `glyph at position ${i} should be substituted by smcp`);
            }
        });

        it('smcp: does not affect glyphs when feature is disabled', function() {
            const a = fira.stringToGlyphs('hello', { features: {} });
            const b = fira.stringToGlyphs('hello', { features: { liga: false } });
            assert.deepEqual(a.map(g => g.index), b.map(g => g.index));
        });

        it('c2sc: uppercase letters are replaced with small cap glyph indexes', function() {
            const normal = fira.stringToGlyphs('HELLO', { features: {} });
            const small  = fira.stringToGlyphs('HELLO', { features: { c2sc: true } });
            assert.equal(normal.length, small.length);
            for (let i = 0; i < normal.length; i++) {
                assert.notEqual(normal[i].index, small[i].index,
                    `glyph at position ${i} should be substituted by c2sc`);
            }
        });

        it('smcp and c2sc produce the same small cap glyphs for matching letters', function() {
            // 'hello' lowercase via smcp should equal 'HELLO' uppercase via c2sc
            const smcpGlyphs = fira.stringToGlyphs('hello', { features: { smcp: true } });
            const c2scGlyphs = fira.stringToGlyphs('HELLO', { features: { c2sc: true } });
            assert.deepEqual(smcpGlyphs.map(g => g.index), c2scGlyphs.map(g => g.index));
        });
    });

    describe('GSUB ligature features (dlig)', function() {
        it('dlig: produces ligature glyph for a matching pair', function() {
            // AbrilFatface has a g+i discretionary ligature (glyph 349)
            const normal  = abril.stringToGlyphs('gi', { features: {} });
            const withDlig = abril.stringToGlyphs('gi', { features: { dlig: true } });
            assert.equal(normal.length, 2);
            assert.equal(withDlig.length, 1);
            assert.notEqual(withDlig[0].index, normal[0].index);
        });

        it('dlig: non-matching pairs are left unchanged', function() {
            const normal   = abril.stringToGlyphs('ab', { features: {} });
            const withDlig = abril.stringToGlyphs('ab', { features: { dlig: true } });
            assert.equal(normal.length, withDlig.length);
            assert.deepEqual(normal.map(g => g.index), withDlig.map(g => g.index));
        });
    });

    describe('GSUB digit substitution features (onum, tnum)', function() {
        it('onum: digit glyphs are replaced with oldstyle figure glyph indexes', function() {
            const normal = fira.stringToGlyphs('123', { features: {} });
            const with_onum = fira.stringToGlyphs('123', { features: { onum: true } });
            assert.equal(normal.length, with_onum.length);
            for (let i = 0; i < normal.length; i++) {
                assert.notEqual(normal[i].index, with_onum[i].index,
                    `glyph at position ${i} should be substituted by onum`);
            }
        });

        it('tnum: digit glyphs are replaced with tabular figure glyph indexes', function() {
            const normal = fira.stringToGlyphs('123', { features: {} });
            const with_tnum = fira.stringToGlyphs('123', { features: { tnum: true } });
            assert.equal(normal.length, with_tnum.length);
            for (let i = 0; i < normal.length; i++) {
                assert.notEqual(normal[i].index, with_tnum[i].index,
                    `glyph at position ${i} should be substituted by tnum`);
            }
        });

        it('onum and tnum produce different glyph indexes from each other', function() {
            const with_onum = fira.stringToGlyphs('123', { features: { onum: true } });
            const with_tnum = fira.stringToGlyphs('123', { features: { tnum: true } });
            assert.notDeepEqual(
                with_onum.map(g => g.index),
                with_tnum.map(g => g.index)
            );
        });

        it('digit substitutions do not affect letter glyphs in the same string', function() {
            const normalLetters = fira.stringToGlyphs('abc', { features: {} });
            const mixed = fira.stringToGlyphs('abc', { features: { onum: true } });
            assert.deepEqual(
                normalLetters.map(g => g.index),
                mixed.map(g => g.index)
            );
        });
    });

    describe('Font.prototype.updateFeatures extra tag passthrough', function() {
        it('includes user-specified tags not in the predefined list', function() {
            const updated = fira.updateFeatures({ smcp: true });
            const latnEntry = updated.find(f => f.script === 'latn');
            assert.ok(latnEntry.tags.includes('smcp'));
        });

        it('excludes predefined tags that are not enabled', function() {
            const updated = fira.updateFeatures({ smcp: true, liga: false });
            const latnEntry = updated.find(f => f.script === 'latn');
            assert.ok(!latnEntry.tags.includes('liga'));
            assert.ok(latnEntry.tags.includes('calt'));
        });

        it('includes predefined tags when they are enabled alongside extras', function() {
            const updated = fira.updateFeatures({ liga: true, smcp: true });
            const latnEntry = updated.find(f => f.script === 'latn');
            assert.ok(latnEntry.tags.includes('liga'));
            assert.ok(latnEntry.tags.includes('smcp'));
        });
    });
});
