/** An address under wherever this page is served from, so the client works at any path or host. */
export const appUrl = (path: string): URL => new URL(path, document.baseURI)
