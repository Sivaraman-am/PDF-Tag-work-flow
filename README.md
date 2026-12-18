# PDF Tag Editor

Browser-only tool: **upload a PDF → auto-detect tags → review and edit → export an accessible tagged PDF.**
No backend; the PDF never leaves the user's machine.

## Run

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static site in dist/ (host anywhere)
```

## Workflow

1. **Upload** – drop a born-digital PDF.
2. **Auto-tagging** (`src/lib/detect.js`) – text is grouped into lines, then into H1–H3 (by font size), P, List (bullets/numbers),
   Table (rows with 3+ column gaps) and Figure (images found in the operator list).
3. **Review** – tag tree (left), page with highlighted boxes (centre), editor (right).
   Change type, edit alt text, toggle table header row, merge with next tag, Accept (A) / Skip (S), arrow keys to move.
4. **Export** – tagged PDF, plus tags as JSON or CSV.

## How the tagged PDF is written (`src/lib/exportTagged.js`, `src/lib/pdfContent.js`)

- Each page's content stream is tokenised. Every text-showing operator is wrapped in `/<role> <</MCID n>> BDC … EMC`
  according to which tag box contains its start position. Everything else painted on the page is wrapped as `/Artifact`.
- A structure tree is built with pdf-lib: `Document > H1/H2/H3/P/Figure/L>LI>LBody/Table>TR>TH|TD`,
  with `ParentTree`, `StructParents`, `MarkInfo`, `Lang`, title and `DisplayDocTitle`.
- Old tags are replaced.

## Known limitations (good next tasks)

- Single-column reading order only (tags are sorted top to bottom).
- Table cells are guessed from horizontal gaps; no row/column spans.
- Text or images inside form XObjects are not reached (they are not tagged; images are matched only when painted by a top-level `Do`).
- Assumes unrotated pages. Links, form fields and annotations are not tagged.
- Encrypted PDFs, scanned PDFs (no text layer) are not supported.
- Not validated against PDF/UA automatically. Check output with Acrobat's Accessibility Checker, PAC, or veraPDF.

## Layout

```
src/
  App.jsx                 state + workflow
  components/             UploadScreen, TagTree, PageViewer, TagEditor, ExportPanel
  lib/pdfjs.js            pdf.js worker setup
  lib/detect.js           auto-tagging
  lib/pdfContent.js       content-stream tokenizer + re-tagger
  lib/exportTagged.js     structure tree + JSON/CSV export
```
