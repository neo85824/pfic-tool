import { execFileSync } from 'node:child_process'
import { inflateSync } from 'node:zlib'

/** Every cell of an .xlsx file, by sheet, read with openpyxl (a backend dependency). */
export function readWorkbook(xlsx: Buffer): Record<string, (string | number | null)[][]> {
  const script = `
import io, json, sys, openpyxl
book = openpyxl.load_workbook(io.BytesIO(sys.stdin.buffer.read()), data_only=True)
json.dump({s.title: [[c if isinstance(c, (int, float, str)) or c is None else str(c) for c in row]
                     for row in s.iter_rows(values_only=True)] for s in book}, sys.stdout)`
  return JSON.parse(
    execFileSync(process.env.PFIC_PYTHON || 'python3', ['-c', script], { input: xlsx, maxBuffer: 64 * 1024 * 1024 }).toString(),
  )
}

function ascii85(data: string): Buffer {
  const out: number[] = []
  let group: number[] = []
  const flush = (size: number) => {
    let n = 0
    for (let i = 0; i < 5; i++) n = n * 85 + (group[i] ?? 84)
    for (let i = 0; i < size; i++) out.push(Math.floor(n / 256 ** (3 - i)) % 256)
    group = []
  }
  for (const c of data.replace(/\s/g, '')) {
    if (c === '~') break
    if (c === 'z' && !group.length) out.push(0, 0, 0, 0)
    else if (group.push(c.charCodeAt(0) - 33) === 5) flush(4)
  }
  if (group.length) flush(group.length - 1)
  return Buffer.from(out)
}

/** The Latin-1 text of a PDF written by reportlab, in drawing order. */
export function readPdf(pdf: Buffer): string {
  const pages = [...pdf.toString('latin1').matchAll(/<<([^>]*?)>>\s*stream\r?\n([\s\S]*?)endstream/g)]
    .filter(([, dict]) => dict.includes('/ASCII85Decode') && dict.includes('/FlateDecode'))
    .map(([, , body]) => inflateSync(ascii85(body)).toString('latin1'))
  return pages
    .flatMap((page) => [...page.matchAll(/\(((?:\\.|[^\\()])*)\)\s*Tj/g)])
    .map(([, s]) => s.replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8))).replace(/\\(.)/g, '$1'))
    .join('\n')
}
