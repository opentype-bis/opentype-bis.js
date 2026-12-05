/**
 * Infer bidirectional properties for a given text and apply
 * the corresponding layout rules.
 */

import Tokenizer from './tokenizer.mjs';
import FeatureQuery from './features/featureQuery.mjs';
import applyGsubFeatures from './features/applyGsubFeatures.mjs';
import arabicWordCheck from './features/arab/contextCheck/arabicWord.mjs';
import arabicSentenceCheck from './features/arab/contextCheck/arabicSentence.mjs';
import arabicPresentationForms from './features/arab/arabicPresentationForms.mjs';
import ccmpReplacementCheck from './features/ccmp/contextCheck/ccmpReplacement.mjs';
import latinWordCheck from './features/latn/contextCheck/latinWord.mjs';
import thaiWordCheck from './features/thai/contextCheck/thaiWord.mjs';
import unicodeVariationSequenceCheck from './features/unicode/contextCheck/variationSequenceCheck.mjs';
import unicodeVariationSequences from './features/unicode/variationSequences.mjs';
import { isDecimalDigitChar, isFractionSlashChar } from './char.mjs';

/** @typedef {import('./variation.mjs').Coords} Coords */
/** @typedef {import('./font.mjs').Font} Font */

// Fraction features are positional: within a fraction, numr applies to the
// numerator digits, dnom to the denominator digits and frac to the whole run.
const FRACTION_TAGS = ['frac', 'numr', 'dnom'];

/**
 * Find the fractions in a run of tokens: for each fraction slash, the digits
 * immediately before it are the numerator and the digits immediately after it
 * are the denominator. A lone slash with no surrounding digits is not a fraction.
 * @param {Array} tokens
 * @returns {{numerator: Set, denominator: Set, whole: Set}} the tokens in each part
 */
function findFractions(tokens) {
    const numerator = new Set();
    const denominator = new Set();
    const whole = new Set();
    for (let slash = 0; slash < tokens.length; slash++) {
        if (!isFractionSlashChar(tokens[slash].char)) continue;
        let start = slash;
        while (start > 0 && isDecimalDigitChar(tokens[start - 1].char)) start--;
        let end = slash + 1;
        while (end < tokens.length && isDecimalDigitChar(tokens[end].char))
            end++;
        if (start === slash && end === slash + 1) continue;
        for (let i = start; i < slash; i++) numerator.add(tokens[i]);
        for (let i = slash + 1; i < end; i++) denominator.add(tokens[i]);
        for (let i = start; i < end; i++) whole.add(tokens[i]);
    }
    return { numerator, denominator, whole };
}

/**
 * @typedef Feature
 * @property {string[]} tags - The feature tag, e.g. 'liga', 'ccmp', etc.
 * @property {string} script - The script tag, e.g. 'latn', 'arab', etc.
 * @property {function} [filter] - Optional filter function to determine if the feature should be applied to a token.
 */

class Bidi {
    featuresTags = {};

    /**
     * Create Bidi. features
     * @param {string=} baseDir text base direction. value either 'ltr' or 'rtl'
     */
    constructor(baseDir) {
        this.baseDir = baseDir || 'ltr';
        this.tokenizer = new Tokenizer();
    }

    /**
     * Sets Bidi text
     * @param {string} text a text input
     */
    setText(text) {
        this.text = text;
    }

    /**
     * Store essential context checks:
     * arabic word check for applying gsub features
     * arabic sentence check for adjusting arabic layout
     */
    contextChecks = {
        ccmpReplacementCheck,
        latinWordCheck,
        arabicWordCheck,
        arabicSentenceCheck,
        thaiWordCheck,
        unicodeVariationSequenceCheck
    };

    /**
     * Register arabic word check
     */
    registerContextChecker(checkId) {
        const check = this.contextChecks[`${checkId}Check`];
        return this.tokenizer.registerContextChecker(
            checkId,
            check.startCheck,
            check.endCheck
        );
    }

    /**
     * Perform pre tokenization procedure then
     * tokenize text input
     */
    tokenizeText() {
        this.registerContextChecker('ccmpReplacement');
        this.registerContextChecker('latinWord');
        this.registerContextChecker('arabicWord');
        this.registerContextChecker('arabicSentence');
        this.registerContextChecker('thaiWord');
        this.registerContextChecker('unicodeVariationSequence');
        return this.tokenizer.tokenize(this.text);
    }

    /**
     * Reverse arabic sentence layout
     * TODO: check base dir before applying adjustments - priority low
     */
    reverseArabicSentences() {
        const ranges = this.tokenizer.getContextRanges('arabicSentence');
        for (let i = 0; i < ranges.length; i++) {
            const range = ranges[i];
            let rangeTokens = this.tokenizer.getRangeTokens(range);
            this.tokenizer.replaceRange(
                range.startIndex,
                range.endOffset,
                rangeTokens.reverse()
            );
        }
    }

    /**
     * Register supported features tags
     * @param {string} script script tag
     * @param {Array<string>} tags features tags list
     */
    registerFeatures(script, tags) {
        const supportedTags = tags.filter((tag) =>
            this.query.supports({ script, tag })
        );
        if (!Object.prototype.hasOwnProperty.call(this.featuresTags, script)) {
            this.featuresTags[script] = supportedTags;
        } else {
            this.featuresTags[script] =
                this.featuresTags[script].concat(supportedTags);
        }
    }

    /**
     * Apply GSUB features
     * @param {Font} font opentype font instance
     * @param {Feature[]} features
     * @param {Coords} variation
     */
    applyFeatures(font, features, variation) {
        if (!font)
            throw new Error('No valid font was provided to apply features');
        if (!this.query) this.query = new FeatureQuery(font);
        for (let f = 0; f < features.length; f++) {
            const feature = features[f];
            if (!this.query.supports({ script: feature.script })) continue;
            this.registerFeatures(feature.script, feature.tags);
        }
        if (font.tables.fvar) {
            // Set the normalized variation coords in the feature
            // query processor to handle feature variations (gsub lookups that
            // vary by coordinate, e.g., wght).
            const normalizedCoords = font.variation.process.getNormalizedCoords(
                variation ?? {}
            );
            this.query.setVariation(normalizedCoords);
        }
    }

    /**
     * Register a state modifier
     * @param {string} modifierId state modifier id
     * @param {function} condition a predicate function that returns true or false
     * @param {function} modifier a modifier function to set token state
     */
    registerModifier(modifierId, condition, modifier) {
        this.tokenizer.registerModifier(modifierId, condition, modifier);
    }

    /**
     * Check if 'glyphIndex' is registered
     */
    checkGlyphIndexStatus() {
        if (this.tokenizer.registeredModifiers.indexOf('glyphIndex') === -1) {
            throw new Error(
                'glyphIndex modifier is required to apply ' +
                    'arabic presentation features.'
            );
        }
    }

    /**
     * Apply arabic presentation forms features
     */
    applyArabicPresentationForms() {
        const script = 'arab';
        if (!Object.prototype.hasOwnProperty.call(this.featuresTags, script))
            return;
        this.checkGlyphIndexStatus();
        const ranges = this.tokenizer.getContextRanges('arabicWord');
        for (let i = 0; i < ranges.length; i++) {
            const range = ranges[i];
            arabicPresentationForms(this, range);
        }
    }

    /**
     * Apply rvrn replacement
     */
    applyRequiredVariationReplacement() {
        this.checkGlyphIndexStatus();
        applyGsubFeatures(
            this.query,
            this.query.font.substitution.getDefaultScriptName() ?? 'DFLT',
            [{ tag: 'rvrn' }],
            this.tokenizer.tokens
        );
    }

    /**
     * Apply ccmp replacement
     */
    applyCcmpReplacement() {
        this.checkGlyphIndexStatus();
        const ranges = this.tokenizer.getContextRanges('ccmpReplacement');
        for (let i = 0; i < ranges.length; i++) {
            const tokens = this.tokenizer.getRangeTokens(ranges[i]);
            applyGsubFeatures(this.query, 'DFLT', [{ tag: 'ccmp' }], tokens);
        }
    }

    /**
     * Apply required arabic ligatures
     */
    applyArabicRequireLigatures() {
        if (!this.hasFeatureEnabled('arab', 'rlig')) return;
        this.checkGlyphIndexStatus();
        const ranges = this.tokenizer.getContextRanges('arabicWord');
        for (let i = 0; i < ranges.length; i++) {
            const tokens = this.tokenizer.getRangeTokens(ranges[i]);
            applyGsubFeatures(this.query, 'arab', [{ tag: 'rlig' }], tokens);
        }
    }

    /**
     * The fraction features for a Latin run, with their positional filters.
     *
     * Fraction shaping is gated behind the caller enabling 'frac'. Once enabled,
     * numr/dnom are applied inside each fraction whenever the font supports them,
     * without the caller enabling them separately. A numr or dnom feature the
     * caller enabled explicitly also applies to the digits outside any fraction.
     * @param {Array} tokens a Latin run
     * @returns {Array<{tag: string, filter?: function}>}
     */
    getFractionFeatures(tokens) {
        const script = 'latn';
        const numrEnabled = this.hasFeatureEnabled(script, 'numr');
        const dnomEnabled = this.hasFeatureEnabled(script, 'dnom');
        if (!this.hasFeatureEnabled(script, 'frac')) {
            const features = [];
            if (numrEnabled) features.push({ tag: 'numr' });
            if (dnomEnabled) features.push({ tag: 'dnom' });
            return features;
        }
        const { numerator, denominator, whole } = findFractions(tokens);
        return [
            { tag: 'frac', filter: (token) => whole.has(token) },
            {
                tag: 'numr',
                filter: (token) =>
                    numerator.has(token) || (numrEnabled && !whole.has(token))
            },
            {
                tag: 'dnom',
                filter: (token) =>
                    denominator.has(token) || (dnomEnabled && !whole.has(token))
            }
        ];
    }

    /**
     * Apply every enabled Latin feature to each Latin run.
     *
     * All the features are one stage: their lookups are merged and applied in
     * LookupList order, as the OpenType processing model specifies. A Latin run
     * includes the Common and Inherited characters (digits, punctuation, spaces,
     * marks) that belong to it, so contextual rules see across word boundaries.
     */
    applyLatinFeatures() {
        const script = 'latn';
        const tags = (this.featuresTags[script] || []).filter(
            (tag) => FRACTION_TAGS.indexOf(tag) === -1
        );
        const usesFractions = FRACTION_TAGS.some((tag) =>
            this.hasFeatureEnabled(script, tag)
        );
        if (!tags.length && !usesFractions) return;
        this.checkGlyphIndexStatus();
        const ranges = this.tokenizer.getContextRanges('latinWord');
        for (let i = 0; i < ranges.length; i++) {
            const tokens = this.tokenizer.getRangeTokens(ranges[i]);
            const features = tags
                .map((tag) => ({ tag }))
                .concat(this.getFractionFeatures(tokens));
            applyGsubFeatures(this.query, script, features, tokens);
        }
    }

    applyUnicodeVariationSequences() {
        const ranges = this.tokenizer.getContextRanges(
            'unicodeVariationSequence'
        );
        for (let i = 0; i < ranges.length; i++) {
            const range = ranges[i];
            unicodeVariationSequences(this.query.font, this.tokenizer, range);
        }
    }

    /**
     * Apply available thai features
     */
    applyThaiFeatures() {
        const script = 'thai';
        const features = (this.featuresTags[script] || []).map((tag) => ({
            tag
        }));
        if (!features.length) return;
        this.checkGlyphIndexStatus();
        const ranges = this.tokenizer.getContextRanges('thaiWord');
        for (let i = 0; i < ranges.length; i++) {
            const tokens = this.tokenizer.getRangeTokens(ranges[i]);
            applyGsubFeatures(this.query, script, features, tokens);
        }
    }

    /**
     * Check if a context is registered
     * @param {string} contextId context id
     */
    checkContextReady(contextId) {
        return !!this.tokenizer.getContext(contextId);
    }

    /**
     * Apply features to registered contexts
     *
     * - A Glyph Composition (ccmp) feature should be always applied
     * https://learn.microsoft.com/en-us/typography/opentype/spec/features_ae#tag-ccmp
     */
    applyFeaturesToContexts() {
        this.applyRequiredVariationReplacement();
        if (this.checkContextReady('ccmpReplacement')) {
            this.applyCcmpReplacement();
        }
        if (this.checkContextReady('arabicWord')) {
            this.applyArabicPresentationForms();
            this.applyArabicRequireLigatures();
        }
        if (this.checkContextReady('latinWord')) {
            this.applyLatinFeatures();
        }
        if (this.checkContextReady('arabicSentence')) {
            this.reverseArabicSentences();
        }
        if (this.checkContextReady('thaiWord')) {
            this.applyThaiFeatures();
        }
        if (this.checkContextReady('unicodeVariationSequence')) {
            this.applyUnicodeVariationSequences();
        }
    }

    /**
     * Check whatever feature is successfully enabled for a script
     * @param {string} script
     * @param {string} tag feature name
     * @returns {boolean}
     */
    hasFeatureEnabled(script, tag) {
        return (this.featuresTags[script] || []).indexOf(tag) !== -1;
    }

    /**
     * process text input
     * @param {string} text an input text
     */
    processText(text) {
        if (!this.text || this.text !== text) {
            this.setText(text);
            this.tokenizeText();
            this.applyFeaturesToContexts();
        }
    }

    /**
     * Process a string of text to identify and adjust
     * bidirectional text entities.
     * @param {string} text input text
     */
    getBidiText(text) {
        this.processText(text);
        return this.tokenizer.getText();
    }

    /**
     * Get the current state index of each token
     * @param {string} text an input text
     */
    getTextGlyphs(text) {
        this.processText(text);
        let indexes = [];
        for (let i = 0; i < this.tokenizer.tokens.length; i++) {
            const token = this.tokenizer.tokens[i];
            if (token.state.deleted) continue;
            const index = token.activeState.value;
            if (Array.isArray(index)) {
                for (const g of index) indexes.push(g);
            } else {
                indexes.push(index);
            }
        }
        return indexes;
    }
}

export default Bidi;
