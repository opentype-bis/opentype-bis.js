// The Font object

import Path from './path.mjs';
import sfnt from './tables/sfnt.mjs';
import { DefaultEncoding } from './encoding.mjs';
import glyphset from './glyphset.mjs';
import Position from './position.mjs';
import Substitution from './substitution.mjs';
import { PaletteManager } from './palettes.mjs';
import { LayerManager } from './layers.mjs';
import { SVGImageManager } from './svgimages.mjs';
import { coordsEmpty, VariationManager } from './variation.mjs';
import HintingTrueType from './hintingtt.mjs';
import Bidi from './bidi.mjs';
import { applyPaintType } from './tables/cff.mjs';

/** @typedef {import('./opentype-bis.mjs').BoundingBox} BoundingBox */
/** @typedef {import('./opentype-bis.mjs').Glyph} Glyph */
/** @typedef {import('./encoding.mjs').GlyphNames} GlyphNames */
/** @typedef {import('./variation.mjs').Coords} Coords */

function createDefaultNamesInfo(options) {
    // OS X will complain if the names are empty, so we put a single space everywhere by default.
    return {
        fontFamily: { en: options.familyName || ' ' },
        fontSubfamily: { en: options.styleName || ' ' },
        fullName: {
            en: options.fullName || options.familyName + ' ' + options.styleName
        },
        // postScriptName may not contain any whitespace
        postScriptName: {
            en:
                options.postScriptName ||
                (options.familyName + options.styleName).replace(/\s/g, '')
        },
        designer: { en: options.designer || ' ' },
        designerURL: { en: options.designerURL || ' ' },
        manufacturer: { en: options.manufacturer || ' ' },
        manufacturerURL: { en: options.manufacturerURL || ' ' },
        license: { en: options.license || ' ' },
        licenseURL: { en: options.licenseURL || ' ' },
        version: { en: options.version || 'Version 0.1' },
        description: { en: options.description || ' ' },
        copyright: { en: options.copyright || ' ' },
        trademark: { en: options.trademark || ' ' }
    };
}

/**
 * Return the bounding box of a glyph's path, resolving lazy paths as needed.
 * Returns null if the glyph has no path or the path provides no bounding box.
 * @private
 * @param {Glyph} glyph
 * @returns {BoundingBox|null}
 */
function getGlyphBBox(glyph) {
    if (!glyph) return null;
    const path = typeof glyph.path === 'function' ? glyph.path() : glyph.path;
    if (!path || typeof path.getBoundingBox !== 'function') return null;
    return path.getBoundingBox();
}

/**
 * Return true if the glyph is a Unicode combining character (based on Unicode block ranges).
 * Used as a fallback when GDEF is not available to identify marks.
 * @private
 * @param {Glyph} glyph
 * @returns {boolean}
 */
function isCombiningByUnicode(glyph) {
    if (!glyph || !glyph.unicodes || !glyph.unicodes.length) return false;
    return glyph.unicodes.some(
        (u) =>
            (u >= 0x0300 && u <= 0x036f) ||
            (u >= 0x1ab0 && u <= 0x1aff) ||
            (u >= 0x1dc0 && u <= 0x1dff) ||
            (u >= 0x20d0 && u <= 0x20ff) ||
            (u >= 0xfe20 && u <= 0xfe2f)
    );
}

/**
 * Return true if the glyph is a Unicode combining character that is attached to the base glyph.
 * Since only a small subset of Unicode combining characters are attached, it is reasonable to just
 * test for them explicitly. See the Unicode Technical Note #2 (UTN #2) for more details.
 * @private
 * @param {Glyph} glyph
 * @returns {boolean}
 */
function isAttachedByUnicode(glyph) {
    if (!glyph || !glyph.unicodes || !glyph.unicodes.length) return false;

    // Canonical Combining Class 204, Attached above
    if (
        glyph.unicodes.some(
            (u) => u === 0x036a /* ◌ͪ COMBINING LATIN SMALL LETTER O */
        )
    )
        return true;

    // Canonical Combining Class 202, Attached below
    if (
        glyph.unicodes.some(
            (u) =>
                u == 0x0327 /* Cedilla (◌̧) */ ||
                u === 0x0328 /* Ogonek (◌̨)*/ ||
                u === 0x0321 /* Palatalized Hook Below (◌̡)*/ ||
                u === 0x0322 /* Retroflex Hook Below (◌̢)*/ ||
                u === 0x0489 /* Cyrillic Ten Thousands Sign (◌҉)*/
        )
    )
        return true;

    return false;
}

/**
 * Compute a heuristic position for a combining mark over its base glyph. Used when GPOS
 * mark-to-base data is unavailable or produces no match.  Implements horizontal centering
 * and vertical clearance per Unicode Technical Note #2 (UTN #2). This code path is not
 * expected to be executed for most fonts, but is included for completeness.
 *
 * @private
 * @param {Font} font
 * @param {number} gX - Current pen X (pixels), already advanced past the base.
 * @param {number} gY - Current pen Y (pixels, canvas baseline).
 * @param {number} baseAdvance - Advance width of the base glyph (font units).
 * @param {Glyph} markGlyph
 * @param {number} scale - Font units → pixels scale factor (fontSize / unitsPerEm).
 * @param {Glyph} baseGlyph
 * @returns {{ gX: number, gY: number }}
 */
function heuristicMarkPosition(
    font,
    gX,
    gY,
    baseAdvance,
    markGlyph,
    scale,
    baseGlyph
) {
    const s = scale;
    // UTN #2: "Most combining marks are centered horizontally with respect to the character they are
    // placed upon." Use the base's bbox center when available so asymmetric glyphs (e.g. "s") center
    // correctly; otherwise fall back to advance width / 2.
    let baseCenterX = baseAdvance / 2;
    const baseBbox = getGlyphBBox(baseGlyph);
    if (
        baseBbox &&
        Number.isFinite(baseBbox.x1) &&
        Number.isFinite(baseBbox.x2)
    ) {
        baseCenterX = (baseBbox.x1 + baseBbox.x2) / 2;
    }
    // The mark bounding box reflects the full visual extent including composite component offsets,
    // so no separate dx/dy handling is needed for composite marks.
    const markBbox = getGlyphBBox(markGlyph);
    // UTN #2 horizontal: center the mark's bounding box over the base's bounding box center.
    let markBboxCenterX = 0;
    if (
        markBbox &&
        Number.isFinite(markBbox.x1) &&
        Number.isFinite(markBbox.x2)
    ) {
        markBboxCenterX = (markBbox.x1 + markBbox.x2) / 2;
    } else if (markGlyph && markGlyph.advanceWidth > 0) {
        markBboxCenterX = markGlyph.advanceWidth / 2;
    }
    const xOffset = (baseCenterX - baseAdvance - markBboxCenterX) * s;
    // UTN #2 vertical: place above or below base based on the mark's vertical center in font units
    // (positive y = up from baseline). Above marks (e.g. diaeresis) have center ≥ 0; below (e.g. cedilla) < 0.
    let yOffset = 0;
    const isAboveMark =
        markBbox && Number.isFinite(markBbox.y1) && Number.isFinite(markBbox.y2)
            ? (markBbox.y1 + markBbox.y2) / 2 >= 0
            : null;
    if (
        baseBbox &&
        markBbox &&
        Number.isFinite(baseBbox.y1) &&
        Number.isFinite(baseBbox.y2) &&
        Number.isFinite(markBbox.y1) &&
        Number.isFinite(markBbox.y2) &&
        isAboveMark !== null
    ) {
        // The gap is a heuristic measurement following the suggestion of 1/8 cap height from
        // UTN #2, but only applied if the mark has a Canonical Combining Class that indicates
        // that it is detached from the base glyph.
        const capHeightBase =
            font.tables.os2 && font.tables.os2.sCapHeight
                ? font.tables.os2.sCapHeight
                : (font.unitsPerEm || 1000) * 0.7;
        const mvar = font.tables && font.tables.mvar;
        const cphtRecord = mvar && mvar.valueRecords['cpht'];
        const cphtDelta =
            cphtRecord && font.variation && font.variation.process
                ? Math.round(
                      font.variation.process.getDelta(
                          mvar.itemVariationStore,
                          cphtRecord.outer,
                          cphtRecord.inner,
                          font.variation.get()
                      )
                  )
                : 0;
        const capHeight = capHeightBase + cphtDelta;
        const gapPx = isAttachedByUnicode(markGlyph) ? 0 : (capHeight / 8) * s;

        if (isAboveMark) {
            // Ensure the mark's bottom clears the base's top with a minimum gap.
            // Only apply when negative (mark needs moving up); positive means the mark already
            // clears naturally.
            const desiredYOffset = (markBbox.y1 - baseBbox.y2) * s - gapPx;
            if (desiredYOffset < 0) {
                yOffset = desiredYOffset;
            }
        } else {
            // Place mark below base: mark's top at base bottom, hanging downward.
            yOffset = (markBbox.y2 - baseBbox.y1) * s - gapPx;
        }
    }
    return { gX: gX + xOffset, gY: gY + yOffset };
}

/**
 * Compute the rendered position of a combining mark glyph relative to its preceding base glyph.
 * Tries GPOS mark-to-base anchors first; falls back to heuristic centering if unavailable.
 * Returns the adjusted { gX, gY } pen position for the mark; or the original if it is not a mark.
 *
 * @private
 * @param {Font} font
 * @param {Glyph} glyph - The current (mark) glyph.
 * @param {Glyph} prevGlyph - The immediately preceding glyph (the base candidate).
 * @param {number} gX - Current pen X (pixels).
 * @param {number} gY - Current pen Y (pixels).
 * @param {boolean} applyMarkPositioning - Whether GPOS+GDEF mark data is available.
 * @param {object|null} classDef - GDEF glyph class definition table.
 * @param {number} fontScale - fontSize / unitsPerEm.
 * @param {number} fontSize - Font size in pixels.
 * @param {string} script - OpenType script tag.
 * @param {string} language - OpenType language tag.
 * @returns {{ gX: number, gY: number }}
 */
function positionMarkGlyph(
    font,
    glyph,
    prevGlyph,
    gX,
    gY,
    applyMarkPositioning,
    classDef,
    fontScale,
    fontSize,
    script,
    language,
    coords
) {
    const baseAdvance =
        prevGlyph.advanceWidth !== undefined ? prevGlyph.advanceWidth : 0;
    if (applyMarkPositioning) {
        const markClass = font.position.getGlyphClass(classDef, glyph.index);
        const baseClass = font.position.getGlyphClass(
            classDef,
            prevGlyph.index
        );
        // GPOS class 3 = mark. Only handle mark-to-base (base class != 3) here.
        // TODO: implement mark-to-mark (GPOS type 6) for stacked marks (e.g. base + mark1 + mark2),
        // which requires looking back past preceding marks to find the actual base glyph.
        if (markClass === 3 && baseClass !== 3) {
            const offset = font.position.getMarkToBaseOffset(
                glyph.index,
                prevGlyph.index,
                baseAdvance,
                script,
                language,
                coords
            );
            if (offset) {
                // GPOS offsets are in font units; positive Y = up (font space), so subtract for canvas (Y-down).
                const fontScaleForOffset = fontSize / font.unitsPerEm;
                return {
                    gX: gX + offset.xOffset * fontScaleForOffset,
                    gY: gY - offset.yOffset * fontScaleForOffset
                };
            }
            return heuristicMarkPosition(
                font,
                gX,
                gY,
                baseAdvance,
                glyph,
                fontScale,
                prevGlyph
            );
        }
    } else if (
        isCombiningByUnicode(glyph) &&
        !isCombiningByUnicode(prevGlyph)
    ) {
        return heuristicMarkPosition(
            font,
            gX,
            gY,
            baseAdvance,
            glyph,
            fontScale,
            prevGlyph
        );
    }
    return { gX, gY };
}

// These are on by default and should not normally be disabled.
// Note the 'rvrn' and 'ccmp' are run in its own passes in Bidi.applyCcmpReplacement()
/** @private */
const REQUIRED_FEATURES = ['rlig', 'rclt', 'locl'];

// These are on by default and can be disabled by setting their value to false.
/** @private */
const DEFAULT_FEATURES = ['liga', 'calt', 'clig'];

/**
 * @typedef FontOptions
 * @property {Boolean} empty - whether to create a new empty font
 * @property {string} familyName
 * @property {string} styleName
 * @property {string=} fullName
 * @property {string=} postScriptName
 * @property {string=} designer
 * @property {string=} designerURL
 * @property {string=} manufacturer
 * @property {string=} manufacturerURL
 * @property {string=} license
 * @property {string=} licenseURL
 * @property {string=} version
 * @property {string=} description
 * @property {string=} copyright
 * @property {string=} trademark
 * @property {Number} unitsPerEm
 * @property {Number} ascender
 * @property {Number} descender
 * @property {Number} lineGap
 * @property {Number} createdTimestamp
 * @property {Number} weightClass
 * @property {Number} italicAngle
 * @property {string} widthClass
 * @property {number} fsSelection
 * @property {Array<Number>} panose
 * @property {Object.<string, any>} tables
 * @property {Array<Glyph>} glyphs
 */

/**
 * @typedef GlyphRenderOptions
 * @property {string} [script] - script used to determine which features to apply. By default, 'DFLT' or 'latn' is used.
 *                               See https://www.microsoft.com/typography/otspec/scripttags.htm
 * @property {string} [language='dflt'] - language system used to determine which features to apply.
 *                                        See https://www.microsoft.com/typography/developers/opentype/languagetags.aspx
 * @property {boolean} [kerning=true] - whether to include kerning values
 * @property {object} [features] - OpenType Layout feature tags. Used to enable or disable the features of the given script/language system.
 *                                 See https://www.microsoft.com/typography/otspec/featuretags.htm
 * @property {boolean} [hinting=false] - whether to apply font hinting to the outlines
 * @property {number} [usePalette=0] For COLR/CPAL fonts, the zero-based index of the color palette to use. (Use `Font.palettes.get()` to get the available palettes)
 * @property {boolean} [drawLayers=true] For COLR/CPAL fonts, this can be turned to false in order to draw the fallback glyphs instead
 * @property {boolean} [drawSVG=true] For SVG fonts, this can be turned to false in order to draw the fallback glyphs instead
 * @property {number} [letterSpacing=0] - additional spacing between letters in pixels
 * @property {number} [tracking=0] - additional spacing between letters in 1/1000 em units
 * @property {Coords} [variation]
 * @property {string} [colorFormat]
 * @property {string} [fill]
 * @property {number} [xScale]
 * @property {number} [yScale]
 */

/**
 * @typedef FontMetrics
 * @property {Number} ascender
 * @property {Number | undefined} capHeight
 * @property {Number} descender
 * @property {Number | undefined} hCaretOffset
 * @property {Number | undefined} hCaretSlopeRise
 * @property {Number | undefined} hCaretSlopeRun
 * @property {Number} lineGap
 * @property {Number | undefined} underlinePosition
 * @property {Number | undefined} underlineThickness
 * @property {Number | undefined} xHeight
 * @property {Number | undefined} yStrikeoutPosition
 * @property {Number | undefined} yStrikeoutSize
 * @property {Number | undefined} ySubscriptXOffset
 * @property {Number | undefined} ySubscriptYOffset
 * @property {Number | undefined} ySubscriptXSize
 * @property {Number | undefined} ySubscriptYSize
 * @property {Number | undefined} ySuperscriptXOffset
 * @property {Number | undefined} ySuperscriptXSize
 * @property {Number | undefined} ySuperscriptYOffset
 * @property {Number | undefined} ySuperscriptYSize
 */

/**
 * A Font represents a loaded OpenType font file.
 * It contains a set of glyphs and methods to draw text on a drawing context,
 * or to get a path representing the text. The typical way to get a Font object
 * for an existing OpenType font is from calling the global {@link parse}() function
 * after the font binary has been obtained. It is also possible to create an empty
 * Font object by calling `new Font(options)` directly.
 */
export class Font {
    /**
     * @internal
     */
    _glyphs = []; // Glyph transformation cache

    /**
     * needed for low memory mode only.
     * @internal
     */
    _push = null;

    /**
     * needed for low memory mode only.
     * @internal
     */
    _hmtxTableData = {};

    /**
     * @type {object | undefined}
     */
    hinting;

    /**
     * @type {GlyphNames | undefined}
     */
    glyphNames;

    /**
     * @type {number | undefined}
     */
    numGlyphs;

    /**
     * @internal
     * @type {object | undefined}
     */
    kerningPairs;

    /**
     * @type {string | undefined}
     */
    outlinesFormat;

    /**
     * @type {any}
     */
    encoding;

    /**
     * @type {Object.<string, any>}
     */
    tables;

    /**
     * @type {VariationManager}
     */
    variation;

    /**
     * @type {Substitution}
     */
    substitution;

    /**
     * @type {Position}
     */
    position;

    /**
     * Creates a new font instance from the given options. Most
     * applications will use the [parseBuffer()](#parseBuffer) to create
     * a font instance from an existing font.
     *
     * @param {Partial<FontOptions>=} options
     */
    constructor(options) {
        options = options || {};
        options.tables = options.tables || {};

        if (!options.empty) {
            // Check that we've provided the minimum set of names.
            if (!options.familyName)
                throw new Error(
                    'When creating a new Font object, familyName is required.'
                );
            if (!options.styleName)
                throw new Error(
                    'When creating a new Font object, styleName is required.'
                );
            if (!options.unitsPerEm)
                throw new Error(
                    'When creating a new Font object, unitsPerEm is required.'
                );
            if (!options.ascender)
                throw new Error(
                    'When creating a new Font object, ascender is required.'
                );
            if (options.descender > 0)
                throw new Error(
                    'When creating a new Font object, negative descender value is required.'
                );

            this.names = {};
            this.names.unicode = createDefaultNamesInfo(options);
            this.names.macintosh = createDefaultNamesInfo(options);
            this.names.windows = createDefaultNamesInfo(options);
            this.unitsPerEm = options.unitsPerEm || 1000;
            this.ascender = options.ascender;
            this.descender = options.descender;
            this.lineGap = options.lineGap || 0;
            this.createdTimestamp = options.createdTimestamp;
            this.italicAngle = options.italicAngle || 0;
            this.weightClass = options.weightClass || 0;

            let selection = 0;
            if (options.fsSelection) {
                selection = options.fsSelection;
            } else {
                if (this.italicAngle < 0) {
                    selection |= this.fsSelectionValues.ITALIC;
                } else if (this.italicAngle > 0) {
                    selection |= this.fsSelectionValues.OBLIQUE;
                }
                if (this.weightClass >= 600) {
                    selection |= this.fsSelectionValues.BOLD;
                }
                if (selection === 0) {
                    selection = this.fsSelectionValues.REGULAR;
                }
            }

            if (!options.panose || !Array.isArray(options.panose)) {
                options.panose = [0, 0, 0, 0, 0, 0, 0, 0, 0];
            }

            this.tables = Object.assign(options.tables, {
                os2: Object.assign(
                    {
                        usWeightClass:
                            options.weightClass || this.usWeightClasses.MEDIUM,
                        usWidthClass:
                            options.widthClass || this.usWidthClasses.MEDIUM,
                        bFamilyType: options.panose[0] || 0,
                        bSerifStyle: options.panose[1] || 0,
                        bWeight: options.panose[2] || 0,
                        bProportion: options.panose[3] || 0,
                        bContrast: options.panose[4] || 0,
                        bStrokeVariation: options.panose[5] || 0,
                        bArmStyle: options.panose[6] || 0,
                        bLetterform: options.panose[7] || 0,
                        bMidline: options.panose[8] || 0,
                        bXHeight: options.panose[9] || 0,
                        fsSelection: selection
                    },
                    options.tables.os2
                )
            });
        }

        this.supported = true; // Deprecated: parseBuffer will throw an error if font is not supported.
        this.glyphs = new glyphset.GlyphSet(this, options.glyphs || []);
        this.encoding = new DefaultEncoding(this);
        this.position = new Position(this);
        this.substitution = new Substitution(this);
        this.tables = this.tables || {};
        this.palettes = new PaletteManager(this);
        this.layers = new LayerManager(this);
        this.svgImages = new SVGImageManager(this);
        this.variation = new VariationManager(this);

        Object.defineProperty(this, 'hinting', {
            get: function () {
                if (this._hinting) return this._hinting;
                if (this.outlinesFormat === 'truetype') {
                    return (this._hinting = new HintingTrueType(this));
                }
                return null;
            }
        });

        this.defaultRenderOptions = this.getRenderOptions(null);
    }

    /**
     * Check if the font has a glyph for the given character.
     * @param  {string} c a Unicode code point
     * @return {Boolean} true if there is glyph for the code point in the font
     */
    hasChar(c) {
        return this.encoding.charToGlyphIndex(c) > 0;
    }

    /**
     * Convert the given character to a single glyph index.
     * Note that this function assumes that there is a one-to-one mapping between
     * the given character and a glyph; for complex scripts this might not be the case.
     * @param  {string} s
     * @return {Number} an index into the Font's glyph list
     */
    charToGlyphIndex(s) {
        return this.encoding.charToGlyphIndex(s);
    }

    /**
     * Returns the glyph at the given index from the font. If the font
     * is variable, the glyph will be transformed to the coordinates either
     * specified in the options.variations value, or by the font's current
     * default transformation coordinates set on font.variation. If the font
     * is not variable or the coordinates are set to the default value, then
     * the base glyph defined by the font will be returned.
     *
     * This method caches transformed Glyphs on the font object so that repeated
     * lookups with the same coordinates do not incur any computational effort.
     *
     * @param {number} glyphIndex the index of the glyph to return
     * @param  {GlyphRenderOptions=} options optional render options, these are not
     * merged with Font.defaultRenderOptions as other APIs do.
     * @return {Glyph}
     */
    glyphByIndex(glyphIndex, options) {
        options = this.getRenderOptions(options);
        let glyph = this._glyphs[glyphIndex] || this.glyphs.get(glyphIndex);
        if (!glyph) {
            // .notdef
            return this.glyphs.get(0);
        }
        const transformedGlyph = this.variation.getTransform(
            glyph,
            options.variation
        );
        if (transformedGlyph !== glyph)
            this._glyphs[glyphIndex] = transformedGlyph;
        return transformedGlyph;
    }

    /**
     * Convert the given character to a single Glyph object.
     * Note that this function assumes that there is a one-to-one mapping between
     * the given character and a glyph; for complex scripts this might not be the case.
     * @param  {string} c
     * @return {Glyph}
     */
    charToGlyph(c) {
        return this.glyphByIndex(this.charToGlyphIndex(c));
    }

    /**
     * Update features
     * @param {any} options features options
     * @internal
     */
    updateFeatures(options) {
        if (!options) throw new Error('expected non empty options');
        return this.defaultRenderOptions.features.map((feature) => {
            // Predefined tags that are not explicitly enabled or disabled.
            const predefined = feature.tags.filter(
                (tag) => options[tag] === undefined
            );
            // Any additional tags the caller enabled that aren't in the predefined list
            // (e.g. smcp, onum, c2sc). These are off by default — the user must opt in.
            const extra = Object.keys(options).filter((tag) => options[tag]);
            return { script: feature.script, tags: predefined.concat(extra) };
        });
    }

    /**
     * Returns true if the font's GSUB table contains a substitution for the given
     * feature tag under the given script and language. Use this to check whether a
     * feature like 'smcp', 'onum', or 'dlig' is actually available before enabling it.
     *
     * @param {string} tag - 4-character OpenType feature tag (e.g. 'smcp', 'onum').
     * @param {string} [script] - Script tag. Defaults to the font's default script (DFLT or latn).
     * @param {string} [language='dflt'] - Language system tag.
     * @returns {boolean}
     */
    supportsFeature(tag, script, language) {
        if (!this.tables.gsub) return false;
        const scriptTag =
            script || this.substitution.getDefaultScriptName() || 'DFLT';
        return !!this.substitution.getFeatureTable(
            scriptTag,
            language || 'dflt',
            tag,
            false
        );
    }

    /**
     * Convert the given text to a list of Glyph indexes.
     * Note that there is no strict one-to-one mapping between characters and
     * glyphs, so the list of returned glyph indexes can be larger or smaller than the
     * length of the given string.
     * @param  {string} s
     * @param  {GlyphRenderOptions} [options] If specified, these options override the
     * current default options for the Font
     * @return {number[]}
     */
    stringToGlyphIndexes(s, options) {
        const bidi = new Bidi();

        // Create and register 'glyphIndex' state modifier
        const charToGlyphIndexMod = (token) =>
            this.charToGlyphIndex(token.char);
        bidi.registerModifier('glyphIndex', null, charToGlyphIndexMod);

        // roll-back to default features
        let features = options
            ? this.updateFeatures(options.features)
            : this.defaultRenderOptions.features;
        let variation =
            options?.variation ?? this.defaultRenderOptions.variation;

        bidi.applyFeatures(this, features, variation);

        return bidi.getTextGlyphs(s);
    }

    /**
     * Convert the given text to a list of Glyph objects.
     * Note that there is no strict one-to-one mapping between characters and
     * glyphs, so the list of returned glyphs can be larger or smaller than the
     * length of the given string.
     * @param  {string} s
     * @param  {GlyphRenderOptions} [options] If specified, these options override the
     * current default options for the Font
     * @return {Glyph[]}
     */
    stringToGlyphs(s, options) {
        options = { ...this.defaultRenderOptions, ...options };
        const indexes = this.stringToGlyphIndexes(s, options);

        let length = indexes.length;

        // convert glyph indexes to glyph objects
        const glyphs = new Array(length);
        for (let i = 0; i < length; i += 1) {
            glyphs[i] = this.glyphByIndex(indexes[i], options);
        }
        return glyphs;
    }

    /**
     * Returns the index of the glyph with the given name.
     * @param  {string} name
     * @return {Number}
     */
    nameToGlyphIndex(name) {
        return this.glyphNames.nameToGlyphIndex(name);
    }

    /**
     * Returns the glyph with the given name.
     * @param  {string} name
     * @return {Glyph}
     */
    nameToGlyph(name) {
        return this.glyphByIndex(this.nameToGlyphIndex(name));
    }

    /**
     * Returns the internal name of the glyph at the specified glyph indes.
     * @param  {Number} gid
     * @return {String}
     */
    glyphIndexToName(gid) {
        if (!this.glyphNames.glyphIndexToName) {
            return '';
        }

        return this.glyphNames.glyphIndexToName(gid);
    }

    /**
     * Retrieve the value of the kerning pair between the left glyph (or its index)
     * and the right glyph (or its index). If no kerning pair is found, return 0.
     * The kerning value gets added to the advance width when calculating the spacing
     * between glyphs.
     *
     * @param  {Glyph|number} leftGlyph
     * @param  {Glyph|number} rightGlyph
     * @return {Number} the kerning x advance adjustment in font units
     */
    getKerningValue(leftGlyph, rightGlyph, options) {
        leftGlyph = leftGlyph.index || leftGlyph;
        rightGlyph = rightGlyph.index || rightGlyph;

        const {
            script,
            language,
            variation: coords
        } = this.getRenderOptions(options);
        const gposKerning = this.position.getKerningTables(script, language);

        if (gposKerning) {
            const value1 = this.position.getKerningValue(
                gposKerning,
                leftGlyph,
                rightGlyph,
                coords
            );
            return (value1 && value1.xAdvance) || 0;
        }
        // "kern" table
        return this.kerningPairs[leftGlyph + ',' + rightGlyph] || 0;
    }

    defaultRenderOptions = {
        kerning: true,
        features: [
            /**
             * these 4 features are required to render Arabic text properly
             * and shouldn't be turned off when rendering arabic text.
             */
            { script: 'arab', tags: ['init', 'medi', 'fina', 'rlig'] },
            {
                script: 'latn',
                tags: [...REQUIRED_FEATURES, ...DEFAULT_FEATURES, 'frac']
            },
            {
                script: 'thai',
                tags: [...REQUIRED_FEATURES, ...DEFAULT_FEATURES]
            }
        ],
        hinting: false,
        usePalette: 0,
        drawLayers: true,
        drawSVG: true
    };

    /**
     * Helper function that invokes the given callback for each glyph in the given text.
     * The callback gets `(glyph, x, y, fontSize, options)`.
     * @param {string} text - The text to apply.
     * @param  {number | undefined} x - Horizontal position of the beginning of the text.
     * @param  {number | undefined} y - Vertical position of the *baseline* of the text.
     * @param  {number | undefined} fontSize - Font size in pixels. We scale the glyph units by `1 / unitsPerEm * fontSize`.
     * @param  {GlyphRenderOptions | undefined} options
     * @param  {(glyph: Glyph, x: number, y: number, fontSize: number, options: GlyphRenderOptions) => void} callback
     */
    forEachGlyph(text, x, y, fontSize, options, callback) {
        x = x !== undefined ? x : 0;
        y = y !== undefined ? y : 0;
        fontSize = fontSize !== undefined ? fontSize : 72;
        options = this.getRenderOptions(options);

        const { script, language, variation } = options;
        const fontScale = (1 / this.unitsPerEm) * fontSize;
        const glyphs = this.stringToGlyphs(text, options);

        const gdef = this.tables.gdef;
        const classDef = gdef && gdef.classDef;
        const applyMarkPositioning = this.tables.gpos && classDef;

        for (let i = 0; i < glyphs.length; i += 1) {
            const glyph = glyphs[i];
            const { gX, gY } =
                i > 0
                    ? positionMarkGlyph(
                          this,
                          glyph,
                          glyphs[i - 1],
                          x,
                          y,
                          applyMarkPositioning,
                          classDef,
                          fontScale,
                          fontSize,
                          script,
                          language,
                          variation
                      )
                    : { gX: x, gY: y };
            callback.call(this, glyph, gX, gY, fontSize, options);
            if (glyph.advanceWidth) {
                x += glyph.advanceWidth * fontScale;
            }

            if (options.kerning && i < glyphs.length - 1) {
                const kerningValue = this.getKerningValue(
                    glyph,
                    glyphs[i + 1],
                    options
                );
                x += kerningValue * fontScale;
            }

            if (options.letterSpacing) {
                x += options.letterSpacing * fontSize;
            } else if (options.tracking) {
                x += (options.tracking / 1000) * fontSize;
            }
        }
        return x;
    }

    /**
     * Create a {@link Path} object that represents the given text.
     * @param  {string} text - The text to create.
     * @param  {number} [x=0] - Horizontal position of the beginning of the text.
     * @param  {number} [y=0] - Vertical position of the *baseline* of the text.
     * @param  {number} [fontSize=72] - Font size in pixels. We scale the glyph units by `1 / unitsPerEm * fontSize`.
     * @param  {GlyphRenderOptions=} options
     * @return {Path}
     */
    getPath(text, x, y, fontSize, options) {
        options = this.getRenderOptions(options);
        const fullPath = new Path();
        fullPath._layers = [];
        applyPaintType(this, fullPath);
        if (fullPath.stroke) {
            const scale = (1 / (fullPath.unitsPerEm || 1000)) * fontSize;
            fullPath.strokeWidth *= scale;
        }
        this.forEachGlyph(
            text,
            x,
            y,
            fontSize,
            options,
            (glyph, gX, gY, gFontSize) => {
                const glyphPath = glyph.getPath(
                    gX,
                    gY,
                    gFontSize,
                    options,
                    this
                );
                if (options.drawSVG || options.drawLayers) {
                    const layers = glyphPath._layers;
                    if (layers && layers.length) {
                        for (let l = 0; l < layers.length; l++) {
                            const layer = layers[l];
                            fullPath._layers.push(layer);
                        }
                        return;
                    }
                }
                fullPath.extend(glyphPath);
            }
        );
        return fullPath;
    }

    /**
     * Create an array of {@link Path} objects that represent the glyphs of a given text.
     * @param  {string} text - The text to create.
     * @param  {number} [x=0] - Horizontal position of the beginning of the text.
     * @param  {number} [y=0] - Vertical position of the *baseline* of the text.
     * @param  {number} [fontSize=72] - Font size in pixels. We scale the glyph units by `1 / unitsPerEm * fontSize`.
     * @param  {GlyphRenderOptions=} options
     * @return {Path[]}
     */
    getPaths(text, x, y, fontSize, options) {
        options = this.getRenderOptions(options);
        const glyphPaths = [];
        this.forEachGlyph(
            text,
            x,
            y,
            fontSize,
            options,
            function (glyph, gX, gY, gFontSize) {
                const glyphPath = glyph.getPath(
                    gX,
                    gY,
                    gFontSize,
                    options,
                    this
                );
                glyphPaths.push(glyphPath);
            }
        );

        return glyphPaths;
    }

    /**
     * Returns the advance width of a text.
     *
     * This is something different than Path.getBoundingBox() as for example a
     * suffixed whitespace increases the advanceWidth but not the bounding box
     * or an overhanging letter like a calligraphic 'f' might have a quite larger
     * bounding box than its advance width.
     *
     * This corresponds to canvas2dContext.measureText(text).width
     *
     * @param  {string} text - The text to create.
     * @param  {number} [fontSize=72] - Font size in pixels. We scale the glyph units by `1 / unitsPerEm * fontSize`.
     * @param  {GlyphRenderOptions=} options
     * @return advance width
     */
    getAdvanceWidth(text, fontSize, options) {
        options = this.getRenderOptions(options);
        return this.forEachGlyph(text, 0, 0, fontSize, options, function () {});
    }

    /**
     * Draw the text on the given drawing context.
     * @param  {CanvasRenderingContext2D} ctx - A 2D drawing context, like Canvas.
     * @param  {string} text - The text to create.
     * @param  {number} [x=0] - Horizontal position of the beginning of the text.
     * @param  {number} [y=0] - Vertical position of the *baseline* of the text.
     * @param  {number} [fontSize=72] - Font size in pixels. We scale the glyph units by `1 / unitsPerEm * fontSize`.
     * @param  {GlyphRenderOptions=} options
     */
    draw(ctx, text, x, y, fontSize, options) {
        const path = this.getPath(text, x, y, fontSize, options);
        path.draw(ctx);
    }

    /**
     * Draw the points of all glyphs in the text.
     * On-curve points will be drawn in blue, off-curve points will be drawn in red.
     * @param {CanvasRenderingContext2D} ctx - A 2D drawing context, like Canvas.
     * @param {string} text - The text to create.
     * @param {number} [x=0] - Horizontal position of the beginning of the text.
     * @param {number} [y=0] - Vertical position of the *baseline* of the text.
     * @param {number} [fontSize=72] - Font size in pixels. We scale the glyph units by `1 / unitsPerEm * fontSize`.
     * @param {GlyphRenderOptions=} options
     */
    drawPoints(ctx, text, x, y, fontSize, options) {
        options = this.getRenderOptions(options);
        this.forEachGlyph(
            text,
            x,
            y,
            fontSize,
            options,
            function (glyph, gX, gY, gFontSize) {
                glyph.drawPoints(ctx, gX, gY, gFontSize, options, this);
            }
        );
    }

    /**
     * Draw lines indicating important font measurements for all glyphs in the text.
     * Black lines indicate the origin of the coordinate system (point 0,0).
     * Blue lines indicate the glyph bounding box.
     * Green line indicates the advance width of the glyph.
     * @param {CanvasRenderingContext2D} ctx - A 2D drawing context, like Canvas.
     * @param {string} text - The text to create.
     * @param {number} [x=0] - Horizontal position of the beginning of the text.
     * @param {number} [y=0] - Vertical position of the *baseline* of the text.
     * @param {number} [fontSize=72] - Font size in pixels. We scale the glyph units by `1 / unitsPerEm * fontSize`.
     * @param {GlyphRenderOptions=} options
     */
    drawMetrics(ctx, text, x, y, fontSize, options) {
        options = this.getRenderOptions(options);
        this.forEachGlyph(
            text,
            x,
            y,
            fontSize,
            options,
            function (glyph, gX, gY, gFontSize) {
                glyph.drawMetrics(ctx, gX, gY, gFontSize);
            }
        );
    }

    /**
     * @param  {string} name
     * @return {string}
     */
    getEnglishName(name) {
        const translations = (this.names.unicode ||
            this.names.macintosh ||
            this.names.windows)[name];
        if (translations) {
            return translations.en;
        }
    }

    /**
     * Validate
     */
    validate() {
        const warnings = [];
        const _this = this;

        function assert(predicate, message) {
            if (!predicate) {
                console.warn(`[opentype-bis.js] ${message}`);
                warnings.push(message);
            }
        }

        function assertNamePresent(name) {
            const englishName = _this.getEnglishName(name);
            assert(
                englishName && englishName.trim().length > 0,
                'No English ' + name + ' specified.'
            );
        }

        // Identification information
        assertNamePresent('fontFamily');
        assertNamePresent('weightName');
        assertNamePresent('manufacturer');
        assertNamePresent('copyright');
        assertNamePresent('version');

        // Dimension information
        assert(this.unitsPerEm > 0, 'No unitsPerEm specified.');

        if (this.tables.colr) {
            const baseGlyphs = this.tables.colr.baseGlyphRecords;
            let previousID = -1;
            for (let b = 0; b < baseGlyphs.length; b++) {
                const currentGlyphID = baseGlyphs[b].glyphID;
                assert(
                    previousID < baseGlyphs[b].glyphID,
                    `baseGlyphs must be sorted by GlyphID in ascending order, but glyphID ${currentGlyphID} comes after ${previousID}`
                );
                if (previousID > baseGlyphs[b].glyphID) {
                    break;
                }
                previousID = currentGlyphID;
            }
        }

        return warnings;
    }

    /**
     * Convert the font object to a SFNT data structure.
     * This structure contains all the necessary tables and metadata to create a binary OTF file.
     * @return {any}
     */
    toTables() {
        return sfnt.fontToTable(this);
    }
    /**
     * @deprecated Font.toBuffer is deprecated. Use Font.toArrayBuffer instead.
     * @internal
     */
    toBuffer() {
        console.warn(
            'Font.toBuffer is deprecated. Use Font.toArrayBuffer instead.'
        );
        return this.toArrayBuffer();
    }
    /**
     * Converts a `opentype.Font` into an `ArrayBuffer`
     * @return {ArrayBuffer}
     */
    toArrayBuffer() {
        const sfntTable = this.toTables();
        const bytes = sfntTable.encode();
        const buffer = new ArrayBuffer(bytes.length);
        const intArray = new Uint8Array(buffer);
        for (let i = 0; i < bytes.length; i++) {
            intArray[i] = bytes[i];
        }

        return buffer;
    }

    /**
     * Initiate a download of the OpenType font.
     * @deprecated
     * @internal
     */
    download() {
        console.error(
            'DEPRECATED: platform-specific actions are to be implemented on user-side'
        );
    }

    /**
     * @internal
     */
    fsSelectionValues = {
        ITALIC: 0x001, //1
        UNDERSCORE: 0x002, //2
        NEGATIVE: 0x004, //4
        OUTLINED: 0x008, //8
        STRIKEOUT: 0x010, //16
        BOLD: 0x020, //32
        REGULAR: 0x040, //64
        USER_TYPO_METRICS: 0x080, //128
        WWS: 0x100, //256
        OBLIQUE: 0x200 //512
    };

    /**
     * @internal
     */
    macStyleValues = {
        BOLD: 0x001, //1
        ITALIC: 0x002, //2
        UNDERLINE: 0x004, //4
        OUTLINED: 0x008, //8
        SHADOW: 0x010, //16
        CONDENSED: 0x020, //32
        EXTENDED: 0x040 //64
    };

    /**
     * @internal
     */
    usWidthClasses = {
        ULTRA_CONDENSED: 1,
        EXTRA_CONDENSED: 2,
        CONDENSED: 3,
        SEMI_CONDENSED: 4,
        MEDIUM: 5,
        SEMI_EXPANDED: 6,
        EXPANDED: 7,
        EXTRA_EXPANDED: 8,
        ULTRA_EXPANDED: 9
    };

    /**
     * @internal
     */
    usWeightClasses = {
        THIN: 100,
        EXTRA_LIGHT: 200,
        LIGHT: 300,
        NORMAL: 400,
        MEDIUM: 500,
        SEMI_BOLD: 600,
        BOLD: 700,
        EXTRA_BOLD: 800,
        BLACK: 900
    };

    /**
     * Updates the font's default variation coordinates. This is meant
     * to be used by the Variation Manager to store variation changes on
     * the font.
     *
     * @param variationData Variable font axis values (coords)
     * @internal
     */
    _updateVariation(variationData) {
        this.defaultRenderOptions = Object.assign(
            {},
            this.defaultRenderOptions,
            {
                variation: variationData
            }
        );
    }

    /**
     * Returns the effective metrics (ascender, descender, underline, etc.) for the
     * font in font units, suitable for computing the baseline position when rendering
     * text. See https://googlefonts.github.io/gf-guide/metrics.html for advice on some
     * of these values.
     *
     * @param  {GlyphRenderOptions=} options
     * @returns {FontMetrics}
     */
    getMetrics(options) {
        options = this.getRenderOptions(options);

        const os2 = this.tables.os2;
        const hhea = this.tables.hhea;
        const mvar = this.tables.mvar;
        const post = this.tables.post;
        const useTypo =
            os2 &&
            os2.version >= 4 &&
            os2.fsSelection & 0x80; /* USE_TYPO_METRICS flag */

        let xHeight,
            capHeight,
            underlinePosition,
            underlineThickness,
            yStrikeoutPosition,
            yStrikeoutSize;

        // Horizontal caret
        let hCaretOffset, hCaretSlopeRise, hCaretSlopeRun;

        // Subscript/superscript positions
        let ySubscriptXSize,
            ySubscriptYSize,
            ySubscriptXOffset,
            ySubscriptYOffset,
            ySuperscriptXSize,
            ySuperscriptYSize,
            ySuperscriptXOffset,
            ySuperscriptYOffset;

        if (os2) {
            if (os2.version >= 2) {
                xHeight = os2.sxHeight;
                capHeight = os2.sCapHeight;
            }
            yStrikeoutSize = os2.yStrikeoutSize;
            yStrikeoutPosition = os2.yStrikeoutPosition;
            ySubscriptXSize = os2.ySubscriptXSize;
            ySubscriptYSize = os2.ySubscriptYSize;
            ySubscriptXOffset = os2.ySubscriptXOffset;
            ySubscriptYOffset = os2.ySubscriptYOffset;
            ySuperscriptXSize = os2.ySuperscriptXSize;
            ySuperscriptYSize = os2.ySuperscriptYSize;
            ySuperscriptXOffset = os2.ySuperscriptXOffset;
            ySuperscriptYOffset = os2.ySuperscriptYOffset;
        }

        if (post) {
            underlinePosition = post.underlinePosition;
            underlineThickness = post.underlineThickness;
        }

        let ascender, descender, lineGap;
        if (useTypo) {
            ascender = os2.sTypoAscender;
            descender = os2.sTypoDescender;
            lineGap = os2.sTypoLineGap;
        } else if (hhea) {
            ascender = hhea.ascender;
            descender = hhea.descender;
            lineGap = hhea.lineGap;
        } else {
            ascender = this.ascender;
            descender = this.descender;
            lineGap = this.lineGap;
        }

        if (hhea) {
            hCaretOffset = hhea.caretOffset;
            hCaretSlopeRise = hhea.caretSlopeRise;
            hCaretSlopeRun = hhea.caretSlopeRun;
        }

        const coords = options.variation;

        // MVAR is frequently stripped out of fonts which means that some metrics
        // will be inaccurate for certain font variations.
        if (!coordsEmpty(coords) && mvar) {
            const applyDelta = (tag, base) => {
                const rec = mvar.valueRecords[tag];
                return rec
                    ? base +
                          Math.round(
                              this.variation.process.getDelta(
                                  mvar.itemVariationStore,
                                  rec.outer,
                                  rec.inner,
                                  coords
                              )
                          )
                    : base;
            };

            // Best practice font design is to avoid varying vertical metrics to keep
            // text lines steady when weights or other variations change, so we don't
            // normally expect to find any ascender/descender MVAR deltas, but we will
            // apply them if they are defined.
            if (useTypo) {
                ascender = applyDelta('hasc', ascender);
                descender = applyDelta('hdsc', descender);
                lineGap = applyDelta('hlgp', lineGap);
            }

            if (underlinePosition !== undefined) {
                underlinePosition = applyDelta('undo', underlinePosition);
            }
            if (underlineThickness !== undefined) {
                underlineThickness = applyDelta('unds', underlineThickness);
            }
            if (yStrikeoutPosition !== undefined) {
                yStrikeoutPosition = applyDelta('stro', yStrikeoutPosition);
            }
            if (yStrikeoutSize !== undefined) {
                yStrikeoutSize = applyDelta('strs', yStrikeoutSize);
            }
            if (xHeight !== undefined) {
                xHeight = applyDelta('xhgt', xHeight);
            }
            if (capHeight !== undefined) {
                capHeight = applyDelta('cpht', capHeight);
            }
            if (hCaretOffset !== undefined) {
                hCaretOffset = applyDelta('hcof', hCaretOffset);
            }
            if (hCaretSlopeRise !== undefined) {
                hCaretSlopeRise = applyDelta('hcrs', hCaretSlopeRise);
            }
            if (hCaretSlopeRun !== undefined) {
                hCaretSlopeRun = applyDelta('hcrn', hCaretSlopeRun);
            }
            if (ySubscriptXSize !== undefined) {
                ySubscriptXSize = applyDelta('sbxs', ySubscriptXSize);
            }
            if (ySubscriptYSize !== undefined) {
                ySubscriptYSize = applyDelta('sbys', ySubscriptYSize);
            }
            if (ySubscriptXOffset !== undefined) {
                ySubscriptXOffset = applyDelta('sbxo', ySubscriptXOffset);
            }
            if (ySuperscriptXSize !== undefined) {
                ySuperscriptXSize = applyDelta('spxs', ySuperscriptXSize);
            }
            if (ySuperscriptYSize !== undefined) {
                ySuperscriptYSize = applyDelta('spys', ySuperscriptYSize);
            }
            if (ySuperscriptXOffset !== undefined) {
                ySuperscriptXOffset = applyDelta('spxo', ySuperscriptXOffset);
            }
            if (ySuperscriptYOffset !== undefined) {
                ySuperscriptYOffset = applyDelta('spyo', ySuperscriptYOffset);
            }
        }

        return {
            ascender,
            capHeight,
            descender,
            hCaretOffset,
            hCaretSlopeRise,
            hCaretSlopeRun,
            lineGap,
            underlinePosition,
            underlineThickness,
            xHeight,
            yStrikeoutPosition,
            yStrikeoutSize,
            ySubscriptXOffset,
            ySubscriptXSize,
            ySubscriptYOffset,
            ySubscriptYSize,
            ySuperscriptXOffset,
            ySuperscriptXSize,
            ySuperscriptYOffset,
            ySuperscriptYSize
        };
    }

    /**
     * @param {GlyphRenderOptions=} options Options that override defaults
     * @returns {GlyphRenderOptions}
     * @internal
     */
    getRenderOptions(options) {
        // Fast path with no object creation when options is null, undefined, or empty
        if (
            (!options || Object.keys(options).length === 0) &&
            this.defaultRenderOptions.script &&
            this.defaultRenderOptions.language
        )
            return this.defaultRenderOptions;

        options = Object.assign({}, this.defaultRenderOptions, options);
        if (!options.script) {
            options.script = this.position.getDefaultScriptName() || 'DFLT';
        }
        if (!options.language) {
            options.language = 'dflt';
        }
        return options;
    }
}

export default Font;
