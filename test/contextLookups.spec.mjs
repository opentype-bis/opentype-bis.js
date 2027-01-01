import assert from 'assert';
import { Font, Glyph, Path } from '../src/opentype-bis.mjs';
import FeatureQuery from '../src/features/featureQuery.mjs';
import { ContextParams } from '../src/tokenizer.mjs';

/**
 * Build a minimal font with GSUB context substitution format 2 (5.2) and
 * chaining context substitution formats 1 (6.1) and 2 (6.2).
 *
 * Glyphs: 0 .notdef, 1 a, 2 b, 3 c, 4 d, 5 e, 6 a.alt, 7 b.alt, 8 c.alt
 *
 * Lookup 0: single substitution a -> a.alt, b -> b.alt, c -> c.alt
 * Lookup 1 (6.1): backtrack d, input a b, lookahead c; lookup 0 at sequence index 1
 * Lookup 2 (6.2): backtrack {e}, input {a} {b}, lookahead {c}; lookup 0 at sequence index 1
 * Lookup 3 (5.2): input {a} {b} {c}; lookup 0 at sequence index 2
 * Lookup 4 (6.3): backtrack {d}, input {a} {b}, lookahead {c}; lookup 0 at sequence index 1
 * Lookup 5 (6.3): input {a, b} {a, b}; lookup 0 at sequence index 1
 *
 * Every rule substitutes an input glyph after the first one, so the tests check
 * that the substitution lands on the right position.
 *
 * Features: ss01 -> lookup 1, ss02 -> lookup 2, ss03 -> lookup 3,
 * ccmp -> ccmpLookup (ccmp is applied when laying out text).
 */
function buildContextFont(ccmpLookup) {
    const names = ['.notdef', 'a', 'b', 'c', 'd', 'e', 'a.alt', 'b.alt', 'c.alt'];
    const glyphs = names.map((name, i) => new Glyph({
        name,
        unicode: i >= 1 && i <= 5 ? name.charCodeAt(0) : undefined,
        advanceWidth: 500,
        path: new Path()
    }));
    const font = new Font({
        familyName: 'ContextLookupsTest',
        styleName: 'Regular',
        unitsPerEm: 1000,
        ascender: 800,
        descender: -200,
        glyphs
    });

    const langSys = { reserved: 0, reqFeatureIndex: 0xffff, featureIndexes: [0, 1, 2, 3] };
    font.tables.gsub = {
        version: 1,
        scripts: [
            { tag: 'DFLT', script: { defaultLangSys: langSys, langSysRecords: [] } },
            { tag: 'latn', script: { defaultLangSys: langSys, langSysRecords: [] } }
        ],
        features: [
            { tag: 'ccmp', feature: { featureParams: 0, lookupListIndexes: [ccmpLookup] } },
            { tag: 'ss01', feature: { featureParams: 0, lookupListIndexes: [1] } },
            { tag: 'ss02', feature: { featureParams: 0, lookupListIndexes: [2] } },
            { tag: 'ss03', feature: { featureParams: 0, lookupListIndexes: [3] } }
        ],
        lookups: [
            {
                lookupType: 1,
                lookupFlag: 0,
                subtables: [{
                    substFormat: 2,
                    coverage: { format: 1, glyphs: [1, 2, 3] },
                    substitute: [6, 7, 8]
                }]
            },
            {
                lookupType: 6,
                lookupFlag: 0,
                subtables: [{
                    substFormat: 1,
                    coverage: { format: 1, glyphs: [1] },
                    chainRuleSets: [[{
                        backtrack: [4],
                        input: [2],
                        lookahead: [3],
                        lookupRecords: [{ sequenceIndex: 1, lookupListIndex: 0 }]
                    }]]
                }]
            },
            {
                lookupType: 6,
                lookupFlag: 0,
                subtables: [{
                    substFormat: 2,
                    coverage: { format: 1, glyphs: [1] },
                    backtrackClassDef: { format: 1, startGlyph: 5, classes: [1] },
                    inputClassDef: { format: 1, startGlyph: 1, classes: [1, 2] },
                    lookaheadClassDef: { format: 1, startGlyph: 3, classes: [1] },
                    chainClassSet: [null, [{
                        backtrack: [1],
                        input: [2],
                        lookahead: [1],
                        lookupRecords: [{ sequenceIndex: 1, lookupListIndex: 0 }]
                    }]]
                }]
            },
            {
                lookupType: 5,
                lookupFlag: 0,
                subtables: [{
                    substFormat: 2,
                    coverage: { format: 1, glyphs: [1] },
                    classDef: { format: 1, startGlyph: 1, classes: [1, 2, 3] },
                    classSets: [null, [{
                        classes: [2, 3],
                        lookupRecords: [{ sequenceIndex: 2, lookupListIndex: 0 }]
                    }]]
                }]
            },
            {
                lookupType: 6,
                lookupFlag: 0,
                subtables: [{
                    substFormat: 3,
                    backtrackCoverage: [{ format: 1, glyphs: [4] }],
                    inputCoverage: [{ format: 1, glyphs: [1] }, { format: 1, glyphs: [2] }],
                    lookaheadCoverage: [{ format: 1, glyphs: [3] }],
                    lookupRecords: [{ sequenceIndex: 1, lookupListIndex: 0 }]
                }]
            },
            {
                lookupType: 6,
                lookupFlag: 0,
                subtables: [{
                    substFormat: 3,
                    backtrackCoverage: [],
                    inputCoverage: [{ format: 1, glyphs: [1, 2] }, { format: 1, glyphs: [1, 2] }],
                    lookaheadCoverage: [],
                    lookupRecords: [{ sequenceIndex: 1, lookupListIndex: 0 }]
                }]
            }
        ]
    };
    return font;
}

describe('context and chaining context substitution formats 1 and 2', function () {
    let query;

    beforeEach(function () {
        query = new FeatureQuery(buildContextFont(2));
    });

    function getContextLookup(tag) {
        const feature = query.getFeature({ tag, script: 'DFLT' });
        const lookupTable = query.getFeatureLookups(feature)[0];
        const subtable = query.getLookupSubtables(lookupTable)[0];
        return {
            substitutionType: query.getSubstitutionType(lookupTable, subtable),
            lookup: query.getLookupMethod(lookupTable, subtable)
        };
    }

    it('should substitute at the sequence index - chaining context substitution format 2 (62)', function () {
        const { substitutionType, lookup } = getContextLookup('ss02');
        assert.equal(substitutionType, '62');
        // e a b c: backtrack class {e}, input {a} {b}, lookahead {c} -> b becomes b.alt
        assert.deepEqual(lookup(new ContextParams([5, 1, 2, 3], 1)), [1, 7]);
        // d a b c: backtrack does not match
        assert.deepEqual(lookup(new ContextParams([4, 1, 2, 3], 1)), []);
        // e a b: lookahead missing
        assert.deepEqual(lookup(new ContextParams([5, 1, 2], 1)), []);
    });

    it('should substitute at the sequence index - chaining context substitution format 1 (61)', function () {
        const { substitutionType, lookup } = getContextLookup('ss01');
        assert.equal(substitutionType, '61');
        // d a b c: backtrack d, input a b, lookahead c -> b becomes b.alt
        assert.deepEqual(lookup(new ContextParams([4, 1, 2, 3], 1)), [1, 7]);
        // e a b c: backtrack does not match
        assert.deepEqual(lookup(new ContextParams([5, 1, 2, 3], 1)), []);
        // d a c c: input does not match
        assert.deepEqual(lookup(new ContextParams([4, 1, 3, 3], 1)), []);
    });

    it('should substitute at the sequence index - context substitution format 2 (52)', function () {
        const { substitutionType, lookup } = getContextLookup('ss03');
        assert.equal(substitutionType, '52');
        // a b c: input classes {a} {b} {c} -> c becomes c.alt
        assert.deepEqual(lookup(new ContextParams([1, 2, 3], 0)), [1, 2, 8]);
        // a b d: input does not match
        assert.deepEqual(lookup(new ContextParams([1, 2, 4], 0)), []);
        // a b: input too short
        assert.deepEqual(lookup(new ContextParams([1, 2], 0)), []);
    });

    it('should apply each format to text through ccmp', function () {
        // ccmp -> lookup 1 (61): b after d a, before c, becomes b.alt (7)
        const font61 = buildContextFont(1);
        assert.deepEqual(font61.stringToGlyphIndexes('dabc'), [4, 1, 7, 3]);
        assert.deepEqual(font61.stringToGlyphIndexes('eabc'), [5, 1, 2, 3]);
        // ccmp -> lookup 2 (62): b after e a, before c, becomes b.alt (7)
        const font62 = buildContextFont(2);
        assert.deepEqual(font62.stringToGlyphIndexes('eabc'), [5, 1, 7, 3]);
        assert.deepEqual(font62.stringToGlyphIndexes('dabc'), [4, 1, 2, 3]);
        // ccmp -> lookup 3 (52): c after a b becomes c.alt (8)
        const font52 = buildContextFont(3);
        assert.deepEqual(font52.stringToGlyphIndexes('abc'), [1, 2, 8]);
        assert.deepEqual(font52.stringToGlyphIndexes('abd'), [1, 2, 4]);
    });
});

describe('chaining context substitution format 3', function () {
    let query;

    beforeEach(function () {
        query = new FeatureQuery(buildContextFont(4));
    });

    function getLookup(lookupIndex) {
        const lookupTable = query.getLookupByIndex(lookupIndex);
        const subtable = query.getLookupSubtables(lookupTable)[0];
        assert.equal(query.getSubstitutionType(lookupTable, subtable), '63');
        return query.getLookupMethod(lookupTable, subtable);
    }

    it('should match each input coverage against the glyph at its own position', function () {
        const lookup = getLookup(4);
        // d a b c: backtrack {d}, input {a} {b}, lookahead {c} -> b becomes b.alt
        assert.deepEqual(lookup(new ContextParams([4, 1, 2, 3], 1)), [1, 7]);
        // d a a c: second input glyph is not covered by {b}
        assert.deepEqual(lookup(new ContextParams([4, 1, 1, 3], 1)), []);
        // d a b d: lookahead is not covered by {c}
        assert.deepEqual(lookup(new ContextParams([4, 1, 2, 4], 1)), []);
        // e a b c: backtrack is not covered by {d}
        assert.deepEqual(lookup(new ContextParams([5, 1, 2, 3], 1)), []);
    });

    it('should apply a lookup record only at its sequence index', function () {
        const lookup = getLookup(5);
        // a b: input {a, b} {a, b}, record at 1 -> only b becomes b.alt
        assert.deepEqual(lookup(new ContextParams([4, 1, 2, 3], 1)), [1, 7]);
    });

    it('should apply format 3 to text through ccmp', function () {
        assert.deepEqual(buildContextFont(4).stringToGlyphIndexes('dabc'), [4, 1, 7, 3]);
        assert.deepEqual(buildContextFont(4).stringToGlyphIndexes('daac'), [4, 1, 1, 3]);
        assert.deepEqual(buildContextFont(5).stringToGlyphIndexes('dabc'), [4, 1, 7, 3]);
    });
});

describe('nested lookups in context substitutions', function () {
    // Use glyph 7 for the ligature b c.
    const ligature = {
        substFormat: 1,
        coverage: { format: 1, glyphs: [2] },
        ligatureSets: [[{ ligGlyph: 7, components: [3] }]]
    };

    it('forms a ligature at sequence index 1 and resumes after the original input', function () {
        const font = buildContextFont(3);
        const lookups = font.tables.gsub.lookups;
        lookups[0] = { lookupType: 4, lookupFlag: 0, subtables: [ligature] };
        const rule = lookups[3].subtables[0].classSets[1][0];
        rule.lookupRecords[0].sequenceIndex = 1;

        assert.deepEqual(font.stringToGlyphIndexes('dabcabc'), [4, 1, 7, 1, 7]);
    });

    it('targets the shortened sequence after an extension ligature in a chaining rule', function () {
        const font = buildContextFont(4);
        const lookups = font.tables.gsub.lookups;
        const index = lookups.push({
            lookupType: 7,
            lookupFlag: 0,
            subtables: [{ substFormat: 1, lookupType: 4, extension: ligature }]
        }) - 1;
        // d [a b c a] c -> d [a bc a.alt] c. Index 2 now points at the last a.
        const rule = lookups[4].subtables[0];
        rule.inputCoverage.push({ format: 1, glyphs: [3, 5] }, { format: 1, glyphs: [1] });
        rule.lookupRecords = [
            { sequenceIndex: 1, lookupListIndex: index },
            { sequenceIndex: 2, lookupListIndex: 0 }
        ];

        assert.deepEqual(font.stringToGlyphIndexes('dabcac'), [4, 1, 7, 6, 3]);
        // The context still matches, but b e is not a ligature.
        assert.deepEqual(font.stringToGlyphIndexes('dabeac'), [4, 1, 2, 5, 1, 3]);
    });

    it('warns once per unsupported nested lookup and still applies later records', function () {
        const font = buildContextFont(4);
        const lookups = font.tables.gsub.lookups;
        const index = lookups.push({
            lookupType: 3,
            lookupFlag: 0,
            subtables: [{
                substFormat: 1,
                coverage: { format: 1, glyphs: [2] },
                alternateSets: [[7]]
            }]
        }) - 1;
        // Both an alternate and a recursive context lookup must be skipped.
        lookups[4].subtables[0].lookupRecords.unshift(
            { sequenceIndex: 1, lookupListIndex: index },
            { sequenceIndex: 0, lookupListIndex: 4 }
        );

        const warnings = [];
        const warn = console.warn;
        try {
            console.warn = message => warnings.push(message);
            assert.deepEqual(font.stringToGlyphIndexes('dabcdabc'), [4, 1, 7, 3, 4, 1, 7, 3]);
        } finally {
            console.warn = warn;
        }
        assert.equal(warnings.length, 2);
        assert.match(warnings[0], /31/);
        assert.match(warnings[1], /63/);
    });
});

describe('cursor advancement after a context rule matches', function () {
    /**
     * Glyphs: 0 .notdef, 1 a, 2 a.alt
     * Lookup 0: single substitution a -> a.alt
     * Lookup 1 (6.3, in ccmp): input {a} {a}; lookup 0 at sequence index 0
     */
    function buildFont() {
        const names = ['.notdef', 'a', 'a.alt'];
        const glyphs = names.map((name, i) => new Glyph({
            name,
            unicode: i === 1 ? 97 : undefined,
            advanceWidth: 500,
            path: new Path()
        }));
        const font = new Font({
            familyName: 'ContextAdvanceTest',
            styleName: 'Regular',
            unitsPerEm: 1000,
            ascender: 800,
            descender: -200,
            glyphs
        });
        const langSys = { reserved: 0, reqFeatureIndex: 0xffff, featureIndexes: [0] };
        font.tables.gsub = {
            version: 1,
            scripts: [
                { tag: 'DFLT', script: { defaultLangSys: langSys, langSysRecords: [] } },
                { tag: 'latn', script: { defaultLangSys: langSys, langSysRecords: [] } }
            ],
            features: [
                { tag: 'ccmp', feature: { featureParams: 0, lookupListIndexes: [1] } }
            ],
            lookups: [
                {
                    lookupType: 1,
                    lookupFlag: 0,
                    subtables: [{
                        substFormat: 2,
                        coverage: { format: 1, glyphs: [1] },
                        substitute: [2]
                    }]
                },
                {
                    lookupType: 6,
                    lookupFlag: 0,
                    subtables: [{
                        substFormat: 3,
                        backtrackCoverage: [],
                        inputCoverage: [{ format: 1, glyphs: [1] }, { format: 1, glyphs: [1] }],
                        lookaheadCoverage: [],
                        lookupRecords: [{ sequenceIndex: 0, lookupListIndex: 0 }]
                    }]
                }
            ]
        };
        return font;
    }

    it('should resume after the matched input sequence, not at the next glyph', function () {
        const font = buildFont();
        // a a | a: the second a is part of the first match, so it does not start one.
        assert.deepEqual(font.stringToGlyphIndexes('aaa'), [2, 1, 1]);
        // a a | a a: two separate matches.
        assert.deepEqual(font.stringToGlyphIndexes('aaaa'), [2, 1, 2, 1]);
        // the input runs to the end of the text
        assert.deepEqual(font.stringToGlyphIndexes('aa'), [2, 1]);
    });
});
