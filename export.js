// The export buttons: the rows on screen, in the order they show, as a Markdown table on
// the clipboard or as a CSV file. Read the first time one of them is pressed (see
// script.js).
import { csvTable, markdownTable } from "./lib-export.js";

export const createExport = ({ byId, text, fill, state }) => {
  const copyMarkdown = async (rows) => {
    try {
      await navigator.clipboard.writeText(markdownTable(rows));
      byId("exportStatus").textContent = fill(text.copiedText, { count: rows.length });
    } catch {
      // Clipboard access is refused outside a secure page, or by the browser.
      byId("exportStatus").textContent = text.copyFailedText;
    }
  };

  // The CSV starts with a byte order mark, so a spreadsheet reads the names as UTF-8.
  const downloadCsv = (rows) => {
    const blob = new Blob(["\ufeff", csvTable(rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `unsolved-${state.handle.replace(/[^\w-]/g, "_") || "problems"}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return { copyMarkdown, downloadCsv };
};
