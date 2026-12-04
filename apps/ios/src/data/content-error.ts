/** Why content could not be loaded. */
export type ContentErrorKind = 'offline' | 'server' | 'not-configured';

export class ContentError extends Error {
  readonly kind: ContentErrorKind;

  constructor(kind: ContentErrorKind, message: string) {
    super(message);
    this.name = 'ContentError';
    this.kind = kind;
  }
}
