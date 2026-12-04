/** Shown for any address the website doesn't know (an old or mistyped link). */
export default function NotFound() {
  return (
    <div className="wrap">
      <section className="hero-r reveal" style={{ paddingTop: 60, textAlign: 'center' }}>
        <h2 className="headline">This page isn’t here.</h2>
        <p className="subhead">The link may be old or mistyped. Everything else is just where you left it.</p>
        <p style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 24 }}>
          <a className="btn primary" href="#/">Go to Home</a>
          <a className="btn" href="#/tree">Family tree</a>
          <a className="btn" href="#/help">Help</a>
        </p>
      </section>
    </div>
  );
}
