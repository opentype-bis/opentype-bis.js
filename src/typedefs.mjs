/**
 * @typedef CoverageRange
 * @property {number} start
 * @property {number} end
 * @property {number} index
 */

/**
 * @typedef CoverageTable1
 * @property {1} format
 * @property {Array<number>} glyphs
 */

/**
 * @typedef CoverageTable2
 * @property {2} format
 * @property {Array<CoverageRange>} ranges
 */

/**
 * @typedef {CoverageTable1|CoverageTable2} CoverageTable
 */

/**
 * @typedef LangSys
 * @property {number} reserved
 * @property {number} reqFeatureIndex
 * @property {Array<number>} featureIndexes
 */

/**
 * @typedef LangSys2
 * @property {number} reserved
 * @property {number} reqFeatureIndex
 * @property {Array<number>} featureIndexes
 * @property {LangSys} langSys
 */

/**
 * @typedef LangSysRecord
 * @property {string} tag
 * @property {LangSys} langSys;
 */

/**
 * @typedef ScriptTable
 * @property {LangSys} defaultLangSys
 * @property {Array<LangSysRecord>} langSysRecords
 */

/**
 * @typedef ScriptRecord
 * @property {string} tag
 * @property {ScriptTable} script
 */

/**
 * @typedef LayoutRecord
 * @property {Array<ScriptRecord>} scripts
 */

/**
 * @typedef RangeRecord
 * @property {number} start
 * @property {number} end
 * @property {number} classId
 */

/**
 * @typedef ClassDefFormat1
 * @property {1} format
 * @property {number} startGlyph First glyph ID assigned to a class.
 * @property {Array<number>|undefined} classes classValues
 */

/**
 * @typedef ClassDefFormat2
 * @property {2} format
 * @property {Array<RangeRecord>|undefined} ranges
 */

/**
 * @typedef {ClassDefFormat1|ClassDefFormat2} ClassDefTable
 */

/**
 * @typedef LookupTable
 * @property {number} lookupType
 * @property {number} lookupFlag
 * @property {Array<object>} subtables
 * @property {Array<number>} markFilteringSet
 */

/**
 * @typedef FeatureItem
 * @property {number} params featureParams
 * @property {Array<number>} lookupListIndexes
 */

/**
 * @typedef FeatureRecord
 * @property {string} tag
 * @property {FeatureItem} feature
 */

/**
 * @typedef FeatureListItem
 * @property {string} tag
 * @property {FeatureItem} feature
 */
