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

/**
 * Create Bidi. features
 * @param {string} baseDir text base direction. value either 'ltr' or 'rtl'
 */
function Bidi(baseDir) {
    this.baseDir = baseDir || 'ltr';
    this.tokenizer = new Tokenizer();
    this.featuresTags = {};
}

/**
 * Sets Bidi text
 * @param {string} text a text input
 */
Bidi.prototype.setText = function (text) {
    this.text = text;
};

/**
 * Store essential context checks:
 * arabic word check for applying gsub features
 * arabic sentence check for adjusting arabic layout
 */
Bidi.prototype.contextChecks = {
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
function registerContextChecker(checkId) {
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
function tokenizeText() {
    registerContextChecker.call(this, 'ccmpReplacement');
    registerContextChecker.call(this, 'latinWord');
    registerContextChecker.call(this, 'arabicWord');
    registerContextChecker.call(this, 'arabicSentence');
    registerContextChecker.call(this, 'thaiWord');
    registerContextChecker.call(this, 'unicodeVariationSequence');
    return this.tokenizer.tokenize(this.text);
}

/**
 * Reverse arabic sentence layout
 * TODO: check base dir before applying adjustments - priority low
 */
function reverseArabicSentences() {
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
 * @param {Array} tags features tags list
 */
Bidi.prototype.registerFeatures = function (script, tags) {
    const supportedTags = tags.filter((tag) =>
        this.query.supports({ script, tag })
    );
    if (!Object.prototype.hasOwnProperty.call(this.featuresTags, script)) {
        this.featuresTags[script] = supportedTags;
    } else {
        this.featuresTags[script] =
            this.featuresTags[script].concat(supportedTags);
    }
};

/**
 * Apply GSUB features
 * @param {Font} font opentype font instance
 * @param {object} features
 */
Bidi.prototype.applyFeatures = function (font, features) {
    if (!font) throw new Error('No valid font was provided to apply features');
    if (!this.query) this.query = new FeatureQuery(font);
    for (let f = 0; f < features.length; f++) {
        const feature = features[f];
        if (!this.query.supports({ script: feature.script })) continue;
        this.registerFeatures(feature.script, feature.tags);
    }
};

/**
 * Register a state modifier
 * @param {string} modifierId state modifier id
 * @param {function} condition a predicate function that returns true or false
 * @param {function} modifier a modifier function to set token state
 */
Bidi.prototype.registerModifier = function (modifierId, condition, modifier) {
    this.tokenizer.registerModifier(modifierId, condition, modifier);
};

/**
 * Check if 'glyphIndex' is registered
 */
function checkGlyphIndexStatus() {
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
function applyArabicPresentationForms() {
    const script = 'arab';
    if (!Object.prototype.hasOwnProperty.call(this.featuresTags, script))
        return;
    checkGlyphIndexStatus.call(this);
    const ranges = this.tokenizer.getContextRanges('arabicWord');
    for (let i = 0; i < ranges.length; i++) {
        const range = ranges[i];
        arabicPresentationForms.call(this, range);
    }
}

/**
 * Apply ccmp replacement
 */
function applyCcmpReplacement() {
    checkGlyphIndexStatus.call(this);
    const ranges = this.tokenizer.getContextRanges('ccmpReplacement');
    for (let i = 0; i < ranges.length; i++) {
        const tokens = this.tokenizer.getRangeTokens(ranges[i]);
        applyGsubFeatures.call(this, 'DFLT', [{ tag: 'ccmp' }], tokens);
    }
}

/**
 * Apply required arabic ligatures
 */
function applyArabicRequireLigatures() {
    if (!this.hasFeatureEnabled('arab', 'rlig')) return;
    checkGlyphIndexStatus.call(this);
    const ranges = this.tokenizer.getContextRanges('arabicWord');
    for (let i = 0; i < ranges.length; i++) {
        const tokens = this.tokenizer.getRangeTokens(ranges[i]);
        applyGsubFeatures.call(this, 'arab', [{ tag: 'rlig' }], tokens);
    }
}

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
 * The fraction features for a Latin run, with their positional filters.
 *
 * Fraction shaping is gated behind the caller enabling 'frac'. Once enabled,
 * numr/dnom are applied inside each fraction whenever the font supports them,
 * without the caller enabling them separately. A numr or dnom feature the
 * caller enabled explicitly also applies to the digits outside any fraction.
 * @param {Array} tokens a Latin run
 * @returns {Array<{tag: string, filter?: function}>}
 */
function getFractionFeatures(tokens) {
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
function applyLatinFeatures() {
    const script = 'latn';
    const tags = (this.featuresTags[script] || []).filter(
        (tag) => FRACTION_TAGS.indexOf(tag) === -1
    );
    const usesFractions = FRACTION_TAGS.some((tag) =>
        this.hasFeatureEnabled(script, tag)
    );
    if (!tags.length && !usesFractions) return;
    checkGlyphIndexStatus.call(this);
    const ranges = this.tokenizer.getContextRanges('latinWord');
    for (let i = 0; i < ranges.length; i++) {
        const tokens = this.tokenizer.getRangeTokens(ranges[i]);
        const features = tags
            .map((tag) => ({ tag }))
            .concat(getFractionFeatures.call(this, tokens));
        applyGsubFeatures.call(this, script, features, tokens);
    }
}

function applyUnicodeVariationSequences() {
    const ranges = this.tokenizer.getContextRanges('unicodeVariationSequence');
    for (let i = 0; i < ranges.length; i++) {
        const range = ranges[i];
        unicodeVariationSequences.call(this, range);
    }
}

/**
 * Apply available thai features
 */
function applyThaiFeatures() {
    const script = 'thai';
    const features = (this.featuresTags[script] || []).map((tag) => ({ tag }));
    if (!features.length) return;
    checkGlyphIndexStatus.call(this);
    const ranges = this.tokenizer.getContextRanges('thaiWord');
    for (let i = 0; i < ranges.length; i++) {
        const tokens = this.tokenizer.getRangeTokens(ranges[i]);
        applyGsubFeatures.call(this, script, features, tokens);
    }
}

/**
 * Check if a context is registered
 * @param {string} contextId context id
 */
Bidi.prototype.checkContextReady = function (contextId) {
    return !!this.tokenizer.getContext(contextId);
};

/**
 * Apply features to registered contexts
 *
 * - A Glyph Composition (ccmp) feature should be always applied
 * https://learn.microsoft.com/en-us/typography/opentype/spec/features_ae#tag-ccmp
 */
Bidi.prototype.applyFeaturesToContexts = function () {
    if (this.checkContextReady('ccmpReplacement')) {
        applyCcmpReplacement.call(this);
    }
    if (this.checkContextReady('arabicWord')) {
        applyArabicPresentationForms.call(this);
        applyArabicRequireLigatures.call(this);
    }
    if (this.checkContextReady('latinWord')) {
        applyLatinFeatures.call(this);
    }
    if (this.checkContextReady('arabicSentence')) {
        reverseArabicSentences.call(this);
    }
    if (this.checkContextReady('thaiWord')) {
        applyThaiFeatures.call(this);
    }
    if (this.checkContextReady('unicodeVariationSequence')) {
        applyUnicodeVariationSequences.call(this);
    }
};

/**
 * Check whatever feature is successfully enabled for a script
 * @param {string} script
 * @param {string} tag feature name
 * @returns {boolean}
 */
Bidi.prototype.hasFeatureEnabled = function (script, tag) {
    return (this.featuresTags[script] || []).indexOf(tag) !== -1;
};

/**
 * process text input
 * @param {string} text an input text
 */
Bidi.prototype.processText = function (text) {
    if (!this.text || this.text !== text) {
        this.setText(text);
        tokenizeText.call(this);
        this.applyFeaturesToContexts();
    }
};

/**
 * Process a string of text to identify and adjust
 * bidirectional text entities.
 * @param {string} text input text
 */
Bidi.prototype.getBidiText = function (text) {
    this.processText(text);
    return this.tokenizer.getText();
};

/**
 * Get the current state index of each token
 * @param {text} text an input text
 */
Bidi.prototype.getTextGlyphs = function (text) {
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
};

export default Bidi;
