// Keep the document's outline and the surrounding interface in the source language.
export const PAGE_UI = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', '[role="heading"]', 'dt', 'dd',
  'body > header', 'body > footer', 'nav', 'menu',
  '[role="banner"]', '[role="contentinfo"]', '[role="navigation"]', '[role="search"]',
  '[role="menu"]', '[role="menubar"]', '[role="toolbar"]', '[role="tablist"]',
  'button', 'input', 'textarea', 'select', 'label', 'summary', 'kbd',
  '[role="button"]', '[role="tab"]', '[role="menuitem"]', '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]', '[role="tooltip"]', '[contenteditable="true"]',
  '[hidden]', '[inert]', '[aria-hidden="true"]', '.sr-only', '.visually-hidden', '.screen-reader-text',
  '[data-web-translator-ignore]',
  // GitHub puts repository controls and sidebar labels inside the main landmark.
  '#js-repo-pjax-container .GlobalNav',
  '#js-repo-pjax-container [data-testid="repo-header-actions"]',
  '#js-repo-pjax-container [data-testid="repo-name-wrapper"]',
  '#js-repo-pjax-container [data-testid="screen-reader-heading"]',
  '#js-repo-pjax-container [class*="prc-src-InternalVisuallyHidden-"]',
  '#js-repo-pjax-container [class*="sidebarSection__"] li',
].join(',');
