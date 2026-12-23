// The `GDEF` table contains various glyph properties
// https://docs.microsoft.com/en-us/typography/opentype/spec/gdef

import check from '../check.mjs';
import table from '../table.mjs';
import { Parser } from '../parse.mjs';

/**
 * @typedef GdefTable1
 * @property {1} version
 * @property {Array<import('../typedefs.mjs').ClassDefTable>} classDef
 * @property {any} attachList
 * @property {any} ligCaretList
 * @property {any} markAttachClassDef
 */

/**
 * @typedef GdefTable2
 * @property {1.2} version
 * @property {Array<import('../typedefs.mjs').ScriptRecord>} scripts
 * @property {Array<import('../typedefs.mjs').FeatureRecord>} features
 * @property {import('../typedefs.mjs').LookupTable} lookups
 * @property {object} variations
 */

/**
 * @typedef GdefTable3
 * @property {1.3} version
 * @property {Array<import('../typedefs.mjs').ScriptRecord>} scripts
 * @property {Array<import('../typedefs.mjs').FeatureRecord>} features
 * @property {import('../typedefs.mjs').LookupTable} lookups
 * @property {object} variations
 */

/**
 * @typedef {GdefTable1|GdefTable2} GdefTable
 */

var attachList = function () {
    return {
        coverage: this.parsePointer(Parser.coverage),
        attachPoints: this.parseList(Parser.pointer(Parser.uShortList))
    };
};

var caretValue = function () {
    var format = this.parseUShort();
    check.argument(
        format === 1 || format === 2 || format === 3,
        'Unsupported CaretValue table version.'
    );
    if (format === 1) {
        return { coordinate: this.parseShort() };
    } else if (format === 2) {
        return { pointindex: this.parseShort() };
    } else if (format === 3) {
        // Device / Variation Index tables unsupported
        return { coordinate: this.parseShort() };
    }
};

var ligGlyph = function () {
    return this.parseList(Parser.pointer(caretValue));
};

var ligCaretList = function () {
    return {
        coverage: this.parsePointer(Parser.coverage),
        ligGlyphs: this.parseList(Parser.pointer(ligGlyph))
    };
};

var markGlyphSets = function () {
    this.parseUShort(); // Version
    return this.parseList(Parser.pointer32(Parser.coverage));
};

/**
 * @param {*} data
 * @param {*} start
 * @returns {GdefTable}
 */
function parseGDEFTable(data, start) {
    start = start || 0;
    const p = new Parser(data, start);
    const tableVersion = p.parseVersion(1);
    check.argument(
        tableVersion === 1 || tableVersion === 1.2 || tableVersion === 1.3,
        'Unsupported GDEF table version.'
    );
    var gdef = {
        version: tableVersion,
        classDef: p.parsePointer(Parser.classDef), // glyphClassDef
        attachList: p.parsePointer(attachList),
        ligCaretList: p.parsePointer(ligCaretList),
        markAttachClassDef: p.parsePointer(Parser.classDef)
    };
    if (tableVersion >= 1.2) {
        gdef.markGlyphSets = p.parsePointer(markGlyphSets);
    }
    if (tableVersion >= 1.3) {
        gdef.itemVariationStore = p.parsePointer32(function () {
            return this.parseItemVariationStore();
        });
    }
    return gdef;
}
class AttachList extends table.Table {
    constructor(attachList) {
        super('attachList', attachList ? [] : null);
        console.log('writing GDEF AttachList is not supported');
    }
}

function makeCaretValue(c) {
    if (c.pointindex !== undefined)
        return new table.Table('caretValue', [
            { name: 'caretValueFormat', type: 'USHORT', value: 2 },
            {
                name: 'caretValuePointIndex',
                type: 'USHORT',
                value: c.pointindex
            }
        ]);
    return new table.Table('caretValue', [
        { name: 'caretValueFormat', type: 'USHORT', value: 1 },
        { name: 'coordinate', type: 'SHORT', value: c.coordinate }
    ]);
}
class LigCaretList extends table.Table {
    constructor(ligCaretList) {
        super(
            'ligCaretList',
            ligCaretList
                ? [
                      {
                          name: 'coverage',
                          type: 'TABLE',
                          value: new table.Coverage(ligCaretList.coverage)
                      }
                  ].concat(
                      table.tableList(
                          'ligGlyph',
                          ligCaretList.ligGlyphs,
                          function (carets) {
                              return new table.Table(
                                  'ligGlyphTable',
                                  table.tableList(
                                      'caretValue',
                                      carets,
                                      makeCaretValue
                                  )
                              );
                          }
                      )
                  )
                : null
        );
    }
}

// MarkGlyphSets: format, markGlyphSetCount, then one Offset32 per Coverage.
class MarkGlyphSets extends table.Table {
    constructor(sets) {
        super(
            'markGlyphSets',
            sets
                ? [{ name: 'format', type: 'USHORT', value: 1 }].concat(
                      table
                          .tableList('coverage', sets, function (coverage) {
                              return new table.Coverage(coverage);
                          })
                          .map(function (field) {
                              // tableList makes Offset16 fields; these are Offset32.
                              return field.type === 'TABLE'
                                  ? Object.assign({}, field, {
                                        type: 'TABLE32'
                                    })
                                  : field;
                          })
                  )
                : null
        );
    }
}

class MarkAttachClassDef extends table.Table {
    constructor(markAttachClassDef) {
        super('markAttachClassDef', markAttachClassDef ? [] : null);
        console.log('writing GDEF MarkAttachClassDef is not supported');
    }
}

function makeGDEFTable(gdef) {
    const fields = [
        {
            name: 'majorVersion',
            type: 'USHORT',
            value: Math.floor(gdef.version)
        },
        {
            name: 'minorVersion',
            type: 'USHORT',
            value: Math.round((gdef.version - Math.floor(gdef.version)) * 10)
        },
        {
            name: 'classDef',
            type: 'TABLE',
            value: new table.ClassDef(gdef.classDef)
        },
        {
            name: 'attachList',
            type: 'TABLE',
            value: new AttachList(gdef.attachList)
        },
        {
            name: 'ligCaretList',
            type: 'TABLE',
            value: new LigCaretList(gdef.ligCaretList)
        },
        {
            name: 'markAttachClassDef',
            type: 'TABLE',
            value: new MarkAttachClassDef(gdef.markAttachClassDef)
        }
    ];

    if (gdef.version >= 1.2)
        fields.push({
            name: 'markGlyphSets',
            type: 'TABLE',
            value: new MarkGlyphSets(gdef.markGlyphSets)
        });

    if (gdef.version >= 1.3)
        fields.push({
            name: 'itemVariationStore',
            type: 'TABLE32',
            value: new table.Table('itemVariationStore', null)
        });

    return new table.Table('GDEF', fields);
}

export default { parse: parseGDEFTable, make: makeGDEFTable };
