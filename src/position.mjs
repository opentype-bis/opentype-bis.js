// The Position object provides utility methods to manipulate
// the GPOS position table.

import Layout from './layout.mjs';

/** @typedef {import('./font.mjs').Font} Font */

// Value record adjustments and the Device/VariationIndex field for each one.
const VALUE_RECORD_FIELDS = [
    ['xPlacement', 'xPlaDevice'],
    ['yPlacement', 'yPlaDevice'],
    ['xAdvance', 'xAdvDevice'],
    ['yAdvance', 'yAdvDevice']
];

class Position extends Layout {
    /**
     * @param {Font} font
     */
    constructor(font) {
        super(font, 'gpos');
    }

    /**
     * Init some data for faster and easier access later.
     */
    init() {
        const script = this.getDefaultScriptName();
        this.defaultKerningTables = this.getKerningTables(script);
    }

    /**
     * Find a glyph pair in a list of lookup tables of type 2 and retrieve the position adjustment
     * to apply, or undefined if there are no matches.
     *
     * @param {Array<object>} kerningLookups
     * @param {number} leftIndex - left glyph index
     * @param {number} rightIndex - right glyph index
     * @param {Object=} coords - variation coordinates (e.g. { wght: 700 }) used to apply
     *     VariationIndex deltas; defaults to the font's current variation
     * @returns {{xPlacement?: number, yPlacement?: number, xAdvance?: number, yAdvance?: number}|undefined}
     */
    getKerningValue(kerningLookups, leftIndex, rightIndex, coords) {
        for (let i = 0; i < kerningLookups.length; i++) {
            const subtables = kerningLookups[i].subtables;
            for (let j = 0; j < subtables.length; j++) {
                const subtable = subtables[j];
                const covIndex = this.getCoverageIndex(
                    subtable.coverage,
                    leftIndex
                );
                if (covIndex < 0) continue;
                switch (subtable.posFormat) {
                    case 1: {
                        // Search Pair Adjustment Positioning Format 1
                        let pairSet = subtable.pairSets[covIndex];
                        for (let k = 0; k < pairSet.length; k++) {
                            let pair = pairSet[k];
                            if (pair.secondGlyph === rightIndex) {
                                return this.resolveValueRecord(
                                    pair.value1,
                                    coords
                                );
                            }
                        }
                        break; // left glyph found, not right glyph - try next subtable
                    }
                    case 2: {
                        // Search Pair Adjustment Positioning Format 2
                        const class1 = this.getGlyphClass(
                            subtable.classDef1,
                            leftIndex
                        );
                        const class2 = this.getGlyphClass(
                            subtable.classDef2,
                            rightIndex
                        );
                        const pair = subtable.classRecords[class1][class2];
                        return this.resolveValueRecord(pair.value1, coords);
                    }
                }
            }
        }
        return;
    }

    /**
     * List all kerning lookup tables.
     *
     * @param {string} [script='DFLT'] - use font.position.getDefaultScriptName() for a better default value
     * @param {string} [language='dflt']
     * @return {object[]} The list of kerning lookup tables (may be empty), or undefined if there is no GPOS table (and we should use the kern table)
     */
    getKerningTables(script, language) {
        if (this.font.tables.gpos) {
            return this.getLookupTables(script, language, 'kern', 2);
        }
    }

    /**
     * Get the delta from GDEF's ItemVariationStore for a VariationIndex table, at
     * the given variation coordinates. Returns 0 if there is no table, if it is a
     * Device table (hinting, which we don't apply), or if the font has no
     * variation axes or no store.
     * This is used to allow kerning to vary with axis variations like weight.
     *
     * @param {{deltaFormat: number, outer?: number, inner?: number}|undefined} device - Parsed Device or VariationIndex table
     * @param {Object=} coords - variation coordinates; defaults to the font's current variation
     * @returns {number} Delta in font units (not rounded)
     */
    getVariationDelta(device, coords) {
        if (!device || device.deltaFormat !== 0x8000) return 0;
        const { fvar, gdef } = this.font.tables;
        const store = gdef && gdef.itemVariationStore;
        if (!fvar || !store) return 0;
        return this.font.variation.process.getDelta(
            store,
            device.outer,
            device.inner,
            coords || this.font.variation.get()
        );
    }

    /**
     * Resolve anchor X/Y coordinates, applying variation deltas when the font is variable and
     * the anchor uses VariationIndex (GPOS Anchor format 3). Per GPOS spec, variable fonts use
     * ItemVariationStore in GDEF for anchor adjustment; deltas are added to the default coordinates.
     *
     * Anchor table: GPOS "Anchor table" / AnchorFormat1 — xCoordinate then yCoordinate (int16, design units).
     * https://learn.microsoft.com/en-us/typography/opentype/spec/gpos#anchor-table
     *
     * @param {object} anchor - Parsed anchor (format 1, 2, or 3) or null
     * @param {Object=} coords - variation coordinates; defaults to the font's current variation
     * @returns {{ x: number, y: number } | null} Resolved coordinates in font units, or null if anchor is null
     */
    resolveAnchorCoordinates(anchor, coords) {
        if (!anchor) return null;
        return {
            x:
                anchor.xCoordinate +
                this.getVariationDelta(anchor.xDevice, coords),
            y:
                anchor.yCoordinate +
                this.getVariationDelta(anchor.yDevice, coords)
        };
    }

    /**
     * Resolve a parsed GPOS ValueRecord at the given variation coordinates: each
     * adjustment gets the delta from its VariationIndex, if it has one.
     * Deltas are rounded to whole font units, as for MVAR metrics.
     * A VariationIndex without its base value (e.g. xAdvDevice without xAdvance)
     * adjusts a base of 0.
     * https://learn.microsoft.com/en-us/typography/opentype/spec/gpos#value-record
     *
     * @param {object|undefined} value - Parsed value record
     * @param {Object=} coords - variation coordinates; defaults to the font's current variation
     * @returns {{xPlacement?: number, yPlacement?: number, xAdvance?: number, yAdvance?: number}|undefined}
     */
    resolveValueRecord(value, coords) {
        if (!value) return undefined;
        const resolved = {};
        for (const [field, deviceField] of VALUE_RECORD_FIELDS) {
            const base = value[field];
            const device = value[deviceField];
            if (base === undefined && !device) continue;
            resolved[field] =
                (base || 0) +
                Math.round(this.getVariationDelta(device, coords));
        }
        return resolved;
    }

    /**
     * List Mark-to-Base positioning lookup tables (GPOS Lookup type 4) for the 'mark' feature.
     * Used to position combining marks relative to base glyphs via anchor points.
     * Also includes type-4 lookups from the script's required feature (required feature often holds 'mark').
     *
     * @param {string} [script='DFLT']
     * @param {string} [language='dflt']
     * @return {Array<{ lookup: object, featureTag: string }>} Lookup tables with type 4 subtables (and their feature tag), or empty array
     */
    getMarkToBaseTables(script, language) {
        if (!this.font.tables.gpos) {
            return [];
        }
        const table = this.font.tables.gpos;
        const allLookups = table.lookups || [];
        const allFeatures = table.features || [];
        const seen = new Set();
        const result = [];
        const tryLangSys = (scr, lang) => {
            const langSys = this.getLangSysTable(scr, lang);
            if (!langSys) return;
            const featIndexes = langSys.featureIndexes || [];
            const reqFeatureIndex = langSys.reqFeatureIndex;
            const indices =
                reqFeatureIndex !== undefined &&
                reqFeatureIndex !== 0xffff &&
                reqFeatureIndex < allFeatures.length
                    ? [reqFeatureIndex].concat(
                          featIndexes.filter((i) => i !== reqFeatureIndex)
                      )
                    : featIndexes;
            for (let f = 0; f < indices.length; f++) {
                const featureRecord = allFeatures[indices[f]];
                if (!featureRecord || !featureRecord.feature) continue;
                const tag = featureRecord.tag;
                const lookupListIndexes =
                    featureRecord.feature.lookupListIndexes || [];
                for (let i = 0; i < lookupListIndexes.length; i++) {
                    const lookup = allLookups[lookupListIndexes[i]];
                    if (!lookup) continue;
                    // Type 9 (Extension Positioning) returns inner subtables transparently via parseLookup9,
                    // so its lookup.subtables already contain the wrapped type's data (e.g. mark-to-base).
                    if (lookup.lookupType !== 4 && lookup.lookupType !== 9)
                        continue;
                    if (!seen.has(lookup)) {
                        seen.add(lookup);
                        result.push({ lookup, featureTag: tag });
                    }
                }
            }
        };
        tryLangSys(script || this.getDefaultScriptName(), language);
        if (script !== 'DFLT') tryLangSys('DFLT', 'dflt');
        if (script !== 'latn') tryLangSys('latn', 'dflt');
        return result;
    }

    /**
     * Get the positioning offset for a mark glyph relative to a base glyph from MarkToBase (GPOS type 4) subtables.
     * The returned offset should be added to the mark's default position (pen after base advance) so that
     * the mark's anchor aligns with the base's anchor. Values are in font units.
     *
     * Known limitations (TODOs):
     * - GSUB 'ccmp'/'mark' features should run before GPOS to ensure the correct base/mark glyphs are present.
     * - GPOS Lookup Type 5 (Mark-to-Ligature) is not implemented; ligature bases fall back to heuristic placement.
     * - GPOS Lookup Type 6 (Mark-to-Mark) is not implemented; stacked marks (e.g. base + mark1 + mark2) only
     *   position the first mark via GPOS — subsequent marks use the heuristic.
     * - GDEF Mark Attachment Class Definition filtering is not applied; we match by anchor coverage only.
     *
     * @param {number} markGlyphIndex - Glyph ID of the combining mark
     * @param {number} baseGlyphIndex - Glyph ID of the base glyph (the preceding glyph)
     * @param {number} baseAdvanceWidth - Advance width of the base glyph (font units)
     * @param {string} [script='DFLT']
     * @param {string} [language='dflt']
     * @param {Object=} coords - variation coordinates for anchor deltas; defaults to the font's current variation
     * @returns {{ xOffset: number, yOffset: number } | undefined} Offset in font units, or undefined if no positioning defined
     */
    getMarkToBaseOffset(
        markGlyphIndex,
        baseGlyphIndex,
        baseAdvanceWidth,
        script,
        language,
        coords
    ) {
        const entries = this.getMarkToBaseTables(script, language);
        for (let i = 0; i < entries.length; i++) {
            const lookup = entries[i].lookup;
            if (lookup.error) continue;
            const subtables = lookup.subtables || [];
            for (let j = 0; j < subtables.length; j++) {
                const sub =
                    subtables[j].extension !== undefined
                        ? subtables[j].extension
                        : subtables[j];
                if (sub.error) continue;
                if (sub.posFormat !== 1) continue;
                const markCov = sub.markCoverage;
                const baseCov = sub.baseCoverage;
                if (!markCov || !baseCov) continue;
                const markIndex = this.getCoverageIndex(
                    markCov,
                    markGlyphIndex
                );
                const baseIndex = this.getCoverageIndex(
                    baseCov,
                    baseGlyphIndex
                );
                if (markIndex < 0 || baseIndex < 0) continue;
                const markRecord = sub.markArray && sub.markArray[markIndex];
                const baseAnchors = sub.baseArray && sub.baseArray[baseIndex];
                if (!markRecord || !markRecord.anchor || !baseAnchors) continue;
                const markClass = markRecord.markClass;
                const baseAnchor = baseAnchors[markClass];
                if (!baseAnchor) continue;
                const markCoord = this.resolveAnchorCoordinates(
                    markRecord.anchor,
                    coords
                );
                const baseCoord = this.resolveAnchorCoordinates(
                    baseAnchor,
                    coords
                );
                // GPOS Lookup Type 4: "positioning the mark with respect to the final pen point (advance) position of the base glyph"
                // Align anchors: mark's anchor in world = base's anchor in world.
                //   mark_world_x = penAfterBase + xOffset + markCoord.x  =>  xOffset = baseCoord.x - markCoord.x - baseAdvanceWidth
                //   mark_world_y = yOffset + markCoord.y                 =>  yOffset = baseCoord.y - markCoord.y
                // This is correct for both simple and composite mark glyphs: the GPOS anchor is always in the mark
                // glyph's own coordinate space (spec: "Anchor table … design units"), and the rendering engine draws
                // composite components relative to the positioned glyph origin automatically.  No extra dx/dy
                // correction is needed here — that would override the explicitly authored mark anchor.
                // Spec: https://learn.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-4-mark-to-base-attachment-positioning-subtable
                return {
                    xOffset: baseCoord.x - markCoord.x - baseAdvanceWidth,
                    yOffset: baseCoord.y - markCoord.y
                };
            }
        }
        // Only use GPOS mark-to-base when a single subtable covers both mark and base (direct match).
        // Do not fall back to pairing mark from one subtable with base from another; fonts like Noto Sans
        // may have no intended mark-to-base for e+ring, and the correct behavior is to use component placement only.
        return undefined;
    }
}

export default Position;
