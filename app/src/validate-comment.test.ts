import { describe, expect, it } from 'vitest';
import { MAX_AUTHOR, MAX_COMMENT, validateNewComment } from './validate.ts';

describe('validating a new comment', () => {
  it('trims the author, keeps the body as written and drops other fields', () => {
    const result = validateNewComment({
      author: '  Ines ',
      body: ' Two\nlines. ',
      id: 9,
      issue_id: 3,
    });
    expect(result).toEqual({
      ok: true,
      value: { author: 'Ines', body: ' Two\nlines. ' },
    });
  });

  it('wants a JSON object', () => {
    for (const input of [null, undefined, 'text', 4, [], [{ author: 'a' }]]) {
      expect(validateNewComment(input)).toEqual({
        ok: false,
        error: 'request body must be a JSON object',
      });
    }
  });

  it('requires an author that is a non-blank string', () => {
    for (const author of [undefined, null, '', '   ', 4, ['a'], {}]) {
      expect(validateNewComment({ author, body: 'hi' })).toEqual({
        ok: false,
        error: 'author is required',
      });
    }
  });

  it('limits the author to 100 characters after trimming', () => {
    const ok = validateNewComment({
      author: ` ${'a'.repeat(MAX_AUTHOR)} `,
      body: 'hi',
    });
    expect(ok.ok).toBe(true);
    const bad = validateNewComment({
      author: 'a'.repeat(MAX_AUTHOR + 1),
      body: 'hi',
    });
    expect(bad).toEqual({
      ok: false,
      error: 'author must be at most 100 characters',
    });
  });

  it('refuses control characters in the author, inside the text too', () => {
    for (const author of ['a\nb', 'a\u0000', 'a\u001b[31m', 'a\u007fb', 'a\tb']) {
      expect(validateNewComment({ author, body: 'hi' })).toEqual({
        ok: false,
        error: 'author must not contain control characters',
      });
    }
  });

  it('requires a body that is a non-blank string', () => {
    for (const body of [undefined, null, '', ' \n\t', 7, {}, ['x']]) {
      expect(validateNewComment({ author: 'Ines', body })).toEqual({
        ok: false,
        error: 'body is required',
      });
    }
  });

  it('limits the body to 10000 characters as written', () => {
    expect(
      validateNewComment({ author: 'a', body: 'b'.repeat(MAX_COMMENT) }).ok,
    ).toBe(true);
    expect(
      validateNewComment({ author: 'a', body: 'b'.repeat(MAX_COMMENT + 1) }),
    ).toEqual({
      ok: false,
      error: 'body must be at most 10000 characters',
    });
  });

  it('checks the author before the body', () => {
    expect(validateNewComment({ author: '', body: '' })).toEqual({
      ok: false,
      error: 'author is required',
    });
  });
});
