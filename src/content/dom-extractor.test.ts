import { describe, expect, it } from 'vitest';
import { extractDocument, MAX_UNIT_LENGTH } from './dom-extractor';

describe('DOM extraction', () => {
  it('extracts readable blocks but skips code and form controls', () => {
    document.body.innerHTML = '<main><p>The arm can move to a new goal if the path remains clear.</p><pre>do not translate</pre><input value="Ignore me" /></main>';
    const result = extractDocument();
    expect(result.units.map((unit) => unit.text)).toEqual(['The arm can move to a new goal if the path remains clear.']);
  });

  it('keeps GitHub navigation, actions, and sidebar labels out of the translation', () => {
    document.body.innerHTML = `
      <main id="js-repo-pjax-container">
        <header class="GlobalNav">
          <nav aria-label="Breadcrumbs"><ol><li><a>fan-ziqi</a></li><li>anymotion</li></ol></nav>
          <h2 class="prc-src-InternalVisuallyHidden-2YaI6">Repository navigation</h2>
          <nav aria-label="Repository"><ul><li>Code</li><li>Pull requests</li></ul></nav>
        </header>
        <ul data-testid="repo-header-actions"><li><a>Fork 10</a></li><li>Star 161</li></ul>
        <h2 class="sr-only">Latest commit</h2>
        <h2 data-testid="screen-reader-heading">History</h2>
        <h2 class="prc-src-InternalVisuallyHidden-2YaI6">Repository files navigation</h2>
        <h2 hidden>Folders and files</h2>
        <div role="menu"><p>Add file</p></div>
        <div class="sidebarSection__example">
          <h2>About</h2><p>This library provides optimization methods for planning and controlling the motion of articulated robots.</p>
          <ul><li>Languages</li></ul>
        </div>
        <article class="markdown-body">
          <h2>About</h2><p>See the <a href="#examples">examples</a> for details on how to build the library and run your first simulation.</p>
          <h3>Setup</h3><ul><li>Install the dependencies before running the examples so that all of the required modules are available.</li></ul>
        </article>
      </main>`;
    expect(extractDocument().units.map(unit => unit.text)).toEqual([
      'This library provides optimization methods for planning and controlling the motion of articulated robots.', 'See the examples for details on how to build the library and run your first simulation.', 'Install the dependencies before running the examples so that all of the required modules are available.',
    ]);
  });

  it('omits nested interface text from fallback containers and mixed prose', () => {
    document.body.innerHTML = `
      <header><h2>Home</h2></header>
      <main>
        <nav><ul><li>Sections</li></ul></nav>
        See the examples for details on how to use the tools with your own robot model.<span class="visually-hidden">Keyboard shortcut hint</span>
        <span aria-hidden="true">Icon label</span>
        <a role="button">Add file</a>
        <div role="toolbar"><span>Actions</span></div>
      </main>
      <footer><p>Privacy policy</p></footer>`;
    expect(extractDocument().units.map(unit => unit.text)).toEqual(['See the examples for details on how to use the tools with your own robot model.']);
  });

  it('skips short text, the article outline, and prose in layout cells', () => {
    const paragraph = 'This paragraph gives enough context to summarize the results without reading every detail in the paper.';
    document.body.innerHTML = `
      <main>
        <h1>${paragraph}</h1>
        <div role="heading" aria-level="2">${paragraph}</div>
        <p>Release notes.</p>
        <p>这一句话很短。</p>
        <div style="display: grid"><p>${paragraph}</p></div>
        <div style="display: flex; flex-direction: row"><p>${paragraph}</p></div>
        <div style="display: flex; flex-direction: column"><p>${paragraph}</p></div>
        <p>这段正文详细说明了实验如何选择初始条件以及如何对比不同算法的运行结果。</p>
      </main>`;
    expect(extractDocument().units.map(unit => unit.text)).toEqual([
      paragraph, '这段正文详细说明了实验如何选择初始条件以及如何对比不同算法的运行结果。',
    ]);
  });

  it('starts with the paper and skips repeated navigation and entire tables', () => {
    document.body.innerHTML = `
      <nav><li>Section 1</li></nav>
      <article class="ltx_document">
        <h1>Paper title</h1><p>The paper introduces a new method for generating trajectories when the target is far away.</p>
        <nav><li>Section 1</li></nav>
        <table><tr><th>Time</th><td>12.3 ± 0.4</td></tr></table>
      </article>`;
    expect(extractDocument().units.map(unit => unit.text)).toEqual(['The paper introduces a new method for generating trajectories when the target is far away.']);
  });

  it('keeps nested table content out of requests, including when using a fallback container', () => {
    document.body.innerHTML = '<main>Table 1 compares the trajectories computed by several planners in the same cluttered scene.' +
      '<table><thead><tr><th>Constraints</th></tr></thead>' +
      '<tbody><tr><td><p>Starts with non-zero velocity.</p></td></tr></tbody></table>' +
      '<div role="table"><div role="row"><div role="cell"><p>All timesteps</p></div></div></div></main>';
    expect(extractDocument().units.map(unit => unit.text)).toEqual(['Table 1 compares the trajectories computed by several planners in the same cluttered scene.']);
  });

  it('splits very long blocks into renderable units', () => {
    document.body.innerHTML = `<p>${'word '.repeat(MAX_UNIT_LENGTH)}</p>`;
    const result = extractDocument();
    expect(result.units.length).toBeGreaterThan(1);
    expect(result.units[0].text.length).toBeLessThanOrEqual(600);
    expect(result.units.every((unit) => unit.text.length <= MAX_UNIT_LENGTH)).toBe(true);
  });

  it('selects Google Patents prose without duplicating nested claim clauses', () => {
    const abstract = 'The robot chooses a trajectory that leaves enough space to avoid obstacles while it moves toward the goal.';
    const description = 'The controller checks the distance to each obstacle before it accepts the next step in the planned trajectory.';
    const claim = '1. A method for planning a path for a robotic arm while maintaining a safe distance, comprising:';
    const clause = 'selecting sample points along the path and checking the distance between the arm and nearby objects at those points.';
    document.body.innerHTML = `
      <article class="result" itemtype="http://schema.org/ScholarlyArticle">
        <section itemprop="abstract"><div class="abstract">${abstract}</div></section>
      </article>
      <patent-result>
        <nav><ul><li>${description}</li></ul></nav>
        <p>${clause}</p>
        <patent-text>
          <heading>Detailed description</heading>
          <abstract><div class="abstract" id="abstract">${abstract}</div></abstract>
          <div class="description-paragraph">Short label</div>
          <div class="description-paragraph" id="description">${description}</div>
          <div class="claim-text" id="claim">${claim}<div class="claim-text">${clause}</div></div>
        </patent-text>
      </patent-result>`;
    const { units, elements } = extractDocument();
    expect(units.map(unit => unit.text)).toEqual([abstract, description, `${claim} ${clause}`]);
    expect(units.map(unit => elements.get(unit.id)?.id)).toEqual(['abstract', 'description', 'claim']);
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
      '<p>Figure 23 shows how the algorithm works when the robot has to avoid a moving obstacle.</p></article>';
    expect(extractDocument().units.map(u => u.text)).toEqual(['Figure 23 shows how the algorithm works when the robot has to avoid a moving obstacle.']);
  });

  it('translates descriptive figure captions once, leaving the figure label and short titles alone', () => {
    const description = 'The cost at every iteration is plotted in (a). L-BFGS converges within 100 iterations.';
    document.body.innerHTML =
      '<figure class="ltx_figure"><figcaption class="ltx_caption ltx_centering">' +
      '<span class="ltx_tag ltx_tag_figure">Figure 32: </span>' + description + '</figcaption></figure>' +
      '<figure><figcaption>Figure 43: Forward Kinematics using 4 threads</figcaption></figure>' +
      '<figure class="ltx_table"><figcaption>Table 1: We compare the planning time of two methods on instances of the same size.</figcaption></figure>' +
      '<p>Figure 37: We compare the planning time of two methods on instances of the same size.</p>';
    expect(extractDocument().units.map(u => u.text)).toEqual([description, 'We compare the planning time of two methods on instances of the same size.']);
  });

  it('skips unparsed commands and continuation lines but keeps discussion in a malformed figure', () => {
    document.body.innerHTML =
      '<figure class="ltx_figure"><section><p>We compare two methods under the same conditions to measure the difference in performance.<span>{algorithm}</span>\\DontPrintSemicolon</p>' +
      '<p class="ltx_p"><span class="ltx_caption">Parallel Steering</span><span>\\SetKwInOut</span>KwParamParameters \\KwIn</p>' +
      '<p>Update <math><mi>x</mi></math> \\tcp*store distance</p>' +
      '<p class="ltx_p">g_pos = grad_link_pos[(b_idx + i)*3]</p>' +
      '<p>Algorithm 1 improves performance when the start and goal states are far apart.</p></section></figure>';
    expect(extractDocument().units.map(u => u.text)).toEqual(['We compare two methods under the same conditions to measure the difference in performance.', 'Algorithm 1 improves performance when the start and goal states are far apart.']);
  });

  it('does not reintroduce excluded content through fallback containers', () => {
    document.body.innerHTML = '<main><figure><figcaption>Caption text</figcaption></figure>' +
      '<div class="algorithm"><p>Input: poses</p></div><div class="ps-root"><p>Output: path</p></div></main>';
    expect(extractDocument().units).toEqual([]);
  });
});
