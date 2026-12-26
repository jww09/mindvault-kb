import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const SIG_EOCD = 0x06054b50;
const SIG_CD = 0x02014b50;
const SIG_LFH = 0x04034b50;

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeZipError(message, errorCode = 'zip_corrupt') {
  const err = new Error(`${message}（${errorCode}）`);
  err.errorCode = errorCode;
  return err;
}

function findEocdOffset(buf) {
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) {
      const commentLen = buf.readUInt16LE(i + 20);
      if (i + 22 + commentLen <= buf.length) {
        return i;
      }
    }
  }
  return -1;
}

/**
 * Pure Node.js cross-platform ZIP32 extractor (zero PowerShell / unzip subprocess dependency).
 * Supports STORE (0) and DEFLATE (8), UTF-8 filenames, CRC-32 validation, and strict path-safety checks.
 */
export async function extractZipBufferCrossPlatform(
  zipBuffer,
  outDir,
  { maxTotalBytes = 512 * 1024 * 1024, maxFileBytes = 200 * 1024 * 1024, maxEntries = 50_000 } = {}
) {
  if (!Buffer.isBuffer(zipBuffer) || zipBuffer.length < 22) {
    throw makeZipError('备份 ZIP 文件为空或已损坏', 'zip_corrupt');
  }

  const eocdOffset = findEocdOffset(zipBuffer);
  if (eocdOffset === -1) {
    throw makeZipError('备份 ZIP 缺少有效目录尾记录（可能已损坏）', 'zip_corrupt');
  }

  const entryCount = zipBuffer.readUInt16LE(eocdOffset + 10);
  const cdSize = zipBuffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  if (entryCount === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw makeZipError('暂不支持 ZIP64 超大压缩包格式', 'unzip_unsupported');
  }
  if (entryCount > maxEntries) {
    throw makeZipError(`备份包含条目过多（>${maxEntries}）`, 'zip_corrupt');
  }
  if (cdOffset + cdSize > zipBuffer.length) {
    throw makeZipError('备份 ZIP 中央目录越界或已截断', 'zip_corrupt');
  }

  const absOutRoot = path.resolve(outDir);
  await fs.mkdir(absOutRoot, { recursive: true });

  let cursor = cdOffset;
  let totalExtracted = 0;

  for (let i = 0; i < entryCount; i++) {
    if (cursor + 46 > zipBuffer.length || zipBuffer.readUInt32LE(cursor) !== SIG_CD) {
      throw makeZipError('备份 ZIP 中央目录条目损坏', 'zip_corrupt');
    }
    const method = zipBuffer.readUInt16LE(cursor + 10);
    const expectedCrc = zipBuffer.readUInt32LE(cursor + 16);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(cursor + 24);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const extAttrs = zipBuffer.readUInt32LE(cursor + 38);
    const localOffset = zipBuffer.readUInt32LE(cursor + 42);

    const nameEnd = cursor + 46 + nameLen;
    if (nameEnd > zipBuffer.length) {
      throw makeZipError('备份 ZIP 文件名字段损坏', 'zip_corrupt');
    }
    const rawName = zipBuffer.subarray(cursor + 46, nameEnd).toString('utf8').replace(/\\/g, '/');
    cursor = nameEnd + extraLen + commentLen;

    // Reject symlinks
    const unixMode = (extAttrs >>> 16) & 0o170000;
    if (unixMode === 0o120000) {
      throw makeZipError(`备份 ZIP 包含不安全的符号链接: ${rawName}`, 'zip_corrupt');
    }

    const cleaned = rawName.replace(/^\/+/, '');
    if (!cleaned) continue;
    const hasParentSegment = cleaned.split('/').some((seg) => seg === '..');
    if (cleaned.includes('\0') || hasParentSegment || /^[a-zA-Z]:/.test(cleaned) || path.isAbsolute(cleaned)) {
      throw makeZipError(`备份 ZIP 包含非法路径: ${rawName}`, 'zip_corrupt');
    }

    const targetPath = path.resolve(absOutRoot, cleaned);
    if (targetPath !== absOutRoot && !targetPath.startsWith(absOutRoot + path.sep)) {
      throw makeZipError(`备份 ZIP 路径越界: ${rawName}`, 'zip_corrupt');
    }

    if (cleaned.endsWith('/')) {
      await fs.mkdir(targetPath, { recursive: true });
      continue;
    }

    if (uncompressedSize > maxFileBytes) {
      throw makeZipError(`备份中单个文件超出大小限制: ${rawName}`, 'zip_corrupt');
    }
    totalExtracted += uncompressedSize;
    if (totalExtracted > maxTotalBytes) {
      throw makeZipError('备份解压总大小超出安全上限', 'zip_corrupt');
    }

    if (localOffset + 30 > zipBuffer.length || zipBuffer.readUInt32LE(localOffset) !== SIG_LFH) {
      throw makeZipError(`备份 ZIP 本地文件头损坏: ${rawName}`, 'zip_corrupt');
    }
    const lfhNameLen = zipBuffer.readUInt16LE(localOffset + 26);
    const lfhExtraLen = zipBuffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBuffer.length) {
      throw makeZipError(`备份 ZIP 文件数据截断: ${rawName}`, 'zip_corrupt');
    }

    const compSlice = zipBuffer.subarray(dataStart, dataEnd);
    let content;
    if (method === 0) {
      content = Buffer.from(compSlice);
    } else if (method === 8) {
      try {
        content = zlib.inflateRawSync(compSlice, { maxOutputLength: maxFileBytes });
      } catch (err) {
        throw makeZipError(`备份 ZIP 解压失败（${rawName}）: ${err.message}`, 'zip_corrupt');
      }
    } else {
      throw makeZipError(`不支持的压缩算法 (${method}): ${rawName}`, 'unzip_unsupported');
    }

    if (content.length !== uncompressedSize) {
      throw makeZipError(`备份文件大小不匹配: ${rawName}`, 'zip_corrupt');
    }
    if (crc32(content) !== expectedCrc) {
      throw makeZipError(`备份文件 CRC-32 校验失败: ${rawName}`, 'zip_corrupt');
    }

    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    try {
      await fs.writeFile(targetPath, content);
    } catch (err) {
      const code = err?.code === 'ENOSPC' ? 'disk_full' : err?.code === 'EACCES' ? 'permission' : 'io_error';
      throw makeZipError(`备份文件写入失败: ${err.message}`, code);
    }
  }
}
