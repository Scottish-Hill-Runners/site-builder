import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  markdownRehypePlugins,
  remarkInlineHtmlOnly,
} from '../src/lib/markdown-html';

test('Markdown headings have safe, unique anchors that links can target', () => {
  const html = renderToStaticMarkup(
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkInlineHtmlOnly]}
      rehypePlugins={markdownRehypePlugins}
    >
      {
        '[Photos](/info/FAQs#user-content-i-have-some-photos-to-share)\n\n[Here](#user-content-location)\n\n## I have some photos to share\n\n## I have some photos to share\n\n## Hello, *hills*!\n\n## location'
      }
    </ReactMarkdown>
  );
  const dom = new JSDOM(html);
  try {
    const { document } = dom.window;
    assert.equal(
      document.querySelector('a')?.getAttribute('href'),
      '/info/FAQs#user-content-i-have-some-photos-to-share'
    );
    assert.equal(
      document.querySelectorAll('a')[1]?.getAttribute('href'),
      '#user-content-location'
    );
    assert.deepEqual(
      [...document.querySelectorAll('h2')].map((heading) => heading.id),
      [
        'user-content-i-have-some-photos-to-share',
        'user-content-i-have-some-photos-to-share-1',
        'user-content-hello-hills',
        'user-content-location',
      ]
    );
    assert.ok(
      document.getElementById('user-content-i-have-some-photos-to-share')
    );
  } finally {
    dom.window.close();
  }
});
