/**
 * Minimal streaming MP4 box parser for FFmpeg fragmented MP4 output.
 * Extracts:
 *  - initSegment (`ftyp` + `moov`) + exact RFC 6381 `avc1.XXYYZZ` codec string from `avcC`
 *  - media fragments (`moof` + `mdat`) emitted intact for zero-corruption MSE `appendBuffer()`
 */
export class Fmp4StreamParser {
  constructor({ onInit, onFragment }) {
    this.onInit = onInit;
    this.onFragment = onFragment;
    this.buffer = Buffer.alloc(0);
    this.ftypBox = null;
    this.initSent = false;
    this.pendingMoof = null;
  }

  push(chunk) {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);

    while (this.buffer.length >= 8) {
      let boxSize = this.buffer.readUInt32BE(0);
      const boxType = this.buffer.subarray(4, 8).toString('ascii');

      if (boxSize === 1) {
        // 64-bit extended box size
        if (this.buffer.length < 16) break;
        const hi = this.buffer.readUInt32BE(8);
        const lo = this.buffer.readUInt32BE(12);
        boxSize = hi * 2 ** 32 + lo;
      } else if (boxSize === 0) {
        // Box extends to EOF — wait for more data
        break;
      }

      if (boxSize < 8) {
        // Corrupted stream header: drop buffer
        this.buffer = Buffer.alloc(0);
        break;
      }

      if (this.buffer.length < boxSize) {
        break;
      }

      const box = Buffer.from(this.buffer.subarray(0, boxSize));
      this.buffer = this.buffer.subarray(boxSize);
      this.handleBox(boxType, box);
    }
  }

  handleBox(type, box) {
    if (type === 'ftyp') {
      this.ftypBox = box;
      return;
    }

    if (type === 'moov' && !this.initSent) {
      const initSegment = this.ftypBox ? Buffer.concat([this.ftypBox, box]) : box;
      const codec = extractMimeCodecFromMoov(box);
      this.initSent = true;
      this.onInit(initSegment, codec);
      return;
    }

    if (type === 'moof') {
      this.pendingMoof = box;
      return;
    }

    if (type === 'mdat' && this.pendingMoof) {
      const fragment = Buffer.concat([this.pendingMoof, box]);
      this.pendingMoof = null;
      this.onFragment(fragment);
    }
  }
}

/**
 * Extracts exact RFC 6381 codec string (e.g. `video/mp4; codecs="avc1.640033,mp4a.40.2"`)
 * by locating the `avcC` atom inside `moov`.
 */
export function extractMimeCodecFromMoov(moovBuffer) {
  let videoCodec = 'avc1.640033';
  const avccIdx = moovBuffer.indexOf(Buffer.from('avcC', 'ascii'));
  if (avccIdx >= 4 && avccIdx + 8 < moovBuffer.length) {
    // avcC payload starts right after 'avcC': [configVersion, profile, compat, level]
    const profile = moovBuffer[avccIdx + 5];
    const compat = moovBuffer[avccIdx + 6];
    const level = moovBuffer[avccIdx + 7];
    if (profile !== undefined && compat !== undefined && level !== undefined) {
      const hex = (n) => n.toString(16).toUpperCase().padStart(2, '0');
      videoCodec = `avc1.${hex(profile)}${hex(compat)}${hex(level)}`;
    }
  }
  const hasAudio = moovBuffer.indexOf(Buffer.from('mp4a', 'ascii')) >= 0;
  return hasAudio
    ? `video/mp4; codecs="${videoCodec},mp4a.40.2"`
    : `video/mp4; codecs="${videoCodec}"`;
}
