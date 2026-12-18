import { describe, expect, it } from 'vitest';
import { extractDocument } from './dom-extractor';
import { intact, setTranslation } from './formulas';
import { paragraphControls } from './refinement';
import { renderTranslations, restoreTranslations } from './bilingual-renderer';

describe('local math preservation', () => {
  it('does not send equation tables, standalone math, MathJax or KaTeX content', () => {
    document.body.innerHTML = '<article class="ltx_document"><table class="ltx_equationgroup"><tr><td>Eq. (12)</td></tr></table>' +
      '<p><math display="block"><mi>hidden</mi></math></p><p>x = 3</p>' +
      '<p>Compare <mjx-container>private</mjx-container> to <span class="katex">secret</span> when each arm moves along the same path to the next goal.</p></article>';
    const job = extractDocument();
    expect(job.units.map(u => u.text)).toEqual(['Compare ⟦M0⟧ to ⟦M1⟧ when each arm moves along the same path to the next goal.']);
    expect(JSON.stringify(job.units)).not.toMatch(/private|secret|hidden/);
  });

  it('keeps MathML locally and removes duplicate IDs from the translated copy', () => {
    document.body.innerHTML = '<p>Velocity <math id="eq"><msub><mi>v</mi><mi>x</mi></msub></math> is constant throughout the test so that we can compare runs under the same conditions.</p>';
    const job = extractDocument();
    expect(job.units[0].text).toBe('Velocity ⟦M0⟧ is constant throughout the test so that we can compare runs under the same conditions.');
    renderTranslations([{id:job.units[0].id, text:'速度 ⟦M0⟧ 为常量。'}],job.elements,paragraphControls(job));
    expect(document.querySelectorAll('#eq')).toHaveLength(1);
    expect(document.querySelector('.web-translator-translation math msub')?.textContent).toBe('vx');
    restoreTranslations();
    expect(document.querySelectorAll('math')).toHaveLength(1);
  });

  it('restores TeX literals safely and verifies the expected markers', () => {
    document.body.textContent = '';
    const p = document.createElement('p');
    document.body.append(p);
    p.textContent = 'Test $y=x$ and \\(\\sin(x)\\) and $$F=ma$$ when deriving the update from the first set of measurements in the experiment.';
    const job = extractDocument();
    expect(job.units[0].text).toBe('Test ⟦M0⟧ and ⟦M1⟧ and ⟦M2⟧ when deriving the update from the first set of measurements in the experiment.');
    const output = document.createElement('span');
    setTranslation(output,job.units[0].text,job.formulas);
    expect(output.textContent).toBe(p.textContent);
    expect(intact(job.units[0].text, '仅有 ⟦M0⟧')).toBe(false);
    expect(intact('⟦M0⟧', '⟦M1⟧')).toBe(false);
  });

  it('never splits a marker at the batch boundary', () => {
    document.body.innerHTML = '<p>' + 'word '.repeat(11) + 'a'.repeat(543) + '<math><mi>y</mi></math> continues here</p>';
    const {units} = extractDocument();
    expect(units[1].text.startsWith('⟦M0⟧')).toBe(true);
  });
});
