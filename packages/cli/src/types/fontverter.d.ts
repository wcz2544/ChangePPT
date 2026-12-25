declare module 'fontverter' {
  export type FontFormat = 'truetype' | 'sfnt' | 'woff' | 'woff2';
  export function convert(buf: Buffer | Uint8Array, toFormat: FontFormat, fromFormat?: FontFormat): Promise<Buffer>;
  export function detectFormat(buf: Buffer | Uint8Array): FontFormat | undefined;
}
