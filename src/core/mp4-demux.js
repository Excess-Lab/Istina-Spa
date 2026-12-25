/*
  Минималистичный демультиплексор MP4 (ISO BMFF) для видеодорожки H.264 (avc1/avc3).
  Извлекает параметры кодека (avcC), таймскейл и таблицу сэмплов (offset, size, ptsUs, durationUs, isKey)
  для аппаратного декодирования через WebCodecs VideoDecoder в iOS standalone PWA.
*/

function readType(view, offset) {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

function readBoxHeader(view, offset, end) {
  if (offset + 8 > end) return null;
  let size = view.getUint32(offset, false);
  const type = readType(view, offset + 4);
  let headerSize = 8;
  if (size === 1) {
    if (offset + 16 > end) return null;
    const hi = view.getUint32(offset + 8, false);
    const lo = view.getUint32(offset + 12, false);
    size = hi * 0x100000000 + lo;
    headerSize = 16;
  } else if (size === 0) {
    size = end - offset;
  }
  if (size < headerSize || offset + size > end) return null;
  return { type, start: offset, dataStart: offset + headerSize, end: offset + size };
}

function findBoxes(view, start, end, targetType) {
  const result = [];
  let offset = start;
  while (offset + 8 <= end) {
    const box = readBoxHeader(view, offset, end);
    if (!box) break;
    if (!targetType || box.type === targetType) {
      result.push(box);
    }
    offset = box.end;
  }
  return result;
}

function findBox(view, start, end, targetType) {
  let offset = start;
  while (offset + 8 <= end) {
    const box = readBoxHeader(view, offset, end);
    if (!box) break;
    if (box.type === targetType) return box;
    offset = box.end;
  }
  return null;
}

function toHex2(n) {
  return n.toString(16).padStart(2, '0');
}

function parseMdhd(view, box) {
  const version = view.getUint8(box.dataStart);
  if (version === 1) {
    const timescale = view.getUint32(box.dataStart + 20, false);
    const hi = view.getUint32(box.dataStart + 24, false);
    const lo = view.getUint32(box.dataStart + 28, false);
    return { timescale, duration: hi * 0x100000000 + lo };
  }
  const timescale = view.getUint32(box.dataStart + 12, false);
  const duration = view.getUint32(box.dataStart + 16, false);
  return { timescale, duration };
}

function parseStsd(view, bytes, box) {
  const entryCount = view.getUint32(box.dataStart + 4, false);
  if (entryCount < 1) throw new Error('MP4 stsd has no entries');
  const entry = readBoxHeader(view, box.dataStart + 8, box.end);
  if (!entry) throw new Error('MP4 stsd entry unreadable');
  if (entry.type !== 'avc1' && entry.type !== 'avc3') {
    throw new Error(`Unsupported MP4 video entry: ${entry.type}`);
  }
  // VisualSampleEntry: 6 reserved + 2 data_ref_idx + 16 pre_defined/reserved + 2 width + 2 height
  const width = view.getUint16(entry.dataStart + 24, false);
  const height = view.getUint16(entry.dataStart + 26, false);
  // Дочерние боксы VisualSampleEntry начинаются со смещения 78 байт от entry.dataStart
  const avcC = findBox(view, entry.dataStart + 78, entry.end, 'avcC');
  if (!avcC || avcC.end - avcC.dataStart < 4) {
    throw new Error('MP4 avcC configuration box not found');
  }
  const description = bytes.slice(avcC.dataStart, avcC.end);
  const codec = `avc1.${toHex2(description[1])}${toHex2(description[2])}${toHex2(description[3])}`;
  return { codec, width, height, description };
}

function parseStts(view, box) {
  const count = view.getUint32(box.dataStart + 4, false);
  const durations = [];
  let pos = box.dataStart + 8;
  for (let i = 0; i < count; i += 1) {
    const sampleCount = view.getUint32(pos, false);
    const sampleDelta = view.getUint32(pos + 4, false);
    pos += 8;
    for (let j = 0; j < sampleCount; j += 1) {
      durations.push(sampleDelta);
    }
  }
  return durations;
}

function parseCtts(view, box) {
  if (!box) return null;
  const version = view.getUint8(box.dataStart);
  const count = view.getUint32(box.dataStart + 4, false);
  const offsets = [];
  let pos = box.dataStart + 8;
  for (let i = 0; i < count; i += 1) {
    const sampleCount = view.getUint32(pos, false);
    const sampleOffset = version === 1 ? view.getInt32(pos + 4, false) : view.getUint32(pos + 4, false);
    pos += 8;
    for (let j = 0; j < sampleCount; j += 1) {
      offsets.push(sampleOffset);
    }
  }
  return offsets;
}

function parseStss(view, box) {
  if (!box) return null;
  const count = view.getUint32(box.dataStart + 4, false);
  const keyframes = new Set();
  let pos = box.dataStart + 8;
  for (let i = 0; i < count; i += 1) {
    keyframes.add(view.getUint32(pos, false) - 1);
    pos += 4;
  }
  return keyframes;
}

function parseStsz(view, box) {
  const sampleSize = view.getUint32(box.dataStart + 4, false);
  const sampleCount = view.getUint32(box.dataStart + 8, false);
  const sizes = new Uint32Array(sampleCount);
  if (sampleSize > 0) {
    sizes.fill(sampleSize);
    return sizes;
  }
  let pos = box.dataStart + 12;
  for (let i = 0; i < sampleCount; i += 1) {
    sizes[i] = view.getUint32(pos, false);
    pos += 4;
  }
  return sizes;
}

function parseStco(view, stcoBox, co64Box) {
  if (stcoBox) {
    const count = view.getUint32(stcoBox.dataStart + 4, false);
    const offsets = new Float64Array(count);
    let pos = stcoBox.dataStart + 8;
    for (let i = 0; i < count; i += 1) {
      offsets[i] = view.getUint32(pos, false);
      pos += 4;
    }
    return offsets;
  }
  if (co64Box) {
    const count = view.getUint32(co64Box.dataStart + 4, false);
    const offsets = new Float64Array(count);
    let pos = co64Box.dataStart + 8;
    for (let i = 0; i < count; i += 1) {
      const hi = view.getUint32(pos, false);
      const lo = view.getUint32(pos + 4, false);
      offsets[i] = hi * 0x100000000 + lo;
      pos += 8;
    }
    return offsets;
  }
  throw new Error('MP4 stco/co64 box not found');
}

function parseStsc(view, box) {
  const count = view.getUint32(box.dataStart + 4, false);
  const entries = [];
  let pos = box.dataStart + 8;
  for (let i = 0; i < count; i += 1) {
    entries.push({
      firstChunk: view.getUint32(pos, false),
      samplesPerChunk: view.getUint32(pos + 4, false),
    });
    pos += 12;
  }
  return entries;
}

export function parseMp4VideoTrack(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const moov = findBox(view, 0, bytes.byteLength, 'moov');
  if (!moov) throw new Error('MP4 moov box not found');

  const traks = findBoxes(view, moov.dataStart, moov.end, 'trak');
  for (const trak of traks) {
    const mdia = findBox(view, trak.dataStart, trak.end, 'mdia');
    if (!mdia) continue;
    const hdlr = findBox(view, mdia.dataStart, mdia.end, 'hdlr');
    if (!hdlr || readType(view, hdlr.dataStart + 8) !== 'vide') continue;

    const mdhdBox = findBox(view, mdia.dataStart, mdia.end, 'mdhd');
    const minf = findBox(view, mdia.dataStart, mdia.end, 'minf');
    const stbl = minf ? findBox(view, minf.dataStart, minf.end, 'stbl') : null;
    if (!mdhdBox || !stbl) continue;

    const { timescale, duration } = parseMdhd(view, mdhdBox);
    const stsdBox = findBox(view, stbl.dataStart, stbl.end, 'stsd');
    const sttsBox = findBox(view, stbl.dataStart, stbl.end, 'stts');
    const cttsBox = findBox(view, stbl.dataStart, stbl.end, 'ctts');
    const stssBox = findBox(view, stbl.dataStart, stbl.end, 'stss');
    const stszBox = findBox(view, stbl.dataStart, stbl.end, 'stsz');
    const stscBox = findBox(view, stbl.dataStart, stbl.end, 'stsc');
    const stcoBox = findBox(view, stbl.dataStart, stbl.end, 'stco');
    const co64Box = findBox(view, stbl.dataStart, stbl.end, 'co64');
    if (!stsdBox || !sttsBox || !stszBox || !stscBox) continue;

    const { codec, width, height, description } = parseStsd(view, bytes, stsdBox);
    const durations = parseStts(view, sttsBox);
    const ctsOffsets = parseCtts(view, cttsBox);
    const keyframes = parseStss(view, stssBox);
    const sizes = parseStsz(view, stszBox);
    const chunkOffsets = parseStco(view, stcoBox, co64Box);
    const stsc = parseStsc(view, stscBox);

    const sampleCount = sizes.length;
    const samples = new Array(sampleCount);

    let sampleIdx = 0;
    for (let chunkIdx = 0; chunkIdx < chunkOffsets.length && sampleIdx < sampleCount; chunkIdx += 1) {
      const chunkNum = chunkIdx + 1;
      let samplesPerChunk = stsc[0]?.samplesPerChunk || 1;
      for (let e = 0; e < stsc.length; e += 1) {
        if (stsc[e].firstChunk <= chunkNum) {
          samplesPerChunk = stsc[e].samplesPerChunk;
        } else {
          break;
        }
      }
      let offset = chunkOffsets[chunkIdx];
      for (let s = 0; s < samplesPerChunk && sampleIdx < sampleCount; s += 1) {
        const size = sizes[sampleIdx];
        samples[sampleIdx] = {
          offset,
          size,
          ptsUs: 0,
          durationUs: 0,
          isKey: keyframes ? keyframes.has(sampleIdx) : true,
        };
        offset += size;
        sampleIdx += 1;
      }
    }

    let dts = 0;
    let minPts = Infinity;
    const rawPts = new Array(sampleCount);
    for (let i = 0; i < sampleCount; i += 1) {
      const dur = durations[i] ?? durations[durations.length - 1] ?? 1;
      const cts = ctsOffsets ? (ctsOffsets[i] ?? 0) : 0;
      const pts = dts + cts;
      rawPts[i] = pts;
      if (pts < minPts) minPts = pts;
      samples[i].durationUs = Math.round((dur * 1_000_000) / timescale);
      dts += dur;
    }
    if (!Number.isFinite(minPts)) minPts = 0;
    for (let i = 0; i < sampleCount; i += 1) {
      samples[i].ptsUs = Math.round(((rawPts[i] - minPts) * 1_000_000) / timescale);
    }

    const durationUs = Math.round((duration * 1_000_000) / timescale);
    return {
      codec,
      width,
      height,
      timescale,
      durationUs,
      description,
      samples,
    };
  }

  throw new Error('MP4 video track not found');
}
