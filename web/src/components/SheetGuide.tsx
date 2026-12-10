/** How to fill in the family sheet: a 30-second captioned video (made-up example family), the codes in one picture,
 *  and the template. Used on Set up your family, Build the tree and the welcome sheet. */
export function SheetGuide({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`sheetguide${compact ? ' compact' : ''}`}>
      <video className="sheetguide-video" src="/guide/sheet-guide.mp4" poster="/guide/sheet-guide-poster.jpg" controls muted playsInline preload="none"
        aria-label="30-second guide, with captions on screen: how to fill in the family sheet" />
      {!compact && <>
        <h4>How the sheet links people.</h4>
        <ul className="sheetguide-codes">
          <li><b>ID</b>: a short code for each person, such as <code>P001</code>. Any unique code works.</li>
          <li><b>Spouse</b>: the husband’s or wife’s ID. Writing it on one of the two rows is enough.</li>
          <li><b>Father</b> and <b>Mother</b>: the parents’ IDs, on the child’s row.</li>
          <li>Everyone you link to needs their own row, including those who married in.</li>
        </ul>
        <a className="tlink" href="/guide/sheet-codes.png" target="_blank" rel="noopener">See the codes in one picture</a>
      </>}
      <div className="ctas left">
        <a className="pill small" href="/templates/family-tree-template.xlsx" download>Download the template</a>
        <a className="tlink" href="/templates/sample-family.xlsx" download>See a filled-in example</a>
      </div>
    </div>
  );
}
