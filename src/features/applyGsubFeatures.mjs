/**
 * Shared GSUB feature application for every script.
 *
 * This follows the OpenType processing model: the lookups of all features in a
 * stage are merged, sorted by their LookupList index, and each lookup is applied
 * across the whole run of glyphs before the next lookup starts. A feature can be
 * restricted to some of the glyphs in the run (like HarfBuzz's feature masks),
 * e.g. `numr` only on the numerator digits of a fraction, or `init` only on
 * glyphs in initial joining position. The other glyphs stay in the context, so
 * backtrack and lookahead still see them.
 *
 * Ligature components and deleted glyphs, like the 'i' in an 'f-i' => 'fi'
 * substituion, are dropped from the run before each lookup, so lookups only ever
 * see live glyphs and the multi-glyph substitutions (ligatures, chaining rules)
 * don't trip over the dead glyphs.
 *
 * For more complex scripts (not Latin), we should break up the processing into
 * multiple passes, as HarfBuzz does, with the 'rvrn', 'ccmp', etc. done first,
 * then script-specific processsing, then stylistic substitutions, with the option
 * to use hand-crafted code to reprocess the tokens between the stages.
 */

import { ContextParams } from '../tokenizer.mjs';
import applySubstitution from './applySubstitution.mjs';

/**
 * Glyph ids used for lookup matching. A token holding a multiple-substitution
 * result (an array of glyph ids) matches on its first glyph; getTextGlyphs
 * still expands the whole sequence for output.
 * @param {Array} tokens
 * @returns {Array<number>}
 */
export function glyphContext(tokens) {
    return tokens.map((token) => {
        const value = token.activeState.value;
        return Array.isArray(value) ? value[0] : value;
    });
}

/**
 * @param {Array} tokens
 * @returns {Array} the tokens that have not been deleted by a substitution
 */
function liveTokens(tokens) {
    return tokens.filter((token) => !token.state.deleted);
}

/**
 * Apply one GSUB lookup to every eligible position of a run.
 * @param {FeatureQuery} query
 * @param {object} lookupTable
 * @param {string} tag the feature tag the substitution is recorded under
 * @param {Array} tokens the run of tokens
 * @param {function(object): boolean} [isEligible] positions the lookup may act on
 */
function applyLookup(query, lookupTable, tag, tokens, isEligible) {
    let run = liveTokens(tokens);
    let context = glyphContext(run);
    for (let i = 0; i < run.length; i++) {
        if (isEligible && !isEligible(run[i])) continue;
        const contextParams = new ContextParams(context, i);
        const action = query.applyLookupTableAtPosition(
            lookupTable,
            tag,
            contextParams
        );
        if (!action) continue;
        const current = run[i];
        applySubstitution(action, run, i);
        // A ligature deletes the tokens after `i`, and a chaining rule can
        // replace tokens on either side, so rebuild the run and its context
        // before matching the next position.
        run = liveTokens(run);
        context = glyphContext(run);
        // If the current token itself was deleted, its successor has moved into
        // slot `i` and has not been visited yet.
        if (current.state.deleted) i--;
    }
}

/**
 * Apply a stage of GSUB features to a run of tokens. Lookups are grouped, then
 * sorted, then applied.
 *
 * @this {Bidi} a Bidi instance with a `query` (FeatureQuery)
 * @param {string} script OpenType script tag, e.g. 'latn'
 * @param {Array<{tag: string, filter?: function(object): boolean}>} features
 *   the features of this stage; `filter`, when given, limits the feature to the
 *   tokens it returns true for
 * @param {Array} tokens the run of tokens to process
 */
export function applyGsubFeatures(script, features, tokens) {
    if (!tokens.length) return;
    // lookup index -> { tag, filters } for every lookup referenced by a feature
    const lookupOwners = new Map();
    for (let f = 0; f < features.length; f++) {
        const { tag, filter } = features[f];
        const feature = this.query.getFeature({ tag, script });
        if (!feature || feature.FAIL) continue;
        const indexes = feature.lookupListIndexes;
        for (let l = 0; l < indexes.length; l++) {
            const owner = lookupOwners.get(indexes[l]);
            if (owner) {
                owner.filters.push(filter || null);
            } else {
                lookupOwners.set(indexes[l], {
                    tag,
                    filters: [filter || null]
                });
            }
        }
    }

    const lookupIndexes = Array.from(lookupOwners.keys()).sort((a, b) => a - b);
    for (let l = 0; l < lookupIndexes.length; l++) {
        const lookupTable = this.query.getLookupByIndex(lookupIndexes[l]);
        if (!lookupTable) continue;
        const { tag, filters } = lookupOwners.get(lookupIndexes[l]);
        // A lookup shared by several features acts wherever any of them applies.
        const isEligible =
            filters.indexOf(null) !== -1
                ? null
                : (token) => filters.some((filter) => filter(token));
        applyLookup(this.query, lookupTable, tag, tokens, isEligible);
    }
}

export default applyGsubFeatures;
