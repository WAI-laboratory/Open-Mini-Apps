/**
 * A deliberately small ZIP writer and a strict ZIP reader.
 *
 * Packages use the plain ZIP subset below and nothing else, which keeps the
 * Swift reader in Snapnote short enough to audit:
 *   - stored (0) or deflate (8) entries, regular files only, UTF-8 names
 *   - no directories, symlinks, encryption, data descriptors, ZIP64 or comments
 *   - fixed timestamps and attributes, entries sorted by path
 *
 * The same input files always produce the same bytes on the same zlib, so a
 * release can be rebuilt and compared. `readPackage` enforces the safety
 * policy in contract.js and is what `verify` and the tests use; Snapnote's
 * MiniAppZipReader applies the same checks before anything touches disk.
 */

const zlib = require('zlib');
const { PACKAGE_LIMITS, ContractError, isNativeBinary, pathProblem } = require('./contract');

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const UTF8_FLAG = 0x0800;
const DOS_DATE_1980_01_01 = 0x0021;
const MADE_BY_UNIX = (3 << 8) | 20;
const REGULAR_FILE_644 = (0o100644 << 16) >>> 0;
const S_IFMT = 0o170000;
const S_IFREG = 0o100000;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * @param {{path: string, data: Buffer}[]} files
 * @returns {Buffer}
 */
function writeZip(files) {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const file of sorted) {
    const problem = pathProblem(file.path);
    if (problem) throw new ContractError(`Cannot package ${file.path}`, [problem]);
    const name = Buffer.from(file.path, 'utf8');
    const data = Buffer.from(file.data);
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(LOCAL_SIGNATURE, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(UTF8_FLAG, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(DOS_DATE_1980_01_01, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(CENTRAL_SIGNATURE, 0);
    central.writeUInt16LE(MADE_BY_UNIX, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(UTF8_FLAG, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(DOS_DATE_1980_01_01, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(REGULAR_FILE_644, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);

    offset += local.length + name.length + body.length;
  }
  const centralBuffer = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END_SIGNATURE, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(sorted.length, 8);
  end.writeUInt16LE(sorted.length, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, centralBuffer, end]);
}

/**
 * Parses and checks a package. Throws ContractError on anything outside the
 * subset above or the limits in PACKAGE_LIMITS.
 * @param {Buffer} zip
 * @param {Partial<typeof PACKAGE_LIMITS>} [limitsOverride]
 * @returns {{path: string, data: Buffer}[]}
 */
function readPackage(zip, limitsOverride = {}) {
  const limits = { ...PACKAGE_LIMITS, ...limitsOverride };
  const fail = (message) => {
    throw new ContractError(`Unsafe package: ${message}`);
  };
  if (!Buffer.isBuffer(zip) || zip.length < 22) fail('too small to be a ZIP file');
  if (zip.length > limits.maxPackageBytes) fail(`package is ${zip.length} bytes; the limit is ${limits.maxPackageBytes}`);

  const endOffset = zip.length - 22;
  if (zip.readUInt32LE(endOffset) !== END_SIGNATURE) fail('no end-of-central-directory record at the end (comments are not allowed)');
  if (zip.readUInt16LE(endOffset + 4) !== 0 || zip.readUInt16LE(endOffset + 6) !== 0) fail('multi-disk archives are not allowed');
  const count = zip.readUInt16LE(endOffset + 10);
  if (count !== zip.readUInt16LE(endOffset + 8)) fail('entry counts disagree');
  if (count === 0) fail('package is empty');
  if (count > limits.maxFiles) fail(`${count} files; the limit is ${limits.maxFiles}`);
  const centralSize = zip.readUInt32LE(endOffset + 12);
  const centralOffset = zip.readUInt32LE(endOffset + 16);
  if (centralSize === 0xffffffff || centralOffset === 0xffffffff || count === 0xffff) fail('ZIP64 is not allowed');
  if (centralOffset + centralSize !== endOffset) fail('central directory is not where the end record says');

  const seen = new Set();
  const files = [];
  let unpacked = 0;
  let cursor = centralOffset;
  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > endOffset || zip.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) fail('corrupt central directory');
    const madeBy = zip.readUInt16LE(cursor + 4);
    const flags = zip.readUInt16LE(cursor + 8);
    const method = zip.readUInt16LE(cursor + 10);
    const crc = zip.readUInt32LE(cursor + 16);
    const compressedSize = zip.readUInt32LE(cursor + 20);
    const size = zip.readUInt32LE(cursor + 24);
    const nameLength = zip.readUInt16LE(cursor + 28);
    const extraLength = zip.readUInt16LE(cursor + 30);
    const commentLength = zip.readUInt16LE(cursor + 32);
    const external = zip.readUInt32LE(cursor + 38);
    const localOffset = zip.readUInt32LE(cursor + 42);
    const nameEnd = cursor + 46 + nameLength;
    if (nameEnd > endOffset) fail('corrupt central directory');
    const path = zip.toString('utf8', cursor + 46, nameEnd);
    cursor = nameEnd + extraLength + commentLength;

    if (flags & 0x0001) fail(`${path}: encrypted entries are not allowed`);
    if (flags & 0x0008) fail(`${path}: data descriptors are not allowed`);
    if (method !== 0 && method !== 8) fail(`${path}: compression method ${method} is not allowed`);
    if (madeBy >> 8 !== 3) fail(`${path}: entries must carry Unix file modes`);
    const mode = external >>> 16;
    if ((mode & S_IFMT) !== S_IFREG) fail(`${path}: only regular files are allowed (symlinks and directories are not)`);
    const problem = pathProblem(path);
    if (problem) fail(problem);
    const folded = path.toLowerCase();
    if (seen.has(folded)) fail(`${path}: duplicate entry`);
    seen.add(folded);
    if (size > limits.maxUnpackedBytes) fail(`${path}: too large`);
    if (size > 1024 * 1024 && size / Math.max(compressedSize, 1) > limits.maxCompressionRatio) fail(`${path}: compression ratio looks like a decompression bomb`);
    unpacked += size;
    if (unpacked > limits.maxUnpackedBytes) fail(`unpacked size exceeds ${limits.maxUnpackedBytes} bytes`);

    if (localOffset + 30 > centralOffset || zip.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) fail(`${path}: bad local header`);
    const localName = zip.readUInt16LE(localOffset + 26);
    const localExtra = zip.readUInt16LE(localOffset + 28);
    if (
      zip.readUInt16LE(localOffset + 8) !== method ||
      zip.readUInt32LE(localOffset + 14) !== crc ||
      zip.readUInt32LE(localOffset + 18) !== compressedSize ||
      zip.readUInt32LE(localOffset + 22) !== size ||
      zip.toString('utf8', localOffset + 30, localOffset + 30 + localName) !== path
    ) {
      fail(`${path}: local header disagrees with the central directory`);
    }
    const dataStart = localOffset + 30 + localName + localExtra;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > centralOffset) fail(`${path}: data runs into the central directory`);
    const body = zip.subarray(dataStart, dataEnd);
    let data;
    if (method === 0) {
      if (compressedSize !== size) fail(`${path}: stored entry sizes differ`);
      data = Buffer.from(body);
    } else {
      try {
        data = zlib.inflateRawSync(body, { maxOutputLength: Math.max(size, 1) });
      } catch (error) {
        fail(`${path}: does not inflate to its declared size (${error.message})`);
      }
    }
    if (data.length !== size) fail(`${path}: inflated to ${data.length} bytes, expected ${size}`);
    if (crc32(data) !== crc) fail(`${path}: CRC mismatch`);
    if (isNativeBinary(data)) fail(`${path}: native executables are not allowed`);
    files.push({ path, data });
  }
  if (cursor !== endOffset) fail('trailing bytes inside the central directory');
  return files;
}

module.exports = { crc32, readPackage, writeZip };
