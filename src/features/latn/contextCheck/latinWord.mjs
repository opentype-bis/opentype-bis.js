/**
 * Latin word context checkers
 */

import { isScriptNeutral, isLatinChar } from '../../../char.mjs';

function latinWordStartCheck(contextParams) {
    const char = contextParams.current;
    const prevChar = contextParams.get(-1);
    if (isLatinChar(char)) {
        // ? latin first char, or latin char preceded with a non latin char
        return prevChar === null || !isLatinChar(prevChar);
    }
    // ? neutral chars at the very start of the text have no preceding script
    // to inherit, so they belong to the run of the first strong char after
    // them (or to a latin run if the whole text is neutral, e.g. "1/2").
    if (prevChar === null && isScriptNeutral(char)) {
        const firstStrong = contextParams.lookahead.find(
            (c) => !isScriptNeutral(c)
        );
        return firstStrong === undefined || isLatinChar(firstStrong);
    }
    return false;
}

function latinWordEndCheck(contextParams) {
    const nextChar = contextParams.get(1);
    return (
        // ? last latin char
        nextChar === null ||
        // ? next char is not latin, or a common char, or an inherited char
        (!isLatinChar(nextChar) && !isScriptNeutral(nextChar))
    );
}

export default {
    startCheck: latinWordStartCheck,
    endCheck: latinWordEndCheck
};
