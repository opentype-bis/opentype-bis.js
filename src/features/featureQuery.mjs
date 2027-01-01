/**
 * Query a feature by some of it's properties to lookup a glyph substitution.
 */

import { ContextParams } from '../tokenizer.mjs';

/** @typedef {import('../font.mjs').Font} Font */

/**
 * @class SubstitutionAction
 * @property {number} id substitution type
 * @property {string} tag feature tag
 * @property {any} substitution substitution value(s)
 */
class SubstitutionAction {
    /**
     * @type {number} id substitution type
     */
    id;

    /**
     *  @type {string} tag feature tag
     */
    tag;

    /**
     * @type {any} substitution substitution value(s)
     */
    substitution;

    /**
     * Create a substitution action instance
     * @param {SubstitutionAction} action
     */
    constructor(action) {
        this.id = action.id;
        this.tag = action.tag;
        this.substitution = action.substitution;
    }
}

/**
 * Lookup a coverage table
 * @param {number} glyphIndex glyph index
 * @param {any} coverage coverage table
 */
function lookupCoverage(glyphIndex, coverage) {
    if (!glyphIndex) return -1;
    switch (coverage.format) {
        case 1:
            return coverage.glyphs.indexOf(glyphIndex);

        case 2: {
            let ranges = coverage.ranges;
            for (let i = 0; i < ranges.length; i++) {
                const range = ranges[i];
                if (glyphIndex >= range.start && glyphIndex <= range.end) {
                    let offset = glyphIndex - range.start;
                    return range.index + offset;
                }
            }
            break;
        }
        default:
            return -1; // not found
    }
    return -1;
}

/**
 * Handle a single substitution - format 1
 * @param {number} glyphIndex
 * @param {any} subtable
 */
function singleSubstitutionFormat1(glyphIndex, subtable) {
    let substituteIndex = lookupCoverage(glyphIndex, subtable.coverage);
    if (substituteIndex === -1) return null;
    return glyphIndex + subtable.deltaGlyphId;
}

/**
 * Handle a single substitution - format 2
 * @param {number} glyphIndex
 * @param {any} subtable
 */
function singleSubstitutionFormat2(glyphIndex, subtable) {
    let substituteIndex = lookupCoverage(glyphIndex, subtable.coverage);
    if (substituteIndex === -1) return null;
    return subtable.substitute[substituteIndex];
}

/**
 * Match a sequence against expected values using a value getter function
 * @param {ContextParams} context the context to match against
 * @param {Array} expected expected values to match
 * @param {Function} getValue function to get comparison value from context item (returns the item by default)
 * @returns {boolean} true if sequence matches
 */
function matchBackSequence(context, expected, getValue = (item) => item) {
    let j = context.index - 1;
    for (let i = 0; i < expected.length; i++) {
        // TODO: Add support for lookup flags to skip glyphs for matching based on the
        // gdef.classDef
        // while (should-skip-based-on-flags && j >= 0) {
        //     j--;
        // }
        if (j < 0) return false;
        if (getValue(context.context[j--]) !== expected[i]) return false;
    }
    return true;
}

/**
 * Match a sequence against expected values using a value getter function
 * @param {ContextParams} context the context to match against
 * @param {Array} expected expected values to match
 * @param {number} offset offset from the context center to start match
 * @param {Function} getValue function to get comparison value from context item (returns the item by default)
 * @returns {boolean} true if sequence matches
 */
function matchAheadSequence(
    context,
    expected,
    offset,
    getValue = (item) => item
) {
    let j = context.index + offset;
    for (let i = 0; i < expected.length; i++) {
        // TODO: Add support for lookup flags to skip glyphs for matching based on the
        // gdef.classDef
        // while (
        //     should-skip-based-on-flags &&
        //     j < context.context.length
        // ) {
        //     j++;
        // }
        if (j >= context.context.length) {
            return false;
        }
        if (getValue(context.context[j++]) !== expected[i]) {
            return false;
        }
    }
    return true;
}

/**
 * Match a sequence against expected values using a value getter function
 * @param {ContextParams} context the context to match against
 * @param {Array} expected expected values to match
 * @param {Function} getValue function to get comparison value from context item (returns the item by default)
 * @returns {boolean} true if sequence matches
 */
function matchInputSequence(context, expected, getValue = (item) => item) {
    let j = context.index + 1;
    for (let i = 0; i < expected.length; i++) {
        // while (
        //     should-skip-based-on-flags &&
        //     j < context.context.length
        // ) {
        //     j++;
        // }
        if (j >= context.context.length) return false;
        if (getValue(context.context[j++]) !== expected[i]) return false;
    }
    return true;
}

/**
 * Get the current glyph index from context params
 * @param {ContextParams} contextParams context params
 */
function getCurrentGlyphIndex(contextParams) {
    let glyphIndex = contextParams.current;
    return Array.isArray(glyphIndex) ? glyphIndex[0] : glyphIndex;
}

/**
 * Nested lookup types a (chaining) context rule may apply: single
 * substitution (1.1, 1.2), multiple substitution (2.1) and ligatures (4.1).
 */
const NESTED_SUBSTITUTION_TYPES = [11, 12, 21, 41];
const warnedNestedLookups = new WeakSet();

/**
 * Apply the lookup records of a matched (chaining) context rule.
 *
 * Returns the whole input sequence, with each lookup record's nested
 * substitution placed at its sequenceIndex. applySubstitution lays this list
 * over the tokens starting at the current one, so the result lands on the
 * glyph the record targets, not on the first glyph of the input.
 *
 * Within a nested lookup, the first subtable that applies to the glyph wins.
 *
 * @this FeatureQuery
 * @param {Array} lookupRecords the rule's sequence lookup records
 * @param {Array<number>} inputSequence glyph indexes of the matched input sequence
 * @returns {Array} the input sequence with the nested substitutions applied
 */
function applyContextLookupRecords(lookupRecords, inputSequence) {
    const substitutions = [].concat(inputSequence);
    let positions;
    for (let i = 0; i < lookupRecords.length; i++) {
        const { sequenceIndex, lookupListIndex } = lookupRecords[i];
        const lookupTable = this.getLookupByIndex(lookupListIndex);
        if (!lookupTable) continue;
        const glyphIndex = substitutions[sequenceIndex];
        // Out of range, or already expanded by a nested multiple substitution.
        if (typeof glyphIndex !== 'number') continue;
        for (let s = 0; s < lookupTable.subtables.length; s++) {
            let table = lookupTable;
            let subtable = table.subtables[s];
            let type = this.getSubstitutionType(table, subtable);
            if (type === 71) {
                table = subtable;
                subtable = table.extension;
                type = this.getSubstitutionType(table, subtable);
            }
            if (!NESTED_SUBSTITUTION_TYPES.includes(type)) {
                if (!warnedNestedLookups.has(lookupTable)) {
                    warnedNestedLookups.add(lookupTable);
                    console.warn(
                        `Skipping unsupported substitution type ${type} in nested lookup ${lookupListIndex}`
                    );
                }
                break;
            }
            const lookup = this.getLookupMethod(table, subtable);
            if (type === 41) {
                const ligature = lookup(
                    new ContextParams(substitutions, sequenceIndex)
                );
                if (!ligature) continue;
                // Later records index the shortened sequence. Keep the original
                // token positions for applying the result of the whole rule.
                positions ??= inputSequence.map((_, index) => index);
                const count = ligature.components.length;
                positions.splice(sequenceIndex + 1, count);
                substitutions.splice(
                    sequenceIndex,
                    count + 1,
                    ligature.ligGlyph
                );
                break;
            }
            const substitution = lookup(glyphIndex);
            if (substitution !== null && substitution !== undefined) {
                substitutions[sequenceIndex] = substitution;
                break;
            }
        }
    }
    if (!positions) return substitutions;
    // An empty sequence marks a consumed component for applySubstitution.
    const aligned = inputSequence.map(() => []);
    for (let i = 0; i < positions.length; i++) {
        aligned[positions[i]] = substitutions[i];
    }
    return aligned;
}

/**
 * Handle chaining context substitution - format 1 (glyph-based)
 * @this FeatureQuery
 * @param {ContextParams} contextParams context params to lookup
 * @param {Object.<string, any>} subtable the subtable containing chain rule sets
 */
function chainingSubstitutionFormat1(contextParams, subtable) {
    const glyphIndex = getCurrentGlyphIndex(contextParams);
    const coverageIndex = lookupCoverage(glyphIndex, subtable.coverage);
    if (coverageIndex === -1) return [];

    const chainRuleSet = subtable.chainRuleSets[coverageIndex];
    if (!chainRuleSet) return [];

    for (let r = 0; r < chainRuleSet.length; r++) {
        const rule = chainRuleSet[r];

        // Check backtrack glyphs
        if (!matchBackSequence(contextParams, rule.backtrack)) continue;

        // Check input glyphs (starting from second glyph)
        if (!matchInputSequence(contextParams, rule.input)) continue;

        // Check lookahead glyphs
        if (
            !matchAheadSequence(
                contextParams,
                rule.lookahead,
                rule.input.length + 1
            )
        )
            continue;

        return applyContextLookupRecords.call(
            this,
            rule.lookupRecords,
            [glyphIndex].concat(rule.input)
        );
    }

    return [];
}

/**
 * Handle chaining context substitution - format 2 (class-based)
 * @this FeatureQuery
 * @param {ContextParams} contextParams context params to lookup
 * @param {Object.<string, any>} subtable the subtable containing class definitions
 */
function chainingSubstitutionFormat2(contextParams, subtable) {
    const glyphIndex = getCurrentGlyphIndex(contextParams);
    const coverageIndex = lookupCoverage(glyphIndex, subtable.coverage);
    if (coverageIndex === -1) return [];

    const inputClass = this.font.substitution.getGlyphClass(
        subtable.inputClassDef,
        glyphIndex
    );
    const chainClassSet = subtable.chainClassSet[inputClass];
    if (!chainClassSet) return [];

    const getBacktrackClass = (glyph) =>
        this.font.substitution.getGlyphClass(subtable.backtrackClassDef, glyph);
    const getInputClass = (glyph) =>
        this.font.substitution.getGlyphClass(subtable.inputClassDef, glyph);
    const getLookaheadClass = (glyph) =>
        this.font.substitution.getGlyphClass(subtable.lookaheadClassDef, glyph);

    for (let r = 0; r < chainClassSet.length; r++) {
        const rule = chainClassSet[r];

        // Check backtrack classes
        if (
            !matchBackSequence(contextParams, rule.backtrack, getBacktrackClass)
        )
            continue;

        // Check input classes (starting from second glyph)
        if (!matchInputSequence(contextParams, rule.input, getInputClass))
            continue;

        // Check lookahead classes
        if (
            !matchAheadSequence(
                contextParams,
                rule.lookahead,
                rule.input.length + 1,
                getLookaheadClass
            )
        )
            continue;

        return applyContextLookupRecords.call(
            this,
            rule.lookupRecords,
            [glyphIndex].concat(
                contextParams.context.slice(
                    contextParams.index + 1,
                    contextParams.index + 1 + rule.input.length
                )
            )
        );
    }

    return [];
}

/**
 * Check a context sequence against a list of coverage tables, one per position
 * @param {ContextParams} context
 * @param {number} offset offset from the context center to start match
 * @param {Array<any>} coverages
 * @returns {boolean} true if coverages match
 */
function matchCoveragesAhead(context, coverages, offset) {
    let j = context.index + offset;
    for (let i = 0; i < coverages.length; i++) {
        if (j < 0 || j >= context.length) return false;
        if (lookupCoverage(context.context[j++], coverages[i]) === -1) {
            return false;
        }
    }
    return true;
}

/**
 * Check a context sequence against a list of coverage tables, one per position
 * @param {ContextParams} context
 * @param {number} offset offset from the context center to start match
 * @param {Array<any>} coverages
 * @returns {boolean} true if coverages match
 */
function matchCoveragesBack(context, coverages, offset) {
    let j = context.index + offset;
    for (let i = 0; i < coverages.length; i++) {
        if (j < 0 || j >= context.length) return false;
        if (lookupCoverage(context.context[j--], coverages[i]) === -1) {
            return false;
        }
    }
    return true;
}

/**
 * Handle chaining context substitution - format 3 (coverage-based)
 * @this FeatureQuery
 * @param {ContextParams} contextParams context params to lookup
 * @param {Object.<string, any>} subtable the subtable containing coverages
 */
function chainingSubstitutionFormat3(contextParams, subtable) {
    // INPUT: each coverage against the glyph at its own position
    const inputCount = subtable.inputCoverage.length;
    const inputSequence = [];
    for (let i = 0; i < inputCount; i++) {
        inputSequence.push(contextParams.get(i));
    }

    // input
    if (!matchCoveragesAhead(contextParams, subtable.inputCoverage, 0)) {
        return [];
    }

    // LOOKAHEAD: the glyphs after the input sequence
    if (
        !matchCoveragesAhead(
            contextParams,
            subtable.lookaheadCoverage,
            inputCount
        )
    ) {
        return [];
    }

    // BACKTRACK: listed starting from the glyph closest to the input
    if (!matchCoveragesBack(contextParams, subtable.backtrackCoverage, -1)) {
        return [];
    }

    return applyContextLookupRecords.call(
        this,
        subtable.lookupRecords,
        inputSequence
    );
}

/**
 * Handle ligature substitution - format 1
 * @param {ContextParams} contextParams context params to lookup
 */
function ligatureSubstitutionFormat1(contextParams, subtable) {
    // COVERAGE LOOKUP //
    let glyphIndex = contextParams.current;
    let ligSetIndex = lookupCoverage(glyphIndex, subtable.coverage);
    if (ligSetIndex === -1) return null;
    // COMPONENTS LOOKUP
    // (!) note, components are ordered in the written direction.
    let ligature;
    let ligatureSet = subtable.ligatureSets[ligSetIndex];
    for (let s = 0; s < ligatureSet.length; s++) {
        ligature = ligatureSet[s];
        for (let l = 0; l < ligature.components.length; l++) {
            const lookaheadItem = contextParams.get(1 + l);
            const component = ligature.components[l];
            if (lookaheadItem !== component) break;
            if (l === ligature.components.length - 1) return ligature;
        }
    }
    return null;
}

/**
 * Handle context substitution - format 1 (glyph-based)
 * @this FeatureQuery
 * @param {ContextParams} contextParams context params to lookup
 * @param {Object.<string, any>} subtable the subtable containing rule sets
 */
function contextSubstitutionFormat1(contextParams, subtable) {
    const glyphIndex = getCurrentGlyphIndex(contextParams);
    const coverageIndex = lookupCoverage(glyphIndex, subtable.coverage);
    if (coverageIndex === -1) return [];

    // Only the rule set for the current glyph applies.
    const ruleSet = subtable.ruleSets[coverageIndex];
    if (!ruleSet) return [];

    for (let r = 0; r < ruleSet.length; r++) {
        const rule = ruleSet[r];
        // Check input glyphs (starting from second glyph)
        if (!matchInputSequence(contextParams, rule.input)) continue;

        return applyContextLookupRecords.call(
            this,
            rule.lookupRecords,
            [glyphIndex].concat(rule.input)
        );
    }

    return [];
}

/**
 * Handle context substitution - format 2 (class-based)
 * @this FeatureQuery
 * @param {ContextParams} contextParams context params to lookup
 * @param {Object.<string, any>} subtable the subtable containing class definitions
 */
function contextSubstitutionFormat2(contextParams, subtable) {
    const glyphIndex = getCurrentGlyphIndex(contextParams);
    const coverageIndex = lookupCoverage(glyphIndex, subtable.coverage);
    if (coverageIndex === -1) return [];

    const getClass = (glyph) =>
        this.font.substitution.getGlyphClass(subtable.classDef, glyph);

    // Get the class set for this class (may be null for unused classes)
    const classSet = subtable.classSets[getClass(glyphIndex)];
    if (!classSet) return [];

    for (let r = 0; r < classSet.length; r++) {
        const rule = classSet[r];
        // Check input classes (starting from second glyph)
        if (!matchAheadSequence(contextParams, rule.classes, 1, getClass))
            continue;

        return applyContextLookupRecords.call(
            this,
            rule.lookupRecords,
            [glyphIndex].concat(
                contextParams.lookahead.slice(0, rule.classes.length)
            )
        );
    }

    return [];
}

/**
 * Handle context substitution - format 3 (coverage-based)
 * @this FeatureQuery
 * @param {ContextParams} contextParams context params to lookup
 * @param {Object.<string, any>} subtable the subtable containing coverages
 */
function contextSubstitutionFormat3(contextParams, subtable) {
    // Check each coverage against the glyph at the corresponding position
    const inputSequence = [];
    for (let i = 0; i < subtable.coverages.length; i++) {
        const glyphIndex = contextParams.get(i);
        if (lookupCoverage(glyphIndex, subtable.coverages[i]) === -1) {
            return [];
        }
        inputSequence.push(glyphIndex);
    }
    return applyContextLookupRecords.call(
        this,
        subtable.lookupRecords,
        inputSequence
    );
}

/**
 * Handle decomposition substitution - format 1
 * @param {number} glyphIndex glyph index
 * @param {any} subtable subtable
 */
function decompositionSubstitutionFormat1(glyphIndex, subtable) {
    let substituteIndex = lookupCoverage(glyphIndex, subtable.coverage);
    if (substituteIndex === -1) return null;
    return subtable.sequences[substituteIndex];
}

/**
 * @typedef FQuery
 * @property {string=} tag feature tag
 * @property {string} script feature script
 * @property {ContextParams=} contextParams context params
 */

/**
 * Create feature query instance
 * @param {Font} font opentype font instance
 */
class FeatureQuery {
    features = {};

    /**
     * A map of feature index to an alternate feature definition
     * that has been selected by a variable font feature variation
     * condition set. Values here have been determine to match the
     * current set of conditions.
     *
     * @type {Map.<number, any>|null}
     */
    featureSubstitutions = null;

    constructor(font) {
        this.font = font;
    }
    /**
     * Get default script features indexes
     */
    getDefaultScriptFeaturesIndexes() {
        const scripts = this.font.tables.gsub.scripts;
        for (let s = 0; s < scripts.length; s++) {
            const script = scripts[s];
            if (script.tag === 'DFLT')
                return script.script.defaultLangSys.featureIndexes;
        }
        return [];
    }

    /**
     * Get feature indexes of a specific script
     * @param {string} scriptTag script tag
     */
    getScriptFeaturesIndexes(scriptTag) {
        const tables = this.font.tables;
        if (!tables.gsub) return [];
        if (!scriptTag) return this.getDefaultScriptFeaturesIndexes();
        const scripts = this.font.tables.gsub.scripts;
        for (let i = 0; i < scripts.length; i++) {
            const script = scripts[i];
            if (script.tag === scriptTag && script.script.defaultLangSys) {
                return script.script.defaultLangSys.featureIndexes;
            } else {
                let langSysRecords = script.langSysRecords;
                if (langSysRecords) {
                    for (let j = 0; j < langSysRecords.length; j++) {
                        const langSysRecord = langSysRecords[j];
                        if (langSysRecord.tag === scriptTag) {
                            let langSys = langSysRecord.langSys;
                            return langSys.featureIndexes;
                        }
                    }
                }
            }
        }
        return this.getDefaultScriptFeaturesIndexes();
    }

    /**
     * Select the active feature substitutions for these coordinates.
     *
     * @param {Array<number>} normalizedCoords
     */
    setVariation(normalizedCoords) {
        this.featureSubstitutions = null;
        const variations = this.font.tables.gsub?.variations;
        if (!variations) return;

        // The spec says: use the FIRST record whose whole condition set matches
        const record = variations.find(({ conditionSet }) =>
            conditionSet.every((c) => {
                const v = normalizedCoords[c.axisIndex];
                return v >= c.filterRangeMinValue && v <= c.filterRangeMaxValue;
            })
        );

        // When one condition set is matched, all of the substitutions
        // take effect.
        if (record && record.featureTable.majorVersion == 1) {
            this.featureSubstitutions = new Map(
                record.featureTable.substitutions.map((s) => [
                    s.featureIndex,
                    s.alternateFeature
                ])
            );
        }
    }

    /**
     * Map a feature tag to a gsub feature
     * @param {any} features gsub features
     * @param {string} scriptTag script tag
     */
    mapTagsToFeatures(features, scriptTag) {
        let tags = {};
        for (let i = 0; i < features.length; i++) {
            const tag = features[i].tag;
            const feature = features[i].feature;
            const index = features[i].index;
            tags[tag] = { ...feature, index };
        }
        this.features[scriptTag].tags = tags;
    }

    /**
     * Get features of a specific script
     * @param {string} scriptTag script tag
     */
    getScriptFeatures(scriptTag) {
        let features = this.features[scriptTag] ?? [];
        if (Object.prototype.hasOwnProperty.call(this.features, scriptTag))
            return features;
        const featuresIndexes = this.getScriptFeaturesIndexes(scriptTag);
        if (!featuresIndexes) return null;
        const gsub = this.font.tables.gsub;
        features = featuresIndexes.map((index) => ({
            ...gsub.features[index],
            index: index
        }));
        this.features[scriptTag] = features;
        this.mapTagsToFeatures(features, scriptTag);
        return features;
    }

    /**
     * Get substitution type
     * @param {any} lookupTable lookup table
     * @param {any} subtable subtable
     * @returns {number}
     */
    getSubstitutionType(lookupTable, subtable) {
        return lookupTable.lookupType * 10 + subtable.substFormat;
    }

    /**
     * Get lookup method
     * @param {any} lookupTable lookup table
     * @param {any} subtable subtable
     */
    getLookupMethod(lookupTable, subtable) {
        let substitutionType = this.getSubstitutionType(lookupTable, subtable);
        switch (substitutionType) {
            case 11:
                return (glyphIndex) =>
                    singleSubstitutionFormat1.apply(this, [
                        glyphIndex,
                        subtable
                    ]);
            case 12:
                return (glyphIndex) =>
                    singleSubstitutionFormat2.apply(this, [
                        glyphIndex,
                        subtable
                    ]);
            case 61:
                return (contextParams) =>
                    chainingSubstitutionFormat1.apply(this, [
                        contextParams,
                        subtable
                    ]);
            case 62:
                return (contextParams) =>
                    chainingSubstitutionFormat2.apply(this, [
                        contextParams,
                        subtable
                    ]);
            case 63:
                return (contextParams) =>
                    chainingSubstitutionFormat3.apply(this, [
                        contextParams,
                        subtable
                    ]);
            case 41:
                return (contextParams) =>
                    ligatureSubstitutionFormat1.apply(this, [
                        contextParams,
                        subtable
                    ]);
            case 21:
                return (glyphIndex) =>
                    decompositionSubstitutionFormat1.apply(this, [
                        glyphIndex,
                        subtable
                    ]);
            case 51:
                return (contextParams) =>
                    contextSubstitutionFormat1.apply(this, [
                        contextParams,
                        subtable
                    ]);
            case 52:
                return (contextParams) =>
                    contextSubstitutionFormat2.apply(this, [
                        contextParams,
                        subtable
                    ]);
            case 53:
                return (contextParams) =>
                    contextSubstitutionFormat3.apply(this, [
                        contextParams,
                        subtable
                    ]);
            default:
                throw new Error(
                    `substitutionType : ${substitutionType} ` +
                        `lookupType: ${lookupTable.lookupType} - ` +
                        `substFormat: ${subtable.substFormat} ` +
                        'is not yet supported'
                );
        }
    }

    /**
     * [ LOOKUP TYPES ]
     * -------------------------------
     * Single                        1;
     * Multiple                      2;
     * Alternate                     3;
     * Ligature                      4;
     * Context                       5;
     * ChainingContext               6;
     * ExtensionSubstitution         7;
     * ReverseChainingContext        8;
     * -------------------------------
     *
     */

    /**
     * Lookup a feature using a query parameters
     * @param {FQuery} query feature query
     */
    lookupFeature(query) {
        let contextParams = query.contextParams;
        let currentIndex = contextParams.index;
        const feature = this.getFeature({
            tag: query.tag,
            script: query.script
        });
        if (!feature)
            return new Error(
                `font '${(this.font.names.unicode || this.font.names.windows || this.font.names.macintosh).fullName.en}' ` +
                    `doesn't support feature '${query.tag}' ` +
                    `for script '${query.script}'.`
            );
        const lookups = this.getFeatureLookups(feature);
        const substitutions = [].concat(contextParams.context);
        for (let l = 0; l < lookups.length; l++) {
            const lookupTable = lookups[l];
            contextParams = this.processLookupSubtablesAtIndex(
                lookupTable,
                query.tag,
                currentIndex,
                substitutions,
                contextParams
            );
        }
        return substitutions.length ? substitutions : null;
    }

    /**
     * Run every subtable of one GSUB lookup at a fixed glyph index.
     * Mutates `substitutions`; refreshes context after each subtable.
     *
     * @param {Object.<string, any>} lookupTable
     * @param {string} tag
     * @param {number} currentIndex
     * @param {Array} substitutions
     * @param {ContextParams} contextParams
     * @returns {ContextParams}
     */
    processLookupSubtablesAtIndex(
        lookupTable,
        tag,
        currentIndex,
        substitutions,
        contextParams
    ) {
        const subtables = this.getLookupSubtables(lookupTable);
        for (let s = 0; s < subtables.length; s++) {
            let subtable = subtables[s];
            let id = this.getSubstitutionType(lookupTable, subtable);
            let lookup;

            if (id === 71) {
                // This is an extension subtable, so lookup the target subtable
                id = this.getSubstitutionType(subtable, subtable.extension);
                lookup = this.getLookupMethod(subtable, subtable.extension);
                subtable = subtable.extension;
            } else {
                lookup = this.getLookupMethod(lookupTable, subtable);
            }

            let substitution;
            switch (id) {
                case 11:
                case 12:
                case 21:
                    substitution = lookup(contextParams.current);
                    if (substitution) {
                        substitutions.splice(
                            currentIndex,
                            1,
                            new SubstitutionAction({
                                id,
                                tag,
                                substitution
                            })
                        );
                    }
                    break;
                case 41:
                    substitution = lookup(contextParams);
                    if (substitution) {
                        substitutions.splice(
                            currentIndex,
                            1,
                            new SubstitutionAction({
                                id,
                                tag,
                                substitution
                            })
                        );
                    }
                    break;
                case 51:
                case 52:
                case 53:
                case 61:
                case 62:
                case 63:
                    substitution = lookup(contextParams);
                    if (Array.isArray(substitution) && substitution.length) {
                        substitutions.splice(
                            currentIndex,
                            1,
                            new SubstitutionAction({
                                id,
                                tag,
                                substitution
                            })
                        );
                    }
                    break;
            }

            contextParams = new ContextParams(substitutions, currentIndex);
            if (Array.isArray(substitution) && !substitution.length) continue;
            substitution = null;
        }
        return contextParams;
    }

    /**
     * Apply a single GSUB lookup table at the current position in contextParams.
     *
     * Used by features that must apply lookups one-at-a-time over the entire
     * glyph string (OpenType spec ordering: each lookup runs over all positions
     * before the next lookup starts). This lets later lookups see the substituted
     * forms produced by earlier ones.
     *
     * @param {Object.<string, any>} lookupTable - a parsed GSUB lookup table
     * @param {string} tag - the feature tag (e.g. 'calt')
     * @param {ContextParams} contextParams - context built from the full glyph string
     * @returns {SubstitutionAction|null}
     */
    applyLookupTableAtPosition(lookupTable, tag, contextParams) {
        const currentIndex = contextParams.index;
        // Note that we do not make a copy of the contextParams.context array
        // here, which is too expensive. This is safe because applyLookup builds
        // a new contextParams on every call.
        const substitutions = contextParams.context;
        this.processLookupSubtablesAtIndex(
            lookupTable,
            tag,
            currentIndex,
            substitutions,
            contextParams
        );
        const result = substitutions[currentIndex];
        return result instanceof SubstitutionAction ? result : null;
    }

    /**
     * Checks if a font supports a specific features
     * @param {FQuery} query feature query object
     */
    supports(query) {
        if (!query.script) return false;
        this.getScriptFeatures(query.script);
        const supportedScript = Object.prototype.hasOwnProperty.call(
            this.features,
            query.script
        );
        if (!query.tag) return supportedScript;
        const supportedFeature = this.features[query.script].some(
            (feature) => feature.tag === query.tag
        );
        return supportedScript && supportedFeature;
    }

    /**
     * Get lookup table subtables
     * @param {any} lookupTable lookup table
     */
    getLookupSubtables(lookupTable) {
        return lookupTable.subtables || null;
    }

    /**
     * Get lookup table by index
     * @param {number} index lookup table index
     */
    getLookupByIndex(index) {
        const lookups = this.font.tables.gsub.lookups;
        return lookups[index] || null;
    }

    /**
     * Get lookup tables for a feature
     * @param {any} feature
     */
    getFeatureLookups(feature) {
        // TODO: memoize
        return feature.lookupListIndexes.map(this.getLookupByIndex.bind(this));
    }

    /**
     * Query a feature by it's properties
     * @param {any} query an object that describes the properties of a query
     */
    getFeature(query) {
        if (!this.font) return { FAIL: 'No font was found' };
        if (
            !Object.prototype.hasOwnProperty.call(this.features, query.script)
        ) {
            this.getScriptFeatures(query.script);
        }
        const scriptFeatures = this.features[query.script];
        if (!scriptFeatures)
            return { FAIL: `No feature for script ${query.script}` };
        if (!scriptFeatures.tags[query.tag]) return null;
        const feature = scriptFeatures.tags[query.tag];
        return this.featureSubstitutions?.get(feature.index) ?? feature;
    }
}

export default FeatureQuery;
export { FeatureQuery, SubstitutionAction };
