/* Ayik Loundry — Exporter CSV & Excel (.xlsx) tanpa dependensi eksternal */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.AyikExport = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const HEADERS = [
        'No',
        'Tanggal',
        'Nama Pelanggan',
        'Layanan',
        'Paket',
        'Berat / Qty',
        'Status',
        'Total Harga (Rp)'
    ];

    function formatDateId(dateValue) {
        if (!dateValue) return '-';
        const d = new Date(dateValue);
        if (Number.isNaN(d.getTime())) return '-';
        return d.toLocaleDateString('id-ID', {
            timeZone: 'Asia/Makassar',
            day: '2-digit',
            month: 'short',
            year: 'numeric'
        });
    }

    function formatBeratQty(order) {
        const namaLayanan = String(order && order.layanan ? order.layanan.nama_layanan : '').toLowerCase();
        const unit = namaLayanan === 'lain lain' ? 'pcs' : 'kg';
        const val = Number(order && order.berat_laundry);
        return (Number.isFinite(val) ? val : 0) + ' ' + unit;
    }

    function formatStatusDisplay(status) {
        if (status === 'Diambil') return 'Sudah Diambil';
        return String(status || '-');
    }

    function normalizeRows(orders) {
        const list = Array.isArray(orders) ? orders : [];
        let totalPendapatan = 0;
        const rows = list.map((o, i) => {
            const harga = Number(o.total_harga) || 0;
            totalPendapatan += harga;
            return {
                no: i + 1,
                tanggal: formatDateId(o.waktu_masuk),
                nama: String(o.nama_pelanggan || '-'),
                layanan: String(o.layanan ? o.layanan.nama_layanan : '-'),
                paket: String(o.paket ? o.paket.nama_paket : '-'),
                berat: formatBeratQty(o),
                status: formatStatusDisplay(o.status),
                harga
            };
        });
        return { rows, totalPendapatan };
    }

    // -----------------------------------------------------------------------
    // CSV (UTF-8 BOM + RFC 4180)
    // -----------------------------------------------------------------------
    function sanitizeSpreadsheetText(value) {
        const str = String(value ?? '');
        if (/^[=+\-@\t\r]/.test(str)) {
            return "'" + str;
        }
        return str;
    }

    function csvEscape(value, isNumeric = false) {
        const raw = isNumeric ? String(value ?? '') : sanitizeSpreadsheetText(value);
        if (/[",\r\n]/.test(raw)) {
            return '"' + raw.replace(/"/g, '""') + '"';
        }
        return raw;
    }

    function buildCsvContent(orders, meta = {}) {
        const { rows, totalPendapatan } = normalizeRows(orders);
        const lines = [];
        if (meta.periodLabel) {
            lines.push([csvEscape('Rekap Pendapatan Ayik Loundry'), csvEscape(meta.periodLabel)].join(','));
            lines.push('');
        }
        lines.push(HEADERS.map(csvEscape).join(','));
        for (const r of rows) {
            lines.push([
                csvEscape(r.no, true),
                csvEscape(r.tanggal),
                csvEscape(r.nama),
                csvEscape(r.layanan),
                csvEscape(r.paket),
                csvEscape(r.berat),
                csvEscape(r.status),
                csvEscape(r.harga, true)
            ].join(','));
        }
        lines.push([
            '', '', '', '', '', '',
            csvEscape('Total Pendapatan'),
            csvEscape(totalPendapatan, true)
        ].join(','));
        return '\uFEFF' + lines.join('\r\n') + '\r\n';
    }

    // -----------------------------------------------------------------------
    // OOXML Excel (.xlsx) — minimal valid ZIP (Store + CRC32)
    // -----------------------------------------------------------------------
    function xmlEscape(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;');
    }

    function colLetter(index) {
        let n = index + 1;
        let out = '';
        while (n > 0) {
            const rem = (n - 1) % 26;
            out = String.fromCharCode(65 + rem) + out;
            n = Math.floor((n - 1) / 26);
        }
        return out;
    }

    function cellStr(ref, val, styleId) {
        const sAttr = styleId ? ' s="' + styleId + '"' : '';
        return '<c r="' + ref + '" t="inlineStr"' + sAttr + '><is><t>' + xmlEscape(sanitizeSpreadsheetText(val)) + '</t></is></c>';
    }

    function cellNum(ref, num, styleId) {
        const sAttr = styleId ? ' s="' + styleId + '"' : '';
        return '<c r="' + ref + '"' + sAttr + '><v>' + (Number(num) || 0) + '</v></c>';
    }

    function buildWorksheetXml(orders, meta = {}) {
        const { rows, totalPendapatan } = normalizeRows(orders);
        const xmlRows = [];
        let rowNum = 1;

        if (meta.periodLabel) {
            xmlRows.push(
                '<row r="' + rowNum + '">' +
                cellStr('A' + rowNum, 'Rekap Pendapatan Ayik Loundry — ' + meta.periodLabel, 1) +
                '</row>'
            );
            rowNum += 2;
        }

        // Header row (style 1 = bold + subtle fill)
        xmlRows.push(
            '<row r="' + rowNum + '">' +
            HEADERS.map((h, i) => cellStr(colLetter(i) + rowNum, h, 1)).join('') +
            '</row>'
        );
        rowNum += 1;

        // Data rows
        for (const r of rows) {
            xmlRows.push(
                '<row r="' + rowNum + '">' +
                cellNum('A' + rowNum, r.no, 0) +
                cellStr('B' + rowNum, r.tanggal, 0) +
                cellStr('C' + rowNum, r.nama, 0) +
                cellStr('D' + rowNum, r.layanan, 0) +
                cellStr('E' + rowNum, r.paket, 0) +
                cellStr('F' + rowNum, r.berat, 0) +
                cellStr('G' + rowNum, r.status, 0) +
                cellNum('H' + rowNum, r.harga, 2) +
                '</row>'
            );
            rowNum += 1;
        }

        // Total Pendapatan footer row (style 3 = bold label, style 4 = bold currency)
        xmlRows.push(
            '<row r="' + rowNum + '">' +
            cellStr('G' + rowNum, 'Total Pendapatan', 3) +
            cellNum('H' + rowNum, totalPendapatan, 4) +
            '</row>'
        );

        const colWidths = [6, 16, 24, 18, 14, 14, 16, 20];
        const colsXml = '<cols>' + colWidths.map((w, i) =>
            '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'
        ).join('') + '</cols>';

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
            colsXml +
            '<sheetData>' + xmlRows.join('') + '</sheetData>' +
            '</worksheet>';
    }

    const CRC_TABLE = (function () {
        const table = new Uint32Array(256);
        for (let i = 0; i < 256; i++) {
            let c = i;
            for (let k = 0; k < 8; k++) {
                c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
            }
            table[i] = c >>> 0;
        }
        return table;
    })();

    function crc32(bytes) {
        let c = 0xffffffff;
        for (let i = 0; i < bytes.length; i++) {
            c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
        }
        return (c ^ 0xffffffff) >>> 0;
    }

    function utf8Bytes(str) {
        return new TextEncoder().encode(str);
    }

    function buildZip(entries) {
        const localParts = [];
        const centralParts = [];
        let offset = 0;

        for (const entry of entries) {
            const nameBytes = utf8Bytes(entry.name);
            const dataBytes = typeof entry.data === 'string' ? utf8Bytes(entry.data) : entry.data;
            const crc = crc32(dataBytes);

            const localHeader = new Uint8Array(30 + nameBytes.length);
            const lv = new DataView(localHeader.buffer);
            lv.setUint32(0, 0x04034b50, true);
            lv.setUint16(4, 20, true);
            lv.setUint16(6, 0, true);
            lv.setUint16(8, 0, true);
            lv.setUint16(10, 0, true);
            lv.setUint16(12, 0, true);
            lv.setUint32(14, crc, true);
            lv.setUint32(18, dataBytes.length, true);
            lv.setUint32(22, dataBytes.length, true);
            lv.setUint16(26, nameBytes.length, true);
            lv.setUint16(28, 0, true);
            localHeader.set(nameBytes, 30);

            localParts.push(localHeader, dataBytes);

            const centralHeader = new Uint8Array(46 + nameBytes.length);
            const cv = new DataView(centralHeader.buffer);
            cv.setUint32(0, 0x02014b50, true);
            cv.setUint16(4, 20, true);
            cv.setUint16(6, 20, true);
            cv.setUint16(8, 0, true);
            cv.setUint16(10, 0, true);
            cv.setUint16(12, 0, true);
            cv.setUint16(14, 0, true);
            cv.setUint32(16, crc, true);
            cv.setUint32(20, dataBytes.length, true);
            cv.setUint32(24, dataBytes.length, true);
            cv.setUint16(28, nameBytes.length, true);
            cv.setUint16(30, 0, true);
            cv.setUint16(32, 0, true);
            cv.setUint16(34, 0, true);
            cv.setUint16(36, 0, true);
            cv.setUint32(38, 0, true);
            cv.setUint32(42, offset, true);
            centralHeader.set(nameBytes, 46);
            centralParts.push(centralHeader);

            offset += localHeader.length + dataBytes.length;
        }

        const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
        const eocd = new Uint8Array(22);
        const ev = new DataView(eocd.buffer);
        ev.setUint32(0, 0x06054b50, true);
        ev.setUint16(4, 0, true);
        ev.setUint16(6, 0, true);
        ev.setUint16(8, entries.length, true);
        ev.setUint16(10, entries.length, true);
        ev.setUint32(12, centralSize, true);
        ev.setUint32(16, offset, true);
        ev.setUint16(20, 0, true);

        const totalLen = offset + centralSize + eocd.length;
        const out = new Uint8Array(totalLen);
        let pos = 0;
        for (const p of localParts) { out.set(p, pos); pos += p.length; }
        for (const p of centralParts) { out.set(p, pos); pos += p.length; }
        out.set(eocd, pos);
        return out;
    }

    function buildXlsxUint8Array(orders, meta = {}) {
        const sheetName = String(meta.sheetName || 'Riwayat & Rekap').slice(0, 31).replace(/[\\/?*\[\]:]/g, ' ');
        const contentTypes =
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
            '<Default Extension="xml" ContentType="application/xml"/>' +
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
            '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
            '</Types>';

        const rootRels =
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
            '</Relationships>';

        const workbook =
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
            '<sheets><sheet name="' + xmlEscape(sheetName) + '" sheetId="1" r:id="rId1"/></sheets>' +
            '</workbook>';

        const workbookRels =
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
            '</Relationships>';

        // Styles: 0=normal, 1=bold header with fill, 2=currency (#,##0), 3=bold total label, 4=bold currency
        const styles =
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
            '<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;Rp &quot;#,##0"/></numFmts>' +
            '<fonts count="2">' +
            '<font><sz val="11"/><name val="Calibri"/></font>' +
            '<font><b/><sz val="11"/><name val="Calibri"/></font>' +
            '</fonts>' +
            '<fills count="3">' +
            '<fill><patternFill patternType="none"/></fill>' +
            '<fill><patternFill patternType="gray125"/></fill>' +
            '<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>' +
            '</fills>' +
            '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
            '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
            '<cellXfs count="5">' +
            '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
            '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
            '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
            '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
            '<xf numFmtId="164" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1"/>' +
            '</cellXfs>' +
            '</styleSheet>';

        const worksheet = buildWorksheetXml(orders, meta);

        return buildZip([
            { name: '[Content_Types].xml', data: contentTypes },
            { name: '_rels/.rels', data: rootRels },
            { name: 'xl/workbook.xml', data: workbook },
            { name: 'xl/_rels/workbook.xml.rels', data: workbookRels },
            { name: 'xl/styles.xml', data: styles },
            { name: 'xl/worksheets/sheet1.xml', data: worksheet }
        ]);
    }

    function triggerDownload(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            a.remove();
            URL.revokeObjectURL(url);
        }, 100);
    }

    function downloadCsv(orders, filename, meta = {}) {
        const csv = buildCsvContent(orders, meta);
        triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), filename);
    }

    function downloadXlsx(orders, filename, meta = {}) {
        const bytes = buildXlsxUint8Array(orders, meta);
        triggerDownload(
            new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
            filename
        );
    }

    return {
        HEADERS,
        buildCsvContent,
        buildXlsxUint8Array,
        downloadCsv,
        downloadXlsx
    };
}));
