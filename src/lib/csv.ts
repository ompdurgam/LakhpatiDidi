const quote = (cell: string | number) => `"${String(cell).replace(/"/g, '""')}"`

/** Builds RFC-4180 CSV text with optional line ending. */
export function buildCsv(
  headers: string[],
  rows: (string | number)[][],
  lineEnding = "\r\n",
): string {
  return [headers, ...rows].map((line) => line.map(quote).join(",")).join(lineEnding)
}

/** Downloads rows as a UTF-8 BOM CSV file so Excel opens Hindi text cleanly. */
export function downloadCsv(
  fileName: string,
  headers: string[],
  rows: (string | number)[][],
  lineEnding = "\r\n",
) {
  const csv = buildCsv(headers, rows, lineEnding)
  const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }))
  const link = Object.assign(document.createElement("a"), { href: url, download: fileName })
  link.click()
  URL.revokeObjectURL(url)
}
