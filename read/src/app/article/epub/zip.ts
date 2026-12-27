import { Failure, Success, type Result } from '../../common/result';

const max_archive_bytes = 50 * 1024 * 1024;
const max_entry_bytes = 20 * 1024 * 1024;
const max_expanded_bytes = 100 * 1024 * 1024;
const max_entries = 10_000;

interface ZipEntry {
    path: string;
    method: number;
    crc: number;
    compressed_size: number;
    size: number;
    data_start: number;
}

const crc_table = Uint32Array.from({ length: 256 }, (_, index) => {
    let value = index;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    return value >>> 0;
});

function Crc32(bytes: Uint8Array): number {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = crc_table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}

function EntryName(path: string): string { return `“${path.length > 160 ? path.slice(0, 157) + '…' : path}”`; }

/** A bounded, in-memory ZIP reader for ordinary EPUB archives; no files are written to disk. */
export class EpubZip {
    private readonly bytes: Uint8Array<ArrayBuffer>;
    private readonly view: DataView<ArrayBuffer>;
    private readonly entries = new Map<string, ZipEntry>();
    private readonly reads = new Map<string, Promise<Result<Uint8Array<ArrayBuffer>>>>();
    private expanded_bytes = 0;

    private constructor(bytes: ArrayBuffer) {
        // Keep the validated archive stable even if its caller later transfers or modifies the input.
        this.bytes = new Uint8Array(bytes.slice(0));
        this.view = new DataView(this.bytes.buffer);
    }

    static Open(bytes: ArrayBuffer): Result<EpubZip> {
        if (!bytes.byteLength) { return Failure('The EPUB file is empty.'); }
        if (bytes.byteLength > max_archive_bytes) { return Failure('EPUB files must be 50 MB or smaller.'); }
        const archive = new EpubZip(bytes);
        const directory = archive.ReadDirectory();
        return directory.ok ? Success(archive) : directory;
    }

    Has(path: string): boolean { return this.entries.has(path); }

    async Read(path: string): Promise<Result<Uint8Array<ArrayBuffer>>> {
        const entry = this.entries.get(path);
        if (!entry) { return Failure(`The EPUB archive is missing ${EntryName(path)}.`); }
        let read = this.reads.get(path);
        if (!read) {
            read = this.ReadEntry(entry);
            this.reads.set(path, read);
        }
        return read;
    }

    private Bounds(start: number, size: number, end = this.bytes.length): boolean {
        return Number.isSafeInteger(start) && Number.isSafeInteger(size) && start >= 0 && size >= 0 && start + size <= end;
    }

    private Extra(start: number, length: number): Result<void> {
        const end = start + length;
        if (!this.Bounds(start, length)) { return Failure('The EPUB archive is truncated or contains invalid ZIP offsets.'); }
        while (start < end) {
            if (!this.Bounds(start, 4, end)) { return Failure('The EPUB archive is truncated or contains invalid ZIP offsets.'); }
            const type = this.view.getUint16(start, true);
            const size = this.view.getUint16(start + 2, true);
            if (!this.Bounds(start + 4, size, end)) { return Failure('The EPUB archive is truncated or contains invalid ZIP offsets.'); }
            if (type === 0x0001) { return Failure('ZIP64 EPUB archives are not supported.'); }
            if (type === 0x9901) { return Failure('Encrypted EPUB archives are not supported.'); }
            start += 4 + size;
        }
        return Success(undefined);
    }

    private Path(start: number, length: number): Result<string> {
        let path: string;
        try {
            path = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(this.bytes.subarray(start, start + length));
        } catch {
            return Failure('EPUB archive file names must use UTF-8 encoding.');
        }
        const segments = path.endsWith('/') ? path.slice(0, -1).split('/') : path.split('/');
        if (!path || /[\\:\u0000-\u001f\u007f-\u009f]/u.test(path)
            || segments.some(segment => !segment || segment === '.' || segment === '..')) {
            return Failure('The EPUB archive contains an unsafe or non-normal file path.');
        }
        return Success(path);
    }

    private ReadDirectory(): Result<void> {
        const length = this.bytes.length;
        let end = -1;
        // The only bytes after the end record may be its declared ZIP comment.
        for (let cursor = length - 22; cursor >= Math.max(0, length - 22 - 0xffff); cursor--) {
            if (this.view.getUint32(cursor, true) === 0x06054b50
                && cursor + 22 + this.view.getUint16(cursor + 20, true) === length) {
                end = cursor;
                break;
            }
        }
        if (end < 0) { return Failure('This file is not a valid EPUB ZIP archive.'); }
        if (end >= 20 && this.view.getUint32(end - 20, true) === 0x07064b50) {
            return Failure('ZIP64 EPUB archives are not supported.');
        }
        const disk = this.view.getUint16(end + 4, true);
        const directory_disk = this.view.getUint16(end + 6, true);
        const disk_entries = this.view.getUint16(end + 8, true);
        const count = this.view.getUint16(end + 10, true);
        const directory_size = this.view.getUint32(end + 12, true);
        const directory_start = this.view.getUint32(end + 16, true);
        if (count === 0xffff || directory_size === 0xffffffff || directory_start === 0xffffffff) {
            return Failure('ZIP64 EPUB archives are not supported.');
        }
        if (disk !== 0 || directory_disk !== 0 || disk_entries !== count) {
            return Failure('Multipart EPUB archives are not supported.');
        }
        if (count > max_entries) { return Failure('EPUB archives must contain 10,000 files or fewer.'); }
        if (!this.Bounds(directory_start, directory_size, end)) { return Failure('The EPUB archive is truncated or contains invalid ZIP offsets.'); }
        if (directory_start + directory_size !== end) { return Failure('The EPUB ZIP directory is invalid.'); }

        const paths = new Set<string>();
        const ranges: { start: number; end: number }[] = [];
        let declared_bytes = 0;
        let cursor = directory_start;
        for (let index = 0; index < count; index++) {
            if (!this.Bounds(cursor, 46, end)) { return Failure('The EPUB archive is truncated or contains invalid ZIP offsets.'); }
            if (this.view.getUint32(cursor, true) !== 0x02014b50) { return Failure('The EPUB ZIP directory is invalid.'); }
            const flags = this.view.getUint16(cursor + 8, true);
            const method = this.view.getUint16(cursor + 10, true);
            const crc = this.view.getUint32(cursor + 16, true);
            const compressed_size = this.view.getUint32(cursor + 20, true);
            const size = this.view.getUint32(cursor + 24, true);
            const name_length = this.view.getUint16(cursor + 28, true);
            const extra_length = this.view.getUint16(cursor + 30, true);
            const comment_length = this.view.getUint16(cursor + 32, true);
            const entry_disk = this.view.getUint16(cursor + 34, true);
            const local_start = this.view.getUint32(cursor + 42, true);
            if (compressed_size === 0xffffffff || size === 0xffffffff || local_start === 0xffffffff || entry_disk === 0xffff) {
                return Failure('ZIP64 EPUB archives are not supported.');
            }
            if (entry_disk !== 0) { return Failure('Multipart EPUB archives are not supported.'); }
            if (flags & 0x2041) { return Failure('Encrypted EPUB archives are not supported.'); }
            if (flags & ~0x080e) { return Failure('The EPUB archive uses unsupported ZIP features.'); }
            if (method !== 0 && method !== 8) { return Failure('The EPUB archive uses an unsupported ZIP compression method.'); }
            if (size > max_entry_bytes) { return Failure('Each file inside an EPUB must be 20 MB or smaller.'); }
            declared_bytes += size;
            if (declared_bytes > max_expanded_bytes) { return Failure('The expanded EPUB must be 100 MB or smaller.'); }
            if (method === 0 && compressed_size !== size) { return Failure('The EPUB archive contains inconsistent file sizes.'); }
            if (!this.Bounds(cursor + 46, name_length + extra_length + comment_length, end)) { return Failure('The EPUB archive is truncated or contains invalid ZIP offsets.'); }
            const parsed_path = this.Path(cursor + 46, name_length);
            if (!parsed_path.ok) { return parsed_path; }
            const path = parsed_path.value;
            // A directory and a file with the same name are ambiguous resources, too.
            const path_key = path.endsWith('/') ? path.slice(0, -1) : path;
            if (paths.has(path_key)) { return Failure('The EPUB archive contains duplicate file paths.'); }
            paths.add(path_key);
            const extra = this.Extra(cursor + 46 + name_length, extra_length);
            if (!extra.ok) { return extra; }

            if (!this.Bounds(local_start, 30, directory_start)) { return Failure('The EPUB archive is truncated or contains invalid ZIP offsets.'); }
            if (this.view.getUint32(local_start, true) !== 0x04034b50
                || this.view.getUint16(local_start + 6, true) !== flags
                || this.view.getUint16(local_start + 8, true) !== method) {
                return Failure('The EPUB archive contains an invalid local ZIP header.');
            }
            const local_name_length = this.view.getUint16(local_start + 26, true);
            const local_extra_length = this.view.getUint16(local_start + 28, true);
            const data_start = local_start + 30 + local_name_length + local_extra_length;
            if (!this.Bounds(local_start + 30, local_name_length + local_extra_length, directory_start)) { return Failure('The EPUB archive is truncated or contains invalid ZIP offsets.'); }
            if (local_name_length !== name_length
                || !this.bytes.subarray(cursor + 46, cursor + 46 + name_length)
                    .every((byte, offset) => byte === this.bytes[local_start + 30 + offset])) {
                return Failure('The EPUB archive contains conflicting file paths.');
            }
            const local_extra = this.Extra(local_start + 30 + local_name_length, local_extra_length);
            if (!local_extra.ok) { return local_extra; }
            const local_crc = this.view.getUint32(local_start + 14, true);
            const local_compressed = this.view.getUint32(local_start + 18, true);
            const local_size = this.view.getUint32(local_start + 22, true);
            if (local_compressed === 0xffffffff || local_size === 0xffffffff) { return Failure('ZIP64 EPUB archives are not supported.'); }
            const descriptor = !!(flags & 8);
            if ((local_crc !== crc && (!descriptor || local_crc !== 0))
                || (local_compressed !== compressed_size && (!descriptor || local_compressed !== 0))
                || (local_size !== size && (!descriptor || local_size !== 0))) {
                return Failure('The EPUB archive contains conflicting file sizes or checksums.');
            }
            if (!this.Bounds(data_start, compressed_size, directory_start)) { return Failure('The EPUB archive is truncated or contains invalid ZIP offsets.'); }
            let data_end = data_start + compressed_size;
            if (descriptor) {
                // Descriptors may include a signature; the unsigned form can itself have that CRC value.
                const matches = (start: number): boolean => start + 12 <= directory_start
                    && this.view.getUint32(start, true) === crc
                    && this.view.getUint32(start + 4, true) === compressed_size
                    && this.view.getUint32(start + 8, true) === size;
                if (data_end + 16 <= directory_start && this.view.getUint32(data_end, true) === 0x08074b50 && matches(data_end + 4)) {
                    data_end += 16;
                } else if (matches(data_end)) {
                    data_end += 12;
                } else {
                    return Failure('The EPUB archive contains an invalid ZIP data descriptor.');
                }
            }
            ranges.push({ start: local_start, end: data_end });
            if (path.endsWith('/')) {
                if (size !== 0 || crc !== 0) { return Failure('The EPUB archive contains an invalid directory entry.'); }
            } else {
                this.entries.set(path, { path, method, crc, compressed_size, size, data_start });
            }
            cursor += 46 + name_length + extra_length + comment_length;
        }
        if (cursor !== end) { return Failure('The EPUB ZIP directory has an invalid size or entry count.'); }
        ranges.sort((left, right) => left.start - right.start);
        for (let index = 1; index < ranges.length; index++) {
            if (ranges[index].start < ranges[index - 1].end) { return Failure('The EPUB archive contains overlapping ZIP entries.'); }
        }
        return Success(undefined);
    }

    private CountBytes(size: number): boolean {
        this.expanded_bytes += size;
        return this.expanded_bytes <= max_expanded_bytes;
    }

    private async ReadEntry(entry: ZipEntry): Promise<Result<Uint8Array<ArrayBuffer>>> {
        const compressed = this.bytes.subarray(entry.data_start, entry.data_start + entry.compressed_size);
        let bytes: Uint8Array<ArrayBuffer>;
        if (entry.method === 0) {
            if (!this.CountBytes(entry.size)) { return Failure('The expanded EPUB must be 100 MB or smaller.'); }
            bytes = compressed.slice();
        } else {
            let decompressor: DecompressionStream;
            try {
                decompressor = new DecompressionStream('deflate-raw');
            } catch {
                return Failure('This browser does not support EPUB decompression. Please use an up-to-date browser.');
            }
            const reader = new Blob([compressed]).stream().pipeThrough(decompressor).getReader();
            bytes = new Uint8Array(entry.size);
            let length = 0;
            let complete = false;
            try {
                for (;;) {
                    const result = await reader.read();
                    if (result.done) { break; }
                    if (!this.CountBytes(result.value.byteLength)) { return Failure('The expanded EPUB must be 100 MB or smaller.'); }
                    if (length + result.value.byteLength > entry.size || length + result.value.byteLength > max_entry_bytes) {
                        return Failure(`The EPUB file ${EntryName(entry.path)} exceeds its supported expanded size.`);
                    }
                    bytes.set(result.value, length);
                    length += result.value.byteLength;
                }
                if (length !== entry.size) { return Failure(`The EPUB file ${EntryName(entry.path)} has an incorrect expanded size.`); }
                complete = true;
            } catch {
                return Failure(`The EPUB file ${EntryName(entry.path)} could not be decompressed.`);
            } finally {
                if (!complete) {
                    try { await reader.cancel(); } catch { /* The decompressor may already be errored. */ }
                }
                reader.releaseLock();
            }
        }
        if (Crc32(bytes) !== entry.crc) { return Failure(`The EPUB file ${EntryName(entry.path)} failed its checksum and may be damaged.`); }
        return Success(bytes);
    }
}
