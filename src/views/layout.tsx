import type { FC, PropsWithChildren } from 'hono/jsx';
import { raw } from 'hono/html';

export const Layout: FC<PropsWithChildren<{ title: string }>> = ({ title, children }) => (
  <>
    {raw('<!DOCTYPE html>')}
    <html lang="en">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width,initial-scale=1" />
      <title>{title}</title>
      <style>{`
        :root { color-scheme: light dark; }
        body { font: 16px/1.5 system-ui, sans-serif; max-width: 60rem; margin: 2rem auto; padding: 0 1rem; }
        h1 { font-size: 1.5rem; }
        h2 { font-size: 1.3rem; padding: 0 0 .3ex; border-bottom: 1px solid #ccc; }
        h3 { font-size: 1.1rem; }
        h2, h3 { margin: 4ex 0 1ex; }
        .highlight { display: inline-block; padding: 0 2px; background: #ff8; }
        label { display: block; margin: 1rem 0 .25rem; font-weight: 600; }
        input[type=email], textarea, select { width: 100%; padding: .5rem; box-sizing: border-box; }
        input[type=range] { width: 100%; margin: .75rem 0 0; }
        .slider-legend { display: flex; justify-content: space-between; margin: .1rem 0 0; }
        .slider-legend span { font-size: .7rem; text-transform: uppercase; color: #777; line-height: 1.2; }
        .slider-legend span + span { text-align: right; }
        .row { display: flex; justify-content: space-between; align-items: baseline; }
        .muted { color: #777; }
        .note { background: rgba(127,127,127,.12); border-radius: .5rem; padding: .75rem 1rem; }
        .privacy { padding-top: .5rem; margin-top: 2rem; border-top: 1px #bbb solid; }
        .field { background: rgba(127,127,127,.12); border-radius: .5rem; padding: .25rem 1.5rem .5rem; margin: 1rem 0; }
        .field > p:last-child { margin-bottom: 0; }
        .q { font-weight: 600; margin: 1rem 0 .25rem; }
        .choices { margin: .75rem 0 1rem; }
        .choices label { display: block; font-weight: 400; margin: .15rem 0; cursor: pointer; }
        .choices input { width: auto; margin-right: .5rem; }
        button { padding: .5rem 1rem; cursor: pointer; margin-top: 1rem; }
        table { border-collapse: collapse; width: 100%; font-size: .8rem; }
        thead tr:last-child { border-bottom: 2px solid #000; }
        tfoot tr:first-child { border-top: 2px solid #000; }
        tfoot tr:last-child { border-bottom: none; }
        th, td { text-align: left; padding: .8rem .4rem; border-bottom: 1px solid rgba(127,127,127,.3); }
        th { vertical-align: top; }
        td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
        th.vr-h { font-size: .7rem; font-weight: 600; vertical-align: bottom; }
        .hint { position: relative; cursor: help; border-bottom: 1px dotted currentColor; }
        .hint:focus { outline: none; }
        .hint .tip {
          position: absolute; top: 100%; left: 0; z-index: 10;
          display: none; width: max-content; max-width: 15rem;
          margin-top: .4rem; padding: .5rem .6rem;
          font-size: .75rem; font-weight: 400; line-height: 1.4; text-align: left; white-space: normal;
          color: #fff; background: #333; border-radius: .4rem; box-shadow: 0 1px 6px rgba(0,0,0,.35);
        }
        .hint.right .tip { left: auto; right: 0; }
        .hint:hover .tip, .hint:focus .tip, .hint:focus-within .tip { display: block; }
        .fte-dist { margin: .5rem 0 1.5rem; max-width: 32rem; }
        .fte-row { display: grid; grid-template-columns: 4.5rem 1fr 2rem; align-items: center; gap: .5rem; margin: .3rem 0; }
        .fte-label { text-align: right; font-size: .8rem; font-variant-numeric: tabular-nums; }
        .fte-bar { height: 1.2rem; min-width: 2px; background: #69c; border-radius: .2rem; }
        .fte-count { font-size: .8rem; font-variant-numeric: tabular-nums; }
        .offers { list-style: none; padding: 0; max-width: 46rem; }
        .offers li { padding: .5rem 0; border-bottom: 1px solid rgba(127,127,127,.3); }
        .offer-fte { font-weight: 600; font-variant-numeric: tabular-nums; }
        .offer-note { color: #555; }
        .ok { color: #2a8; } .short { color: #c63; } .error { color: #c33; }
        .footer { color: #777; text-align: right; }
        .prose { max-width: 46rem; }
        .prose > p:first-child > strong:only-child { font-size: 1.4rem; }
        .prose p { margin: 1rem 0; }
        .prose ul { margin: .5rem 0 1rem; padding-left: 1.5rem; }
        .prose li { margin: .25rem 0; }
        .prose a { word-break: break-word; }
      `}</style>
    </head>
    <body>
      {children}
    </body>
    </html>
  </>
);
