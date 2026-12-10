/** The two 30-second guides (made-up example family, captions on screen): building the tree by tapping, and filling
 *  in the family sheet. Shown side by side wherever an admin chooses how to add their family. */
const VIDEOS = {
  build: { src: '/guide/build-guide.mp4', poster: '/guide/build-guide-poster.jpg', label: '30-second guide, with captions on screen: how to build the tree by tapping' },
  sheet: { src: '/guide/sheet-guide.mp4', poster: '/guide/sheet-guide-poster.jpg', label: '30-second guide, with captions on screen: how to fill in the family sheet' },
} as const;

export function GuideVideo({ which }: { which: keyof typeof VIDEOS }) {
  const v = VIDEOS[which];
  return <video className="sheetguide-video" src={v.src} poster={v.poster} controls muted playsInline preload="none" aria-label={v.label} />;
}

/** both guides, each labelled with the way it explains */
export function GuideVideos() {
  return (
    <div className="guide-pair">
      <figure><GuideVideo which="build" /><figcaption><b>Build it here</b> · 30 seconds</figcaption></figure>
      <figure><GuideVideo which="sheet" /><figcaption><b>Use a spreadsheet</b> · 30 seconds</figcaption></figure>
    </div>
  );
}

/** How to fill in the family sheet: the codes in words, a picture of them and the template (with the video unless it's shown above). */
export function SheetGuide({ compact = false, video = true }: { compact?: boolean; video?: boolean }) {
  return (
    <div className={`sheetguide${compact ? ' compact' : ''}`}>
      {video && <GuideVideo which="sheet" />}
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
