/**
 * PosterPreview.tsx on the web: the same document in a frame of its own, whose styles stay there.
 * Sandboxed: no script, navigation nor form. Its origin stays the app's, without which the browser
 * refuses it the app's fonts (report-fonts.web.ts).
 */
export function PosterPreview({ html }: { html: string }) {
  return (
    <iframe
      srcDoc={html}
      sandbox="allow-same-origin"
      tabIndex={-1}
      aria-hidden
      style={{ width: "100%", height: "100%", border: 0, display: "block", pointerEvents: "none" }}
      data-testid="poster-preview"
    />
  );
}
