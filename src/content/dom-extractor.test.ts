import { describe, expect, it } from 'vitest';
import { extractDocument, MAX_UNIT_LENGTH } from './dom-extractor';

describe('DOM extraction', () => {
  it('extracts readable blocks but skips code and form controls', () => {
    document.body.innerHTML = '<main><p>Hello world</p><pre>do not translate</pre><input value="Ignore me" /></main>';
    const result = extractDocument();
    expect(result.units.map((unit) => unit.text)).toEqual(['Hello world']);
  });

  it('starts with the paper and skips repeated navigation and entire tables', () => {
    document.body.innerHTML = `
      <nav><li>Section 1</li></nav>
      <article class="ltx_document">
        <h1>Paper title</h1><p>Abstract text</p>
        <nav><li>Section 1</li></nav>
        <table><tr><th>Time</th><td>12.3 ± 0.4</td></tr></table>
      </article>`;
    expect(extractDocument().units.map(unit => unit.text)).toEqual(['Paper title', 'Abstract text']);
  });

  it('keeps nested table content out of requests, including when using a fallback container', () => {
    document.body.innerHTML = '<main>Table 1 compares the trajectories.' +
      '<table><thead><tr><th>Constraints</th></tr></thead>' +
      '<tbody><tr><td><p>Starts with non-zero velocity.</p></td></tr></tbody></table>' +
      '<div role="table"><div role="row"><div role="cell"><p>All timesteps</p></div></div></div></main>';
    expect(extractDocument().units.map(unit => unit.text)).toEqual(['Table 1 compares the trajectories.']);
  });

  it('splits very long blocks into renderable units', () => {
    document.body.innerHTML = `<p>${'word '.repeat(MAX_UNIT_LENGTH)}</p>`;
    const result = extractDocument();
    expect(result.units.length).toBeGreaterThan(1);
    expect(result.units[0].text.length).toBeLessThanOrEqual(600);
    expect(result.units.every((unit) => unit.text.length <= MAX_UNIT_LENGTH)).toBe(true);
  });
});

describe('paper captions and algorithms', () => {
  it('skips the cuRobo subfigure cells and tables while preserving prose', () => {
    document.body.innerHTML =
      '<article class="ltx_document"><figure class="ltx_figure"><table><tr>' +
      '<td>(a) Minimum Acceleration</td><td>(b)Minimum Jerk</td></tr></table>' +
      '<figcaption>Figure 23: Results</figcaption></figure>' +
      '<figure class="ltx_table"><figcaption>Table 1: Results</figcaption>' +
      '<table><caption>Summary</caption><tr><td>Successful trials</td></tr></table></figure>' +
      '<p>Figure 23 shows how the algorithm works.</p></article>';
    expect(extractDocument().units.map(u => u.text)).toEqual(['Figure 23 shows how the algorithm works.']);
  });

  it('translates descriptive figure captions once, leaving the figure label and short titles alone', () => {
    const description = 'The cost at every iteration is plotted in (a). L-BFGS converges within 100 iterations.';
    document.body.innerHTML =
      '<figure class="ltx_figure"><figcaption class="ltx_caption ltx_centering">' +
      '<span class="ltx_tag ltx_tag_figure">Figure 32: </span>' + description + '</figcaption></figure>' +
      '<figure><figcaption>Figure 43: Forward Kinematics using 4 threads</figcaption></figure>' +
      '<figure class="ltx_table"><figcaption>Table 1: We compare the planning time of two methods.</figcaption></figure>' +
      '<p>Figure 37: We compare the planning time of two methods.</p>';
    expect(extractDocument().units.map(u => u.text)).toEqual([description, 'We compare the planning time of two methods.']);
  });

  it('skips unparsed commands and continuation lines but keeps discussion in a malformed figure', () => {
    document.body.innerHTML =
      '<figure class="ltx_figure"><section><p>We compare two methods.<span>{algorithm}</span>\\DontPrintSemicolon</p>' +
      '<p class="ltx_p"><span class="ltx_caption">Parallel Steering</span><span>\\SetKwInOut</span>KwParamParameters \\KwIn</p>' +
      '<p>Update <math><mi>x</mi></math> \\tcp*store distance</p>' +
      '<p class="ltx_p">g_pos = grad_link_pos[(b_idx + i)*3]</p>' +
      '<p>Algorithm 1 improves performance.</p></section></figure>';
    expect(extractDocument().units.map(u => u.text)).toEqual(['We compare two methods.', 'Algorithm 1 improves performance.']);
  });

  it('does not reintroduce excluded content through fallback containers', () => {
    document.body.innerHTML = '<main><figure><figcaption>Caption text</figcaption></figure>' +
      '<div class="algorithm"><p>Input: poses</p></div><div class="ps-root"><p>Output: path</p></div></main>';
    expect(extractDocument().units).toEqual([]);
  });
});
