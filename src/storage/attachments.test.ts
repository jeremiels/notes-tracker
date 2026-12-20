import { describe, expect, it } from 'vitest';
import { attachmentKey, attachmentPath, isAttachment, mimeOf } from './attachments';

describe('attachments', () => {
  const at = new Date(2026, 11, 20, 14, 30, 5, 42);

  it('names a file with a timestamp and plain letters', () => {
    expect(attachmentPath('Été à Nantes.JPG', 'image/jpeg', at)).toBe('attachments/20261220-143005042-ete-a-nantes.jpg');
    expect(attachmentPath('image.png', 'image/png', at)).toBe('attachments/20261220-143005042-image.png');
    expect(attachmentPath('', 'image/webp', at)).toBe('attachments/20261220-143005042-image.webp');
  });

  it('tells files of the notes folder from web images', () => {
    expect(isAttachment('attachments/a.png')).toBe(true);
    expect(isAttachment('https://ex.com/a.png')).toBe(false);
    expect(isAttachment('data:image/png;base64,xx')).toBe(false);
    expect(isAttachment('//cdn.ex.com/a.png')).toBe(false);
  });

  it('reads the path back from Markdown', () => {
    expect(attachmentKey('attachments/photo%201.png')).toBe('attachments/photo 1.png');
    expect(attachmentKey('./attachments/a.png')).toBe('attachments/a.png');
    expect(attachmentKey('<attachments/a b.png>')).toBe('attachments/a b.png');
  });

  it('knows image types from the extension', () => {
    expect(mimeOf('a.JPEG')).toBe('image/jpeg');
    expect(mimeOf('a.png')).toBe('image/png');
    expect(mimeOf('a.xyz')).toBe('application/octet-stream');
  });
});
