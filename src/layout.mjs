// The Layout object is the prototype of Substitution objects, and provides
// utility methods to manipulate common layout tables (GPOS, GSUB, GDEF...)

import check from './check.mjs';

/** @typedef {import('./font.mjs').Font} Font */
/** @typedef {import('./typedefs.mjs').ClassDefTable} ClassDefTable */
/** @typedef {import('./typedefs.mjs').CoverageRange} CoverageRange */
/** @typedef {import('./typedefs.mjs').CoverageTable} CoverageTable */
/** @typedef {import('./typedefs.mjs').FeatureItem} FeatureItem */
/** @typedef {import('./typedefs.mjs').FeatureRecord} FeatureRecord */
/** @typedef {import('./typedefs.mjs').LangSys} LangSys */
/** @typedef {import('./typedefs.mjs').LayoutRecord} LayoutRecord */
/** @typedef {import('./typedefs.mjs').LookupTable} LookupTable */
/** @typedef {import('./typedefs.mjs').RangeRecord} RangeRecord */
/** @typedef {import('./typedefs.mjs').ScriptRecord} ScriptRecord */
/** @typedef {import('./typedefs.mjs').ScriptTable} ScriptTable */

function searchTag(arr, tag) {
    let imin = 0;
    let imax = arr.length - 1;
    while (imin <= imax) {
        const imid = (imin + imax) >>> 1;
        const val = arr[imid].tag;
        if (val === tag) {
            return imid;
        } else if (val < tag) {
            imin = imid + 1;
        } else {
            imax = imid - 1;
        }
    }
    // Not found: return -1-insertion point
    return -imin - 1;
}

function binSearch(arr, value) {
    let imin = 0;
    let imax = arr.length - 1;
    while (imin <= imax) {
        const imid = (imin + imax) >>> 1;
        const val = arr[imid];
        if (val === value) {
            return imid;
        } else if (val < value) {
            imin = imid + 1;
        } else {
            imax = imid - 1;
        }
    }
    // Not found: return -1-insertion point
    return -imin - 1;
}

/**
 * Binary search in a list of ranges (coverage, class definition)
 *
 * @template {RangeRecord|CoverageRange} Range
 * @param {Array<Range>} ranges
 * @param {number} value
 * @returns {Range}
 */
function searchRange(ranges, value) {
    /**
     * @type {Range}
     */
    let range;
    let imin = 0;
    let imax = ranges.length - 1;
    while (imin <= imax) {
        const imid = (imin + imax) >>> 1;
        range = ranges[imid];
        const start = range.start;
        if (start === value) {
            return range;
        } else if (start < value) {
            imin = imid + 1;
        } else {
            imax = imid - 1;
        }
    }
    if (imin > 0) {
        range = ranges[imin - 1];
        if (value > range.end) return;
        return range;
    }
}

/**
 * @exports Layout
 */
class Layout {
    /**
     * @type {Font}
     * @internal
     */
    font;

    /**
     *
     * @param {Font} font
     * @param {string} tableName
     */
    constructor(font, tableName) {
        this.font = font;
        this.tableName = tableName;
    }

    /**
     * Binary search an object by "tag" property
     *
     * @param  {Array<{tag: string}>} arr
     * @param  {string} tag
     * @return {number}
     */
    searchTag(arr, tag) {
        return searchTag(arr, tag);
    }

    /**
     * Binary search in a list of numbers
     *
     * @param  {Array<number>} arr
     * @param  {number} value
     * @return {number}
     */
    binSearch(arr, value) {
        return binSearch(arr, value);
    }

    /**
     * Get or create the Layout table (GSUB, GPOS etc).
     *
     * @param  {boolean=} create - Whether to create a new one.
     * @return {LayoutRecord} The GSUB or GPOS table.
     */
    getTable(create) {
        let layout = this.font.tables[this.tableName];
        if (!layout && create) {
            // TODO: There is no createDefaultTable defined in this class?
            layout = this.font.tables[this.tableName] =
                this.createDefaultTable();
        }
        return layout;
    }

    /**
     * Returns all scripts in the substitution table.
     *
     * @return {Array<string>}
     */
    getScriptNames() {
        let layout = this.getTable();
        if (!layout) {
            return [];
        }
        return layout.scripts.map(function (script) {
            return script.tag;
        });
    }

    /**
     * Returns the best bet for a script name.
     * Returns 'DFLT' if it exists.
     * If not, returns 'latn' if it exists.
     * If neither exist, returns undefined.
     *
     * @return {string|undefined}
     */
    getDefaultScriptName() {
        let layout = this.getTable();
        if (!layout) {
            return;
        }
        let hasLatn = false;
        for (let i = 0; i < layout.scripts.length; i++) {
            const name = layout.scripts[i].tag;
            if (name === 'DFLT') return name;
            if (name === 'latn') hasLatn = true;
        }
        if (hasLatn) return 'latn';
    }

    /**
     * Returns all LangSysRecords in the given script.
     *
     * @param {string} [script='DFLT']
     * @param {boolean=} create - forces the creation of this script table if it doesn't exist.
     * @return {ScriptTable} An object with tag and script properties.
     */
    getScriptTable(script, create) {
        const layout = this.getTable(create);
        if (layout) {
            script = script || 'DFLT';
            const scripts = layout.scripts;
            const pos = searchTag(layout.scripts, script);
            if (pos >= 0) {
                return scripts[pos].script;
            } else if (create) {
                const scr = {
                    tag: script,
                    script: {
                        defaultLangSys: {
                            reserved: 0,
                            reqFeatureIndex: 0xffff,
                            featureIndexes: []
                        },
                        langSysRecords: []
                    }
                };
                scripts.splice(-1 - pos, 0, scr);
                return scr.script;
            }
        }
    }

    /**
     * Returns a language system table
     *
     * @param {string|undefined} script - defaults to 'DFLT'
     * @param {string|undefined} language - defaults to 'dlft'
     * @param {boolean=} create - forces the creation of this langSysTable if it doesn't exist.
     * @return {LangSys}
     */
    getLangSysTable(script, language, create) {
        const scriptTable = this.getScriptTable(script, create);
        if (scriptTable) {
            if (!language || language === 'dflt' || language === 'DFLT') {
                return scriptTable.defaultLangSys;
            }
            const pos = searchTag(scriptTable.langSysRecords, language);
            if (pos >= 0) {
                return scriptTable.langSysRecords[pos].langSys;
            } else if (create) {
                const langSysRecord = {
                    tag: language,
                    langSys: {
                        reserved: 0,
                        reqFeatureIndex: 0xffff,
                        featureIndexes: []
                    }
                };
                scriptTable.langSysRecords.splice(-1 - pos, 0, langSysRecord);
                return langSysRecord.langSys;
            }
        }
    }

    /**
     * Get a specific feature table.
     *
     * @param {string|undefined} script - defaults to 'DFLT'
     * @param {string|undefined} language - defaults to 'dlft'
     * @param {string} feature - One of the codes listed at https://www.microsoft.com/typography/OTSPEC/featurelist.htm
     * @param {boolean=} create - forces the creation of the feature table if it doesn't exist.
     * @return {FeatureItem}
     */
    getFeatureTable(script, language, feature, create) {
        const langSysTable = this.getLangSysTable(script, language, create);
        if (langSysTable) {
            let featureRecord;
            const featIndexes = langSysTable.featureIndexes;
            /**
             * @type Array<FeatureRecord>
             */
            const allFeatures = this.font.tables[this.tableName].features;
            // The FeatureIndex array of indices is in arbitrary order,
            // even if allFeatures is sorted alphabetically by feature tag.
            for (let i = 0; i < featIndexes.length; i++) {
                featureRecord = allFeatures[featIndexes[i]];
                if (featureRecord.tag === feature) {
                    return featureRecord.feature;
                }
            }
            if (create) {
                const index = allFeatures.length;
                // Automatic ordering of features would require to shift feature indexes in the script list.
                check.assert(
                    index === 0 || feature >= allFeatures[index - 1].tag,
                    'Features must be added in alphabetical order.'
                );
                featureRecord = {
                    tag: feature,
                    feature: { params: 0, lookupListIndexes: [] }
                };
                allFeatures.push(featureRecord);
                featIndexes.push(index);
                return featureRecord.feature;
            }
        }
    }

    /**
     * Get the lookup tables of a given type for a script/language/feature.
     *
     * @param {string|undefined} script - defaults to 'DFLT'
     * @param {string|undefined} language - defaults to 'dlft'
     * @param {string} feature - 4-letter feature code
     * @param {number} lookupType - 1 to 9
     * @param {boolean=} create - forces the creation of the lookup table if it doesn't exist, with no subtables.
     * @return {LookupTable[]}
     */
    getLookupTables(script, language, feature, lookupType, create) {
        const featureTable = this.getFeatureTable(
            script,
            language,
            feature,
            create
        );
        /**
         * @type {Array<LookupTable>}
         */
        const tables = [];
        if (featureTable) {
            /**
             * @type {LookupTable}
             */
            let lookupTable;
            const lookupListIndexes = featureTable.lookupListIndexes;
            /**
             * @type {Array<LookupTable>}
             */
            const allLookups = this.font.tables[this.tableName].lookups;
            // lookupListIndexes are in no particular order, so use naive search.
            for (let i = 0; i < lookupListIndexes.length; i++) {
                lookupTable = allLookups[lookupListIndexes[i]];
                if (lookupTable.lookupType === lookupType) {
                    tables.push(lookupTable);
                } else if (
                    lookupTable.lookupType === 7 ||
                    lookupTable.lookupType === 9
                ) {
                    // Extension lookup (GSUB type 7 / GPOS type 9): the parser stores each subtable as
                    // { lookupType: innerType, extension: <inner subtable data> }. Collect subtables whose
                    // inner type matches and synthesize a plain lookup so consumers need no extension awareness.
                    const innerSubtables = lookupTable.subtables
                        .filter((sub) => sub.lookupType === lookupType)
                        .map((sub) => sub.extension);
                    if (innerSubtables.length > 0) {
                        tables.push(
                            Object.assign({}, lookupTable, {
                                lookupType,
                                subtables: innerSubtables
                            })
                        );
                    }
                }
            }
            if (tables.length === 0 && create) {
                lookupTable = {
                    lookupType: lookupType,
                    lookupFlag: 0,
                    subtables: [],
                    markFilteringSet: undefined
                };
                const index = allLookups.length;
                allLookups.push(lookupTable);
                lookupListIndexes.push(index);
                return [lookupTable];
            }
        }
        return tables;
    }

    /**
     * Find a glyph in a class definition table
     * https://docs.microsoft.com/en-us/typography/opentype/spec/chapter2#class-definition-table
     * @param {ClassDefTable} classDefTable - an OpenType Layout class definition table
     * @param {number} glyphIndex - the index of the glyph to find
     * @returns {number} -1 if not found
     */
    getGlyphClass(classDefTable, glyphIndex) {
        switch (classDefTable.format) {
            case 1: {
                if (
                    classDefTable.startGlyph <= glyphIndex &&
                    glyphIndex <
                        classDefTable.startGlyph + classDefTable.classes.length
                ) {
                    return classDefTable.classes[
                        glyphIndex - classDefTable.startGlyph
                    ];
                }
                return 0;
            }
            case 2: {
                const range = searchRange(classDefTable.ranges, glyphIndex);
                return range ? range.classId : 0;
            }
        }
    }

    /**
     * Find a glyph in a coverage table
     * https://docs.microsoft.com/en-us/typography/opentype/spec/chapter2#coverage-table
     * @param {CoverageTable} coverageTable - an OpenType Layout coverage table
     * @param {number} glyphIndex - the index of the glyph to find
     * @returns {number} -1 if not found
     */
    getCoverageIndex(coverageTable, glyphIndex) {
        switch (coverageTable.format) {
            case 1: {
                const index = binSearch(coverageTable.glyphs, glyphIndex);
                return index >= 0 ? index : -1;
            }
            case 2: {
                const range = searchRange(coverageTable.ranges, glyphIndex);
                return range ? range.index + glyphIndex - range.start : -1;
            }
        }
    }

    /**
     * Returns the list of glyph indexes of a coverage table.
     * Format 1: the list is stored raw
     * Format 2: compact list as range records.
     *
     * @param  {CoverageTable} coverageTable
     * @return {Array<number>}
     */
    expandCoverage(coverageTable) {
        if (coverageTable.format === 1) {
            return coverageTable.glyphs;
        } else {
            const glyphs = [];
            const ranges = coverageTable.ranges;
            for (let i = 0; i < ranges.length; i++) {
                const range = ranges[i];
                const start = range.start;
                const end = range.end;
                for (let j = start; j <= end; j++) {
                    glyphs.push(j);
                }
            }
            return glyphs;
        }
    }
}

export default Layout;
