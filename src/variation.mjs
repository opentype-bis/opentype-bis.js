import { VariationProcessor } from './variationprocessor.mjs';

/** @typedef {import('./font.mjs').Font} Font */
/** @typedef {import('./glyph.mjs').default} Glyph */

/**
 * @param {Coords|undefined} first
 * @param {Coords|undefined} second
 * @returns {boolean}
 */
export function coordsEqual(first, second) {
    if (first === second) return true;
    first = first || {};
    second = second || {};
    const firstTags = Object.keys(first);
    const secondTags = Object.keys(second);
    if (firstTags.length !== secondTags.length) return false;
    return firstTags.every((tag) => first[tag] === second[tag]);
}

/**
 * @param {Coords} coords
 * @returns {boolean}
 */
export function coordsEmpty(coords) {
    return !coords || Object.keys(coords).length === 0;
}

/**
 * @typedef {Object.<string, number>} Coords
 */

/**
 * Variation query and configuration methods for use with variable fonts.
 */
export class VariationManager {
    /**
     * @param {Font} font
     * @internal
     */
    constructor(font) {
        this.font = font;
        this.process = new VariationProcessor(this.font);
    }

    /**
     * Returns the transformation of the specified glyph along the axis specified,
     * or by the font's currently set axis. The transformation coordinates are
     * remembered by the returned glyph so that a repeat call will not attempt to
     * re-transform. If the font is non-variable (no fvar table), or the transform
     * coordinates match the passed glyph's, the glyph is returned. If the coordinates
     * match the default axis values, then the font's original, un-transformed glyph
     * is returned which is assumed to already match.
     *
     * @param {Glyph | number} glyph Glyph to transform, or index of glyph
     * @param {Coords=} coords Variation axis coordinates. If undefined, the font's
     * current coordinates as set by font.variation.set is used.
     * @returns {Glyph} The transformed Glyph
     */
    getTransform(glyph, coords) {
        if (Number.isInteger(glyph)) {
            glyph = this.font.glyphs.get(glyph);
        }
        if (!this.fvar()) {
            return glyph; // Non-variable font
        }
        if (!coords) {
            coords = this.font.variation.get();
        }
        if (coordsEqual(glyph.coords, coords)) {
            return glyph; // Already transformed
        }
        if (!coordsEmpty(glyph.coords)) {
            // glyph has already been transformed using a different coordinate set, so
            // get the original basis glyph.
            glyph = this.font.glyphs.get(glyph.index);
        }
        if (coordsEqual(this.getDefaultCoordinates(), coords)) {
            return glyph;
        }
        return this.process.getTransform(glyph, coords);
    }

    /**
     * Tries to determine the default instance and sets its variation data as the font.defaultRenderOptions.
     * If no defaultInstance can be determined, the default coordinates of all axes are used.
     */
    activateDefaultVariation() {
        const defaultInstance = this.getDefaultInstanceIndex();
        if (defaultInstance > -1) {
            this.set(defaultInstance);
        } else {
            this.set(this.getDefaultCoordinates());
        }
    }

    /**
     * Retrieves the default coordinates for the font's variation axes.
     * @returns {object} An object mapping axis tags to their default values.
     */
    getDefaultCoordinates() {
        return this.fvar().axes.reduce((acc, axis) => {
            acc[axis.tag] = axis.defaultValue;
            return acc;
        }, {});
    }

    /**
     * Gets the index of the default variation instance or -1 if not able to determine
     * @returns {number} default index or -1
     */
    getDefaultInstanceIndex() {
        const defaultCoordinates = this.getDefaultCoordinates();

        let defaultInstanceIndex = this.getInstanceIndex(defaultCoordinates);

        if (defaultInstanceIndex < 0) {
            defaultInstanceIndex = this.fvar().instances.findIndex(
                (instance) => instance.name && instance.name.en === 'Regular'
            );
        }

        return defaultInstanceIndex;
    }

    /**
     * Retrieves the index of the variation instance matching the coordinates object or -1 if not able to determine
     * @param {Coords} coordinates An object where keys are axis tags and values are the corresponding variation values.
     * @returns {number} The index of the matching instance or -1 if no match is found.
     */
    getInstanceIndex(coordinates) {
        return this.fvar().instances.findIndex((instance) =>
            Object.keys(coordinates).every(
                (axis) => instance.coordinates[axis] === coordinates[axis]
            )
        );
    }

    /**
     * Retrieves a variation instance by its zero-based index
     * @param {number} index - zero-based index of the variation instance
     * @returns {object} - variation instance or null if the index is invalid.
     */
    getInstance(index) {
        return this.fvar().instances && this.fvar().instances[index];
    }

    /**
     * Set the variation coordinates to use by default for rendering in the font.defaultRenderOptions
     * @param {number|Coords} instanceIdOrObject Either the zero-based index of a variation instance
     * or an object with axis tags as keys and variation values as values
     */
    set(instanceIdOrObject) {
        let variationData;
        if (Number.isInteger(instanceIdOrObject)) {
            const instance = this.getInstance(instanceIdOrObject);
            if (!instance) {
                throw Error(`Invalid instance index ${instanceIdOrObject}`);
            }
            variationData = { ...instance.coordinates };
        } else {
            variationData = instanceIdOrObject;
            this.process.normalizeCoordTags(variationData);
        }
        variationData = Object.assign(
            {},
            this.font.defaultRenderOptions.variation,
            variationData
        );

        this.font._updateVariation(variationData);
    }

    /**
     * Returns the variation coordinates currently set in the font.defaultRenderOptions
     * @returns {object}
     */
    get() {
        return Object.assign({}, this.font.defaultRenderOptions.variation);
    }

    /**
     * Helper method that returns the font's avar table if present
     * @returns {Object|undefined}
     * @internal
     */
    avar() {
        return this.font.tables.avar;
    }

    /**
     * Helper method that returns the font's cvar table if present
     * @returns {Object|undefined}
     * @internal
     */
    cvar() {
        return this.font.tables.cvar;
    }

    /**
     * Helper method that returns the font's fvar table if present
     * @returns {Object|undefined}
     * @internal
     */
    fvar() {
        return this.font.tables.fvar;
    }

    /**
     * Helper method that returns the font's gvar table if present
     * @returns {Object|undefined}
     * @internal
     */
    gvar() {
        return this.font.tables.gvar;
    }

    /**
     * Helper method that returns the font's hvar table if present
     * @returns {Object|undefined}
     * @internal
     */
    hvar() {
        return this.font.tables.hvar;
    }
}
