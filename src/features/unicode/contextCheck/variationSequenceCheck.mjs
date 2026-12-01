/**
 * Unicode Variation Sequence context checkers
 */

function isVariationSequenceSelector(char) {
    if (char === null) return false;
    const charCode = char.codePointAt(0);
    return (
        // Mongolian Variation Selectors
        (charCode >= 0x180b && charCode <= 0x180d) ||
        // Generic Variation Selectors
        (charCode >= 0xfe00 && charCode <= 0xfe0f) ||
        // Ideographic Variation Sequences
        (charCode >= 0xe0100 && charCode <= 0xe01ef)
    );
}

function unicodeVariationSequenceStartCheck(contextParams) {
    const char = contextParams.current;
    const nextChar = contextParams.get(1);
    return (
        (nextChar === null && isVariationSequenceSelector(char)) ||
        isVariationSequenceSelector(nextChar)
    );
}

function unicodeVariationSequenceEndCheck(contextParams) {
    const nextChar = contextParams.get(1);
    return nextChar === null || !isVariationSequenceSelector(nextChar);
}

export default {
    startCheck: unicodeVariationSequenceStartCheck,
    endCheck: unicodeVariationSequenceEndCheck
};
