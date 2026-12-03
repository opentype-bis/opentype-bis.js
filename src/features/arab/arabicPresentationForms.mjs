/**
 * Apply Arabic presentation forms to a range of tokens
 */

import { ContextParams } from '../../tokenizer.mjs';
import { isIsolatedArabicChar, isTashkeelArabicChar } from '../../char.mjs';
import applyGsubFeatures from '../applyGsubFeatures.mjs';

/**
 * Joining-form features, in the order the OpenType Arabic shaping model
 * applies them. Each one is a separate stage.
 */
const FORM_TAGS = ['isol', 'fina', 'medi', 'init'];

/**
 * Joining form by connection bits: bit 1 = joins the previous char,
 * bit 2 = joins the next char.
 */
const FORM_BY_CONNECTION = ['isol', 'fina', 'init', 'medi'];

/**
 * Check if a char can be connected to it's preceding char
 * @param {ContextParams} charContextParams context params of a char
 */
function willConnectPrev(charContextParams) {
    let backtrack = [].concat(charContextParams.backtrack);
    for (let i = backtrack.length - 1; i >= 0; i--) {
        const prevChar = backtrack[i];
        const isolated = isIsolatedArabicChar(prevChar);
        const tashkeel = isTashkeelArabicChar(prevChar);
        if (!isolated && !tashkeel) return true;
        if (isolated) return false;
    }
    return false;
}

/**
 * Check if a char can be connected to it's proceeding char
 * @param {ContextParams} charContextParams context params of a char
 */
function willConnectNext(charContextParams) {
    if (isIsolatedArabicChar(charContextParams.current)) return false;
    for (let i = 0; i < charContextParams.lookahead.length; i++) {
        const nextChar = charContextParams.lookahead[i];
        const tashkeel = isTashkeelArabicChar(nextChar);
        if (!tashkeel) return true;
    }
    return false;
}

/**
 * Determine the joining form feature tag for each token of an Arabic word.
 * Tashkeel (diacritics) are transparent and get no form.
 * @param {Array} tokens
 * @returns {Map<object, string>} token -> 'isol' | 'fina' | 'medi' | 'init'
 */
function getJoiningForms(tokens) {
    const forms = new Map();
    const charContextParams = new ContextParams(
        tokens.map((token) => token.char),
        0
    );
    for (let i = 0; i < tokens.length; i++) {
        if (isTashkeelArabicChar(tokens[i].char)) continue;
        charContextParams.setCurrentIndex(i);
        let connect = 0;
        if (willConnectPrev(charContextParams)) connect |= 1;
        if (willConnectNext(charContextParams)) connect |= 2;
        forms.set(tokens[i], FORM_BY_CONNECTION[connect]);
    }
    return forms;
}

/**
 * Apply arabic presentation forms to a list of tokens
 * @param {ContextRange} range a range of tokens
 */
function arabicPresentationForms(bidi, range) {
    const script = 'arab';
    const tokens = bidi.tokenizer.getRangeTokens(range);
    const forms = getJoiningForms(tokens);
    for (let f = 0; f < FORM_TAGS.length; f++) {
        const tag = FORM_TAGS[f];
        if (!bidi.hasFeatureEnabled(script, tag)) continue;
        applyGsubFeatures(
            bidi.query,
            script,
            [{ tag, filter: (token) => forms.get(token) === tag }],
            tokens
        );
    }
}

export default arabicPresentationForms;
export { arabicPresentationForms };
