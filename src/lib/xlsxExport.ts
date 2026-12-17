import { FormDef, FormResponse, Payment } from "./types";
import { summarise } from "./sheets";

/**
 * Formatted .xlsx export from the FormBanao dashboard (second workspace).
 * Multiple tabs, styled/frozen/filtered headers, widths, formats,
 * conditional formatting, summary formulas, print settings.
 */
export async function exportFormattedXlsx(form: FormDef, responses: FormResponse[], payments: Payment[]) {
  const ExcelJS = (await import("exceljs/dist/exceljs.min.js")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "FormBanao AI";
  const navy = "171A35", purple = "6655D9";

  const styleHeader = (ws: import("exceljs").Worksheet, count: number) => {
    const row = ws.getRow(1);
    row.height = 24;
    for (let c = 1; c <= count; c++) {
      const cell = row.getCell(c);
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: navy } };
      cell.font = { bold: true, color: { argb: "FFFFFF" } };
      cell.alignment = { vertical: "middle", wrapText: true };
    }
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: count } };
    (ws.properties as unknown as { pageSetUpPr: object }).pageSetUpPr = { fitToPage: true };
    ws.pageSetup = { orientation: "landscape", fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
    (ws as unknown as { printTitleRow: string }).printTitleRow = "1:1";
  };

  // Responses
  const visible = form.fields.filter((f) => f.type !== "payment");
  const ws = wb.addWorksheet("Responses");
  const headers = ["Response ID", "Submitted at", ...visible.map((f) => f.label), "Payment status", "Order ID", "Payment ID", "Amount (INR)", "Status", "Notes"];
  ws.addRow(headers);
  responses.forEach((r) => {
    const pay = payments.find((p) => p.paymentId === r.paymentId);
    ws.addRow([
      r.id, new Date(r.submittedAt), ...visible.map((f) => r.answers[f.id] ?? ""),
      pay?.status ?? "", pay?.orderId ?? "", pay?.paymentId ?? "", pay?.amount ?? "",
      r.status, r.notes,
    ]);
  });
  ws.columns = headers.map((h, i) => ({ width: i === 0 ? 20 : i === 1 ? 19 : Math.min(34, Math.max(15, h.length + 5)) }));
  ws.getColumn(2).numFmt = "dd-mmm-yyyy hh:mm";
  ws.getColumn(headers.length - 2).numFmt = '"₹"#,##0';
  styleHeader(ws, headers.length);
  const statusCol = headers.length - 1;
  ws.addConditionalFormatting({
    ref: `${ws.getColumn(statusCol).letter}2:${ws.getColumn(statusCol).letter}${Math.max(2, responses.length + 1)}`,
    rules: [
      { type: "cellIs", operator: "equal", formulae: ['"Converted"'], priority: 1, style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: "D9F2D9" } } } },
      { type: "cellIs", operator: "equal", formulae: ['"Rejected"'], priority: 2, style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: "F8D7D7" } } } },
    ],
  });

  // Summary with live formulas referencing the other tabs
  const sum = wb.addWorksheet("Summary");
  const s = summarise(form, responses, payments);
  sum.addRows([
    ["Metric", "Value"],
    ["Form", form.title],
    ["Total responses", { formula: "COUNTA(Responses!A2:A10000)" }],
    ["Paid payments", { formula: 'COUNTIF(Payments!F2:F10000,"paid")' }],
    ["Payment total (INR)", { formula: 'SUMIF(Payments!F2:F10000,"paid",Payments!D2:D10000)' }],
    ["Average rating", s.averageRating ?? "—"],
    ["Converted rate %", s.conversionRate],
    ...Object.entries(s.byStatus).map(([k, v]) => [`Status: ${k}`, v]),
  ]);
  sum.columns = [{ width: 30 }, { width: 34 }];
  sum.getCell("B5").numFmt = '"₹"#,##0';
  styleHeader(sum, 2);

  // Payments
  const pay = wb.addWorksheet("Payments");
  const pHeaders = ["Payment ID", "Order ID", "Response ID", "Amount (INR)", "Method", "Status", "Simulated", "Created at"];
  pay.addRow(pHeaders);
  payments.forEach((p) => pay.addRow([p.paymentId, p.orderId, p.responseId ?? responses.find(r => r.paymentId === p.paymentId)?.id ?? "", p.amount, p.method, p.status, p.simulated ? "Yes (local)" : "No", new Date(p.createdAt)]));
  pay.columns = pHeaders.map((h) => ({ width: Math.max(16, h.length + 5) }));
  pay.getColumn(4).numFmt = '"₹"#,##0';
  pay.getColumn(8).numFmt = "dd-mmm-yyyy hh:mm";
  styleHeader(pay, pHeaders.length);
  pay.addConditionalFormatting({
    ref: `F2:F${Math.max(2, payments.length + 1)}`,
    rules: [
      { type: "cellIs", operator: "equal", formulae: ['"paid"'], priority: 1, style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: "D9F2D9" } } } },
      { type: "cellIs", operator: "equal", formulae: ['"failed"'], priority: 2, style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: "F8D7D7" } } } },
    ],
  });
  // Accent tab colours
  ws.properties.tabColor = { argb: purple }; sum.properties.tabColor = { argb: navy }; pay.properties.tabColor = { argb: "0E7C66" };

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `${form.slug}-formbanao-export.xlsx`; a.click();
  URL.revokeObjectURL(url);
}
