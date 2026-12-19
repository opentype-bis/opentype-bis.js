// Table metadata

import check from './check.mjs';
import { encode, sizeOf } from './types.mjs';

/**
 * @exports Table
 */
class Table {
    /**
     * @param {string} tableName
     * @param {Array=} fields
     * @param {Object=} options
     */
    constructor(tableName, fields, options) {
        if (fields && fields.length) {
            for (let i = 0; i < fields.length; i += 1) {
                const field = fields[i];
                this[field.name] = field.value;
            }
        }

        this.tableName = tableName;
        this.fields = fields;
        if (options) {
            const optionKeys = Object.keys(options);
            for (let i = 0; i < optionKeys.length; i += 1) {
                const k = optionKeys[i];
                const v = options[k];
                if (this[k] !== undefined) {
                    this[k] = v;
                }
            }
        }
    }

    /**
     * Encodes the table and returns an array of bytes
     * @return {Array}
     */
    encode() {
        return encode.TABLE(this);
    }

    /**
     * Get the size of the table.
     * @return {number}
     */
    sizeOf() {
        return sizeOf.TABLE(this);
    }
}

/**
 * @private
 */
function ushortList(itemName, list, count) {
    if (count === undefined) {
        count = list.length;
    }
    const fields = new Array(list.length + 1);
    fields[0] = { name: itemName + 'Count', type: 'USHORT', value: count };
    for (let i = 0; i < list.length; i++) {
        fields[i + 1] = { name: itemName + i, type: 'USHORT', value: list[i] };
    }
    return fields;
}

/**
 * @private
 */
function tableList(itemName, records, itemCallback) {
    const count = records.length;
    const fields = new Array(count + 1);
    fields[0] = { name: itemName + 'Count', type: 'USHORT', value: count };
    for (let i = 0; i < count; i++) {
        fields[i + 1] = {
            name: itemName + i,
            type: 'TABLE',
            value: itemCallback(records[i], i)
        };
    }
    return fields;
}

/**
 * @private
 */
function recordList(itemName, records, itemCallback) {
    const count = records.length;
    let fields = [];
    fields[0] = { name: itemName + 'Count', type: 'USHORT', value: count };
    for (let i = 0; i < count; i++) {
        fields = fields.concat(itemCallback(records[i], i));
    }
    return fields;
}

// Common Layout Tables

class Coverage extends Table {
    /**
     * @param {object} coverageTable
     */
    constructor(coverageTable) {
        if (coverageTable.format === 1) {
            super(
                'coverageTable',
                [{ name: 'coverageFormat', type: 'USHORT', value: 1 }].concat(
                    ushortList('glyph', coverageTable.glyphs)
                )
            );
        } else if (coverageTable.format === 2) {
            super(
                'coverageTable',
                [{ name: 'coverageFormat', type: 'USHORT', value: 2 }].concat(
                    recordList(
                        'rangeRecord',
                        coverageTable.ranges,
                        function (RangeRecord, i) {
                            return [
                                {
                                    name: 'startGlyphID' + i,
                                    type: 'USHORT',
                                    value: RangeRecord.start
                                },
                                {
                                    name: 'endGlyphID' + i,
                                    type: 'USHORT',
                                    value: RangeRecord.end
                                },
                                {
                                    name: 'startCoverageIndex' + i,
                                    type: 'USHORT',
                                    value: RangeRecord.index
                                }
                            ];
                        }
                    )
                )
            );
        } else throw new Error('Coverage format must be 1 or 2.');
    }
}

class ScriptList extends Table {
    constructor(scriptListTable) {
        super(
            'scriptListTable',
            recordList(
                'scriptRecord',
                scriptListTable,
                function (scriptRecord, i) {
                    const script = scriptRecord.script;
                    let defaultLangSys = script.defaultLangSys;
                    check.assert(
                        !!defaultLangSys,
                        'Unable to write GSUB: script ' +
                            scriptRecord.tag +
                            ' has no default language system.'
                    );
                    return [
                        {
                            name: 'scriptTag' + i,
                            type: 'TAG',
                            value: scriptRecord.tag
                        },
                        {
                            name: 'script' + i,
                            type: 'TABLE',
                            value: new Table(
                                'scriptTable',
                                [
                                    {
                                        name: 'defaultLangSys',
                                        type: 'TABLE',
                                        value: new Table(
                                            'defaultLangSys',
                                            [
                                                {
                                                    name: 'lookupOrder',
                                                    type: 'USHORT',
                                                    value: 0
                                                },
                                                {
                                                    name: 'reqFeatureIndex',
                                                    type: 'USHORT',
                                                    value: defaultLangSys.reqFeatureIndex
                                                }
                                            ].concat(
                                                ushortList(
                                                    'featureIndex',
                                                    defaultLangSys.featureIndexes
                                                )
                                            )
                                        )
                                    }
                                ].concat(
                                    recordList(
                                        'langSys',
                                        script.langSysRecords,
                                        function (langSysRecord, i) {
                                            const langSys =
                                                langSysRecord.langSys;
                                            return [
                                                {
                                                    name: 'langSysTag' + i,
                                                    type: 'TAG',
                                                    value: langSysRecord.tag
                                                },
                                                {
                                                    name: 'langSys' + i,
                                                    type: 'TABLE',
                                                    value: new Table(
                                                        'langSys',
                                                        [
                                                            {
                                                                name: 'lookupOrder',
                                                                type: 'USHORT',
                                                                value: 0
                                                            },
                                                            {
                                                                name: 'reqFeatureIndex',
                                                                type: 'USHORT',
                                                                value: langSys.reqFeatureIndex
                                                            }
                                                        ].concat(
                                                            ushortList(
                                                                'featureIndex',
                                                                langSys.featureIndexes
                                                            )
                                                        )
                                                    )
                                                }
                                            ];
                                        }
                                    )
                                )
                            )
                        }
                    ];
                }
            )
        );
    }
}

class FeatureList extends Table {
    /**
     * @param {Table} featureListTable
     */
    constructor(featureListTable) {
        super(
            'featureListTable',
            recordList(
                'featureRecord',
                featureListTable,
                function (featureRecord, i) {
                    const feature = featureRecord.feature;
                    return [
                        {
                            name: 'featureTag' + i,
                            type: 'TAG',
                            value: featureRecord.tag
                        },
                        {
                            name: 'feature' + i,
                            type: 'TABLE',
                            value: new Table(
                                'featureTable',
                                [
                                    {
                                        name: 'featureParams',
                                        type: 'USHORT',
                                        value: feature.featureParams
                                    }
                                ].concat(
                                    ushortList(
                                        'lookupListIndex',
                                        feature.lookupListIndexes
                                    )
                                )
                            )
                        }
                    ];
                }
            )
        );
    }
}

class LookupList extends Table {
    /**
     * @param {Table} lookupListTable
     * @param {object} subtableMakers
     */
    constructor(lookupListTable, subtableMakers) {
        super(
            'lookupListTable',
            tableList('lookup', lookupListTable, function (lookupTable) {
                let subtableCallback = subtableMakers[lookupTable.lookupType];
                check.assert(
                    !!subtableCallback,
                    'Unable to write GSUB lookup type ' +
                        lookupTable.lookupType +
                        ' tables.'
                );
                return new Table(
                    'lookupTable',
                    [
                        {
                            name: 'lookupType',
                            type: 'USHORT',
                            value: lookupTable.lookupType
                        },
                        {
                            name: 'lookupFlag',
                            type: 'USHORT',
                            value: lookupTable.lookupFlag
                        }
                    ].concat(
                        tableList(
                            'subtable',
                            lookupTable.subtables,
                            subtableCallback
                        ),
                        // Only present when the UseMarkFilteringSet flag is set
                        lookupTable.lookupFlag & 0x10
                            ? [
                                  {
                                      name: 'markFilteringSet',
                                      type: 'USHORT',
                                      value: lookupTable.markFilteringSet
                                  }
                              ]
                            : []
                    )
                );
            })
        );
    }
}

class ClassDef extends Table {
    /**
     * @param {object} classDefTable
     *
     * @see https://learn.microsoft.com/en-us/typography/opentype/spec/chapter2#class-definition-table
     */
    constructor(classDefTable) {
        if (!classDefTable) {
            super('classDefTable', null);
        } else if (classDefTable.format === 1) {
            super(
                'classDefTable',
                [
                    { name: 'classFormat', type: 'USHORT', value: 1 },
                    {
                        name: 'startGlyphID',
                        type: 'USHORT',
                        value: classDefTable.startGlyph
                    }
                ].concat(ushortList('glyph', classDefTable.classes))
            );
        } else if (classDefTable.format === 2) {
            super(
                'classDefTable',
                [{ name: 'classFormat', type: 'USHORT', value: 2 }].concat(
                    recordList(
                        'rangeRecord',
                        classDefTable.ranges,
                        function (RangeRecord, i) {
                            return [
                                {
                                    name: 'startGlyphID' + i,
                                    type: 'USHORT',
                                    value: RangeRecord.start
                                },
                                {
                                    name: 'endGlyphID' + i,
                                    type: 'USHORT',
                                    value: RangeRecord.end
                                },
                                {
                                    name: 'class' + i,
                                    type: 'USHORT',
                                    value: RangeRecord.classId
                                }
                            ];
                        }
                    )
                )
            );
        } else throw new Error('Class format must be 1 or 2.');
    }
}

// Record = same as Table, but inlined (a Table has an offset and its data is further in the stream)
// Don't use offsets inside Records (probable bug), only in Tables.
export default {
    Table,
    Record: Table,
    Coverage,
    ClassDef,
    ScriptList,
    FeatureList,
    LookupList,
    ushortList,
    tableList,
    recordList
};
