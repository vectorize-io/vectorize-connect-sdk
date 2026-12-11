import { describe, it, expect, beforeEach } from 'vitest';
import { BasePicker } from './picker';

/**
 * Regression test for the DOM XSS in the connector file picker.
 *
 * The picker's client-side `updateFileList()` renders the selected-file list
 * with `innerHTML`, interpolating the file name and MIME type. Those fields are
 * attacker-controlled (a victim can be induced to select a shared file whose
 * NAME is an HTML payload), so they must be HTML-escaped. Before the fix the
 * payload was injected as live DOM and executed on the picker's origin, where
 * the OAuth tokens live.
 */
class TestPicker extends BasePicker {
  createPickerHTML(): string {
    return '';
  }
  // Expose the protected client-side script for testing.
  buildScript(preSelectedFiles: Record<string, { name: string; mimeType: string }>): string {
    return this.getCommonUIElements().scripts.basePickerScript(
      { access_token: 'x' },
      {},
      'refresh-token',
      preSelectedFiles,
    );
  }
}

function renderWith(preSelectedFiles: Record<string, { name: string; mimeType: string }>): HTMLElement {
  document.body.innerHTML = `
    <div id="fileList"><p>No files selected</p></div>
    <div id="submitButton" style="display:none;"><button id="finishButton"></button></div>
  `;
  // The generated script auto-renders the pre-selected files on load.
  // eslint-disable-next-line no-new-func
  new Function(new TestPicker().buildScript(preSelectedFiles))();
  return document.getElementById('fileList')!;
}

describe('baseOAuth picker file list rendering', () => {
  beforeEach(() => {
    (window as unknown as { opener: unknown }).opener = {
      OAuthError: Error,
      __oauthHandler: { onError() {}, onSuccess() {} },
    };
  });

  it('escapes a malicious file name instead of injecting live HTML', () => {
    const fileList = renderWith({
      'file-1': { name: '<img src=x onerror="window.__xss=1">', mimeType: 'text/html' },
    });
    // The picker's own markup uses <svg> icons, never <img>, so any <img> here
    // would be injected from the file name.
    expect(fileList.querySelectorAll('img').length).toBe(0);
    expect(fileList.innerHTML).toContain('&lt;img');
    expect(fileList.innerHTML).not.toContain('<img src=x');
  });

  it('escapes a malicious MIME type', () => {
    const fileList = renderWith({
      'file-2': { name: 'ok.txt', mimeType: '<svg onload="window.__xss=1">' },
    });
    expect(fileList.innerHTML).toContain('&lt;svg');
    expect(fileList.innerHTML).not.toContain('<svg onload');
  });

  it('escapes a quote-breaking file id so it cannot break out of the data attribute', () => {
    const maliciousId = '"><img src=x onerror="window.__xss=1">';
    const fileList = renderWith({
      [maliciousId]: { name: 'ok.txt', mimeType: 'text/plain' },
    });
    // No element is injected: the id survives only as the attribute's value.
    expect(fileList.querySelectorAll('img').length).toBe(0);
    const btn = fileList.querySelector('.remove-file-btn')!;
    expect(btn.getAttribute('data-file-id')).toBe(maliciousId);
  });

  it('renders a benign file name normally', () => {
    const fileList = renderWith({
      'file-3': { name: 'report.pdf', mimeType: 'application/pdf' },
    });
    expect(fileList.textContent).toContain('report.pdf');
    expect(fileList.textContent).toContain('application/pdf');
  });
});
