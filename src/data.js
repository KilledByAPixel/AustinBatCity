// Loads the compact files made by tools/export.py
// The files use x east, y north, z up; the page uses x east, y up, z south
'use strict';

/** Load one data file: gzip over a small JSON header and arrays stored as byte planes
 *  @return {Promise<Object>} the header's values, and each array as a Float32Array in real units, or a Uint32Array */
async function loadBin(name)
{
    const response = await fetch('data/' + name);
    if (!response.ok) throw new Error(name + ' did not load: ' + response.status);
    const packed = await response.arrayBuffer();
    loadProgress(packed.byteLength);
    const bytes = new Uint8Array(await new Response(
        new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    const headLength = new DataView(bytes.buffer).getUint32(0, true), start = 4 + headLength;
    const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, start))), out = {...head};
    for (const key in head.arrays)
        out[key] = unpack(bytes, start, head.arrays[key]);
    return out;
}

// put the byte planes back together, add up the differences and scale to real units
function unpack(bytes, start, {type, count, offset, scale, delta})
{
    const width = type.endsWith('32') ? 4 : type.endsWith('16') ? 2 : 1, signed = type[0] == 'I';
    const whole = scale === 1, out = whole ? new Uint32Array(count) : new Float32Array(count);
    const a = start + offset, b = a + count, c = b + count, d = c + count, shift = 32 - 8*width;
    for (let i = 0, sum = 0; i < count; ++i)
    {
        let v = bytes[a+i];
        if (width > 1) v |= bytes[b+i] << 8;
        if (width > 2) v |= bytes[c+i] << 16 | bytes[d+i] << 24;
        if (signed) v = v << shift >> shift;
        if (delta) v = sum += v;
        out[i] = whole ? v : v * scale;
    }
    return out;
}

/** Load a photo as a LittleJS texture */
async function loadPhoto(name)
{
    const blob = await (await fetch('data/' + name)).blob();
    loadProgress(blob.size);
    const image = new Image;
    image.src = URL.createObjectURL(blob);
    await image.decode();
    URL.revokeObjectURL(image.src);
    return new TextureInfo(image);
}
