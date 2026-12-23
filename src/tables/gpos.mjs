// The `GPOS` table contains kerning pairs, among other things.
// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos

import check from '../check.mjs';
import { Parser } from '../parse.mjs';
import table from '../table.mjs';

/**
 * @typedef GposTable1
 * @property {1} version
 * @property {Array<import('../typedefs.mjs').ScriptRecord>} scripts
 * @property {Array<import('../typedefs.mjs').FeatureRecord>} features
 * @property {import('../typedefs.mjs').LookupTable} lookups
 */

/**
 * @typedef GposTable2
 * @property {1.1} version
 * @property {Array<import('../typedefs.mjs').ScriptRecord>} scripts
 * @property {Array<import('../typedefs.mjs').FeatureRecord>} features
 * @property {import('../typedefs.mjs').LookupTable} lookups
 * @property {object} variations
 */

/**
 * @typedef {GposTable1|GposTable2} GposTable
 */

const subtableParsers = new Array(10); // subtableParsers[0] is unused

/**
 * Single adjustment - Adjust position of a single glyph
 * @see https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-1-single-adjustment-positioning-subtable
 * @this {Parser}
 */
subtableParsers[1] = function parseLookup1() {
    const start = this.offset + this.relativeOffset;
    const posformat = this.parseUShort();
    if (posformat === 1) {
        return {
            posFormat: 1,
            coverage: this.parsePointer(Parser.coverage),
            value: this.parseValueRecord()
        };
    } else if (posformat === 2) {
        return {
            posFormat: 2,
            coverage: this.parsePointer(Parser.coverage),
            values: this.parseValueRecordList()
        };
    }
    check.assert(
        false,
        '0x' +
            start.toString(16) +
            ': GPOS lookup type 1 format must be 1 or 2.'
    );
};

/**
 * Pair adjustment - Adjust position of a pair of glyphs
 * @see https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-2-pair-adjustment-positioning-subtable
 * @this {Parser}
 */
subtableParsers[2] = function parseLookup2() {
    const start = this.offset + this.relativeOffset;
    const posFormat = this.parseUShort();
    check.assert(
        posFormat === 1 || posFormat === 2,
        '0x' +
            start.toString(16) +
            `: GPOS lookup type 2 format must be 1 or 2. (actual ${posFormat})`
    );
    const coverage = this.parsePointer(Parser.coverage);
    const valueFormat1 = this.parseUShort();
    const valueFormat2 = this.parseUShort();
    if (posFormat === 1) {
        // Adjustments for Glyph Pairs
        return {
            posFormat: posFormat,
            coverage: coverage,
            valueFormat1: valueFormat1,
            valueFormat2: valueFormat2,
            pairSets: this.parseList(
                Parser.pointer(
                    Parser.list(function () {
                        return {
                            // pairValueRecord
                            secondGlyph: this.parseUShort(),
                            value1: this.parseValueRecord(valueFormat1),
                            value2: this.parseValueRecord(valueFormat2)
                        };
                    })
                )
            )
        };
    } else if (posFormat === 2) {
        const classDef1 = this.parsePointer(Parser.classDef);
        const classDef2 = this.parsePointer(Parser.classDef);
        const class1Count = this.parseUShort();
        const class2Count = this.parseUShort();
        return {
            // Class Pair Adjustment
            posFormat: posFormat,
            coverage: coverage,
            valueFormat1: valueFormat1,
            valueFormat2: valueFormat2,
            classDef1: classDef1,
            classDef2: classDef2,
            class1Count: class1Count,
            class2Count: class2Count,
            classRecords: this.parseList(
                class1Count,
                Parser.list(class2Count, function () {
                    return {
                        value1: this.parseValueRecord(valueFormat1),
                        value2: this.parseValueRecord(valueFormat2)
                    };
                })
            )
        };
    }
};

/**
 * Cursive attachment - Attach cursive glyphs
 * @see https://learn.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-3-cursive-attachment-positioning-subtable
 * @this {Parser}
 */
subtableParsers[3] = function parseLookup3() {
    const start = this.offset + this.relativeOffset;
    const posFormat = this.parseUShort();
    check.argument(
        posFormat === 1,
        'GPOS CursivePos subtable format must be 1'
    );
    const coverageOffset = this.parseOffset16();
    const entryExitCount = this.parseUShort();
    // Read all offsets first — they are relative to the start of this subtable
    const offsets = [];
    for (let i = 0; i < entryExitCount; i++) {
        offsets.push({
            entry: this.parseOffset16(),
            exit: this.parseOffset16()
        });
    }
    const coverage = coverageOffset
        ? new Parser(this.data, start + coverageOffset).parseCoverage()
        : null;
    const entryExitRecords = offsets.map((r) => ({
        entryAnchor: r.entry
            ? new Parser(this.data, start + r.entry).parseAnchor()
            : null,
        exitAnchor: r.exit
            ? new Parser(this.data, start + r.exit).parseAnchor()
            : null
    }));
    return { posFormat: 1, coverage, entryExitRecords };
};

/**
 * Mark-to-base attachment - Attach a combining mark to a base glyph
 * MarkBasePosFormat1: positions combining marks relative to base glyphs via anchor points.
 *
 * @see https://learn.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-4-mark-to-base-attachment-positioning-subtable
 * @this {Parser}
 */
subtableParsers[4] = function parseLookup4() {
    const format = this.parseUShort();
    check.argument(
        format === 1,
        'GPOS Lookup type 4 (MarkBasePos) only format 1 is supported.'
    );
    const markCoverage = this.parsePointer(Parser.coverage);
    const baseCoverage = this.parsePointer(Parser.coverage);
    const markClassCount = this.parseUShort();
    const markArray =
        this.parsePointer(
            Parser.recordList({
                markClass: Parser.uShort,
                anchor: Parser.pointer(this.parseAnchor)
            })
        ) || [];
    const baseArray =
        this.parsePointer(
            Parser.list(
                Parser.list(markClassCount, Parser.pointer(this.parseAnchor))
            )
        ) || [];

    return {
        posFormat: 1,
        markCoverage,
        baseCoverage,
        markClassCount,
        markArray,
        baseArray
    };
};

/**
 * Mark-to-ligature attachment - Attach a combining mark to a ligature
 * @this {Parser}
 */
subtableParsers[5] = function parseLookup5() {
    return { error: 'GPOS Lookup 5 not supported' };
};

/**
 * Mark-to-mark attachment	Attach a combining mark to another mark
 * @this {Parser}
 */
subtableParsers[6] = function parseLookup6() {
    return { error: 'GPOS Lookup 6 not supported' };
};

/**
 * Contextual positioning - Position one or more glyphs in context
 * @this {Parser}
 */
subtableParsers[7] = function parseLookup7() {
    return { error: 'GPOS Lookup 7 not supported' };
};

/**
 * Chained contexts positioning - Position one or more glyphs in chained context
 * @this {Parser}
 */
subtableParsers[8] = function parseLookup8() {
    return { error: 'GPOS Lookup 8 not supported' };
};

/**
 * Positioning extension - Extension mechanism for other positionings
 * @see https://learn.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-9-extension-positioning
 * @this {Parser}
 */
subtableParsers[9] = function parseLookup9() {
    const posFormat = this.parseUShort();
    check.argument(
        posFormat === 1,
        'GPOS Extension Positioning subtable format must be 1'
    );
    const extensionLookupType = this.parseUShort();
    const extensionOffset = this.parseULong();
    const extensionParser = new Parser(
        this.data,
        this.offset + extensionOffset
    );
    return {
        posFormat: 1,
        lookupType: extensionLookupType,
        extension: subtableParsers[extensionLookupType].call(extensionParser)
    };
};

/**
 * https://docs.microsoft.com/en-us/typography/opentype/spec/gpos
 *
 * @param {*} data
 * @param {*} start
 * @returns {GposTable}
 */
function parseGposTable(data, start) {
    start = start || 0;
    const p = new Parser(data, start);
    const tableVersion = p.parseVersion(1);
    check.argument(
        tableVersion === 1 || tableVersion === 1.1,
        'Unsupported GPOS table version ' + tableVersion
    );

    if (tableVersion === 1) {
        return {
            version: tableVersion,
            scripts: p.parseScriptList(),
            features: p.parseFeatureList(),
            lookups: p.parseLookupList(subtableParsers)
        };
    } else if (tableVersion === 1.1) {
        return {
            version: tableVersion,
            scripts: p.parseScriptList(),
            features: p.parseFeatureList(),
            lookups: p.parseLookupList(subtableParsers),
            variations: p.parseFeatureVariationsList()
        };
    }
}

// GPOS Writing //////////////////////////////////////////////
const subtableMakers = new Array(10);

function makeValueFormat(value) {
    if (!value) return 0;
    let valueFormat = 0;

    if (value.xPlacement !== undefined) {
        valueFormat |= 0x0001;
    }
    if (value.yPlacement !== undefined) {
        valueFormat |= 0x0002;
    }
    if (value.xAdvance !== undefined) {
        valueFormat |= 0x0004;
    }
    if (value.yAdvance !== undefined) {
        valueFormat |= 0x0008;
    }
    if (value.xPlaDevice !== undefined) {
        valueFormat |= 0x0010;
    }
    if (value.yPlaDevice !== undefined) {
        valueFormat |= 0x0020;
    }
    if (value.xAdvDevice !== undefined) {
        valueFormat |= 0x0040;
    }
    if (value.yAdvDevice !== undefined) {
        valueFormat |= 0x0080;
    }

    return valueFormat;
}

// The fields of a ValueRecord, in the order of their valueFormat bits.
// Every record in a subtable has the same fields, so a value that a record
// doesn't have is written as 0, and a missing device as a null offset.
function makeValueRecords(value, valueFormat, prefix = '') {
    value = value || {};
    const record = [];
    for (const [flag, name] of [
        [0x0001, 'xPlacement'],
        [0x0002, 'yPlacement'],
        [0x0004, 'xAdvance'],
        [0x0008, 'yAdvance']
    ]) {
        if (valueFormat & flag) {
            record.push({
                name: prefix + name,
                type: 'SHORT',
                value: value[name] || 0
            });
        }
    }
    // The offsets are relative to the table holding the record, which is where
    // the encoder measures them from.
    for (const [flag, name] of [
        [0x0010, 'xPlaDevice'],
        [0x0020, 'yPlaDevice'],
        [0x0040, 'xAdvDevice'],
        [0x0080, 'yAdvDevice']
    ]) {
        if (valueFormat & flag) {
            record.push({
                name: prefix + name,
                type: 'TABLE',
                value: makeDeviceTable(value[name])
            });
        }
    }
    return record;
}

function makeValueTable(value) {
    const valueFormat = makeValueFormat(value);
    return [{ name: 'valueFormat', type: 'USHORT', value: valueFormat }].concat(
        makeValueRecords(value, valueFormat)
    );
}

// SinglePosFormat2: valueFormat, valueCount, then the value records inline
// (no offset). Prefixes keep the field names unique within the subtable.
// The one valueFormat has to cover the fields used by any of the records.
function makeValuesTable(values) {
    const valueFormat = values.reduce(
        (format, value) => format | makeValueFormat(value),
        0
    );
    return [{ name: 'valueFormat', type: 'USHORT', value: valueFormat }].concat(
        table.recordList('value', values, (value, i) =>
            makeValueRecords(value, valueFormat, 'value' + i + '_')
        )
    );
}

// A null offset: the encoder writes 0 and no table data.
function makeNullTable() {
    return new table.Table('null', null);
}

// Device or VariationIndex table, depending on deltaFormat (see Parser.parseDevice).
// https://learn.microsoft.com/en-us/typography/opentype/spec/chapter2#device-and-variationindex-tables
function makeDeviceTable(device) {
    if (!device) return makeNullTable();
    if (device.deltaFormat === 0x8000) {
        return new table.Table('variationIndex', [
            { name: 'deltaSetOuterIndex', type: 'USHORT', value: device.outer },
            { name: 'deltaSetInnerIndex', type: 'USHORT', value: device.inner },
            { name: 'deltaFormat', type: 'USHORT', value: device.deltaFormat }
        ]);
    }
    return new table.Table(
        'device',
        [
            { name: 'startSize', type: 'USHORT', value: device.startSize },
            { name: 'endSize', type: 'USHORT', value: device.endSize },
            { name: 'deltaFormat', type: 'USHORT', value: device.deltaFormat }
        ].concat(
            device.deltaValues.map((value, i) => ({
                name: 'deltaValue' + i,
                type: 'USHORT',
                value
            }))
        )
    );
}

// https://learn.microsoft.com/en-us/typography/opentype/spec/gpos#anchor-tables
// A missing anchor (parsed as null) becomes a null offset.
function makeAnchorTable(anchor) {
    if (!anchor) return makeNullTable();
    const fields = [
        { name: 'anchorFormat', type: 'USHORT', value: anchor.format },
        { name: 'xCoordinate', type: 'SHORT', value: anchor.xCoordinate },
        { name: 'yCoordinate', type: 'SHORT', value: anchor.yCoordinate }
    ];
    if (anchor.format === 2) {
        fields.push({
            name: 'anchorPoint',
            type: 'USHORT',
            value: anchor.anchorPoint
        });
    } else if (anchor.format === 3) {
        fields.push(
            {
                name: 'xDevice',
                type: 'TABLE',
                value: makeDeviceTable(anchor.xDevice)
            },
            {
                name: 'yDevice',
                type: 'TABLE',
                value: makeDeviceTable(anchor.yDevice)
            }
        );
    }
    return new table.Table('anchor', fields);
}

subtableMakers[1] = function makeLookup1(subtable) {
    if (subtable.posFormat === 1) {
        return new table.Table(
            'subPositionTable',
            [
                {
                    name: 'posFormat',
                    type: 'USHORT',
                    value: subtable.posFormat
                },
                {
                    name: 'coverage',
                    type: 'TABLE',
                    value: new table.Coverage(subtable.coverage)
                }
            ].concat(makeValueTable(subtable.value))
        );
    } else if (subtable.posFormat === 2) {
        return new table.Table(
            'subPositionTable',
            [
                {
                    name: 'posFormat',
                    type: 'USHORT',
                    value: subtable.posFormat
                },
                {
                    name: 'coverage',
                    type: 'TABLE',
                    value: new table.Coverage(subtable.coverage)
                }
            ].concat(makeValuesTable(subtable.values))
        );
    }
    check.assert(
        false,
        subtable.posFormat + ': GPOS lookup type 1 format must be 1 or 2.'
    );
};

// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-2-pair-adjustment-positioning-subtable
/**
 * @this {Parser}
 */
subtableMakers[2] = function makeLookup2(subtable) {
    if (subtable.posFormat === 1) {
        // Adjustments for Glyph Pairs
        return new table.Table(
            'lookup2',
            [
                {
                    name: 'posFormat',
                    type: 'USHORT',
                    value: subtable.posFormat
                },
                {
                    name: 'coverage',
                    type: 'TABLE',
                    value: new table.Coverage(subtable.coverage)
                },
                {
                    name: 'valueFormat1',
                    type: 'USHORT',
                    value: subtable.valueFormat1
                },
                {
                    name: 'valueFormat2',
                    type: 'USHORT',
                    value: subtable.valueFormat2
                }
            ].concat(
                // pairSetCount, then one offset per PairSet table.
                table.tableList(
                    'pairSet',
                    subtable.pairSets,
                    function (pairSet) {
                        // PairSet: pairValueCount, then the PairValueRecords inline.
                        return new table.Table(
                            'pairSetTable',
                            table.recordList(
                                'pairValue',
                                pairSet,
                                function (entry, j) {
                                    // pairValueRecord
                                    return [
                                        {
                                            name: 'secondGlyph' + j,
                                            type: 'USHORT',
                                            value: entry.secondGlyph
                                        }
                                    ]
                                        .concat(
                                            makeValueRecords(
                                                entry.value1,
                                                subtable.valueFormat1,
                                                'value1_' + j + '_'
                                            )
                                        )
                                        .concat(
                                            makeValueRecords(
                                                entry.value2,
                                                subtable.valueFormat2,
                                                'value2_' + j + '_'
                                            )
                                        );
                                }
                            )
                        );
                    }
                )
            )
        );
    } else if (subtable.posFormat === 2) {
        const tt = [
            { name: 'posFormat', type: 'USHORT', value: subtable.posFormat },
            {
                name: 'coverage',
                type: 'TABLE',
                value: new table.Coverage(subtable.coverage)
            },
            {
                name: 'valueFormat1',
                type: 'USHORT',
                value: subtable.valueFormat1
            },
            {
                name: 'valueFormat2',
                type: 'USHORT',
                value: subtable.valueFormat2
            },
            {
                name: 'classDef1',
                type: 'TABLE',
                value: new table.ClassDef(subtable.classDef1)
            },
            {
                name: 'classDef2',
                type: 'TABLE',
                value: new table.ClassDef(subtable.classDef2)
            },
            {
                name: 'class1Count',
                type: 'USHORT',
                value: subtable.class1Count
            },
            {
                name: 'class2Count',
                type: 'USHORT',
                value: subtable.class2Count
            }
        ];
        // Class1Records follow inline: class1Count x class2Count Class2Records,
        // each just value1 then value2. No counts, no offsets, no glyph ids.
        for (let i = 0; i < subtable.classRecords.length; i++) {
            const class1Record = subtable.classRecords[i];
            for (let j = 0; j < class1Record.length; j++) {
                const class2Record = class1Record[j];
                const prefix = 'class' + i + '_' + j + '_';
                tt.push(
                    ...makeValueRecords(
                        class2Record.value1,
                        subtable.valueFormat1,
                        prefix + 'value1_'
                    ),
                    ...makeValueRecords(
                        class2Record.value2,
                        subtable.valueFormat2,
                        prefix + 'value2_'
                    )
                );
            }
        }
        return new table.Table('lookup2', tt);
    }
    throw new Error('unsupported posFormat');
};

// https://learn.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-3-cursive-attachment-positioning-subtable
/**
 * @this {Parser}
 */
subtableMakers[3] = function makeLookup3() {
    throw new Error('GPOS Lookup 3 not supported');
};

// https://learn.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-4-mark-to-base-attachment-positioning-subtable
// MarkBasePosFormat1: positions combining marks relative to base glyphs via anchor points.
/**
 * @this {Parser}
 */
subtableMakers[4] = function makeLookup4(sub) {
    return new table.Table('markBasePos', [
        { name: 'posFormat', type: 'USHORT', value: 1 },
        {
            name: 'markCoverage',
            type: 'TABLE',
            value: new table.Coverage(sub.markCoverage)
        },
        {
            name: 'baseCoverage',
            type: 'TABLE',
            value: new table.Coverage(sub.baseCoverage)
        },
        {
            name: 'markClassCount',
            type: 'USHORT',
            value: sub.markClassCount
        },
        {
            // MarkArray: markCount, then MarkRecords inline. Each record is
            // markClass + an offset (from the MarkArray start) to its anchor.
            name: 'markArray',
            type: 'TABLE',
            value: new table.Table(
                'markArray',
                table.recordList('mark', sub.markArray, function (mark, i) {
                    return [
                        {
                            name: 'markClass' + i,
                            type: 'USHORT',
                            value: mark.markClass
                        },
                        {
                            name: 'markAnchor' + i,
                            type: 'TABLE',
                            value: makeAnchorTable(mark.anchor)
                        }
                    ];
                })
            )
        },
        {
            // BaseArray: baseCount, then BaseRecords inline. Each record is
            // markClassCount offsets (from the BaseArray start) to anchors.
            name: 'baseArray',
            type: 'TABLE',
            value: new table.Table(
                'baseArray',
                table.recordList('base', sub.baseArray, function (anchors, i) {
                    return anchors.map(function (anchor, j) {
                        return {
                            name: 'baseAnchor' + i + '_' + j,
                            type: 'TABLE',
                            value: makeAnchorTable(anchor)
                        };
                    });
                })
            )
        }
    ]);
};

// Makers must return a table.Table. Anything else (a plain object or array)
// encodes as zero bytes and leaves a dangling offset, so unsupported types throw.
/**
 * @this {Parser}
 */
subtableMakers[5] = function makeLookup5() {
    return new table.Table('subtable', null);
};
/**
 * @this {Parser}
 */
subtableMakers[6] = function makeLookup6() {
    return new table.Table('subtable', null);
};
/**
 * @this {Parser}
 */
subtableMakers[7] = function makeLookup7() {
    throw new Error('GPOS Lookup 7 not supported');
};
/**
 * @this {Parser}
 */
subtableMakers[8] = function makeLookup8() {
    throw new Error('GPOS Lookup 8 not supported');
};

// https://learn.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-9-extension-positioning
// The wrapped subtable is reached through an Offset32, relative to this subtable.
// Note: encode.TABLE still writes the wrapped data straight after this subtable,
// so this doesn't let a GPOS table grow past the 16-bit offset limit.
subtableMakers[9] = function makeLookup9(subtable) {
    const extensionMaker = subtableMakers[subtable.lookupType];
    check.assert(
        subtable.lookupType !== 9 && !!extensionMaker,
        'Unable to write GPOS extension of lookup type ' + subtable.lookupType
    );
    return new table.Table('extensionPosTable', [
        { name: 'posFormat', type: 'USHORT', value: 1 },
        {
            name: 'extensionLookupType',
            type: 'USHORT',
            value: subtable.lookupType
        },
        {
            name: 'extension',
            type: 'TABLE32',
            value: extensionMaker(subtable.extension)
        }
    ]);
};

function makeGposTable(gpos) {
    return new table.Table('GPOS', [
        { name: 'majorVersion', type: 'USHORT', value: 0x1 },
        { name: 'minorVersion', type: 'USHORT', value: 0x0 },
        {
            name: 'scripts',
            type: 'TABLE',
            value: new table.ScriptList(gpos.scripts)
        },
        {
            name: 'features',
            type: 'TABLE',
            value: new table.FeatureList(gpos.features)
        },
        {
            name: 'lookups',
            type: 'TABLE',
            value: new table.LookupList(gpos.lookups, subtableMakers)
        }
    ]);
}

export default { parse: parseGposTable, make: makeGposTable };
