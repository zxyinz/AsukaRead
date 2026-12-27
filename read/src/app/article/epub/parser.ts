import { GenerateUUID } from '../../common/uuid';
import type { Article, ArticleSection, ArticleImage } from '../article';
import { ArticleSectionType } from '../article';
import { MarkdownDecorations } from '../markdown-decoration';
import { Failure, Success, type Result } from '../../common/result';
import { RemoveEpubNavigation, type EpubTocTarget } from './navigation';
import { RemoveMissingChapterReferences } from './references';
import { EpubZip } from './zip';

interface ManifestItem {
    id: string;
    path?: string;
    media_type: string;
    properties: string[];
    fallback?: string;
}

interface EpubLink { path?: string; url?: string; fragment?: string; }

const container_origin = 'https://epub.invalid';
const max_chapters = 1000;
const max_characters = 5_000_000;
const raster_types = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp']);
const omitted_tags = new Set(['script', 'style', 'head', 'title', 'link', 'meta', 'base', 'iframe', 'frame', 'frameset',
    'object', 'embed', 'applet', 'form', 'input', 'button', 'select', 'textarea', 'audio', 'video', 'source', 'track']);
const block_tags = new Set(['p', 'div', 'section', 'article', 'main', 'header', 'footer', 'aside', 'figure', 'figcaption',
    'address', 'details', 'summary', 'dl', 'dt', 'dd', 'nav']);

function Elements(parent: Document | Element, name: string): Element[] {
    return Array.from(parent.getElementsByTagNameNS('*', name));
}

function Children(parent: Element, name: string): Element[] {
    return Array.from(parent.children).filter(child => child.localName === name);
}

function Text(element: Element | undefined): string { return element?.textContent?.replace(/\s+/gu, ' ').trim() ?? ''; }
function Words(value: string | null): string[] { return value?.trim().split(/\s+/u).filter(Boolean) ?? []; }
function Escape(value: string): string { return value.replace(/[\\`*_{}\[\]()#+\-.!|~=$<>]/gu, '\\$&'); }

function OmittedElement(element: Element): boolean {
    return omitted_tags.has(element.localName.toLowerCase()) || element.hasAttribute('hidden') || element.getAttribute('aria-hidden') === 'true';
}

/** Ignore metadata and wrappers, while retaining chapters with captions or other reading content. */
function ImageOnlyChapter(body: Element): boolean {
    let images = 0;
    const visit = (node: Node): boolean => {
        if (node.nodeType === 3 || node.nodeType === 4) { return !node.textContent?.trim(); }
        if (node.nodeType !== 1) { return true; }
        const element = node as Element;
        const tag = element.localName.toLowerCase();
        if (OmittedElement(element) || tag === 'desc' && element.namespaceURI === 'http://www.w3.org/2000/svg') { return true; }
        if (tag === 'img' || tag === 'image') { images++; return true; }
        return tag !== 'hr' && Array.from(element.childNodes).every(visit);
    };
    return visit(body) && images === 1;
}

function Fence(text: string, minimum: number): string {
    let length = minimum;
    for (const match of text.matchAll(/`+/gu)) length = Math.max(length, match[0].length + 1);
    return '`'.repeat(length);
}

/** Collapse structural separators while preserving literal fenced-code whitespace. */
function NormalizeWhitespace(markdown: string): string {
    const output: string[] = [];
    let fence: string | undefined;
    for (const source of markdown.split('\n')) {
        const fence_line = source.replace(/^[ \t]*(?:(?:>|[-+*]|\d+[.)])[ \t]+)*/u, '');
        if (fence) {
            output.push(source);
            if (fence_line === fence) {
                fence = undefined;
            }
        } else {
            const line = source.replace(/[ \t]+$/u, '');
            if (/^`{3,}$/u.test(fence_line)) {
                fence = fence_line;
            }
            if (line || output.at(-1) !== '') {
                output.push(line);
            }
        }
    }
    return output.join('\n').trim();
}

/** Resolve URI paths inside the ZIP, never against the reader's own URL. */
function Link(reference: string, base = ''): EpubLink {
    if (!reference.trim() || /[\u0000-\u001f\u007f\\]/u.test(reference)) {
        return {};
    }
    try {
        const base_url = `${container_origin}/${base.split('/').map(part => encodeURIComponent(part)).join('/')}`;
        const url = new URL(reference.trim(), base_url);
        if (url.origin !== container_origin) {
            return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? { url: url.href } : {};
        }
        const path = decodeURIComponent(url.pathname.slice(1));
        if (!path || /[\u0000-\u001f\u007f\\]/u.test(path) || path.split('/').some(part => part === '.' || part === '..')) {
            return {};
        }
        const fragment = url.hash ? decodeURIComponent(url.hash.slice(1)) : undefined;
        return { path, ...(fragment ? { fragment } : {}) };
    } catch { return {}; }
}

function Decode(bytes: Uint8Array): Result<string> {
    let encoding = 'utf-8';
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
        encoding = 'utf-16le';
    } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
        encoding = 'utf-16be';
    } else {
        const declaration = new TextDecoder('ascii').decode(bytes.subarray(0, 200));
        const declared = /^\s*<\?xml[^>]*\bencoding\s*=\s*['"]([^'"]+)['"]/iu.exec(declaration)?.[1];
        if (declared) {
            encoding = declared;
        }
    }
    try {
        return Success(new TextDecoder(encoding, { fatal: true }).decode(bytes));
    } catch {
        return Failure('An EPUB document has an unsupported or invalid text encoding.');
    }
}

function Xml(bytes: Uint8Array, name: string): Result<Document> {
    const decoded_source = Decode(bytes);
    if (!decoded_source.ok) {
        return decoded_source;
    }
    let source = decoded_source.value;
    // Standard EPUB 2 public XHTML doctypes are harmless. Custom entity declarations
    // and internal DTD subsets are unnecessary and are never processed.
    if (/<!ENTITY\s|<!DOCTYPE[^>]*\[/iu.test(source)) {
        return Failure('EPUB XML entity declarations are not supported.');
    }
    const parser = new DOMParser();
    const entities = new Map<string, string>();
    let too_many_entities = false;
    source = source.replace(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->|&([a-z][a-z\d]+);/giu, (original, name: string | undefined) => {
        if (!name || ['amp', 'lt', 'gt', 'quot', 'apos'].includes(name)) {
            return original;
        }
        let decoded = entities.get(name);
        if (decoded === undefined) {
            if (entities.size >= 4096) {
                too_many_entities = true;
                return original;
            }
            // Only a validated entity name enters this inert HTML parser, never
            // publication HTML or attributes that could initiate a network load.
            const text = parser.parseFromString(original, 'text/html').body.textContent ?? original;
            decoded = text === original ? original : Array.from(text, character => `&#${character.codePointAt(0)};`).join('');
            entities.set(name, decoded);
        }
        return decoded;
    });
    if (too_many_entities) {
        return Failure('An EPUB document contains too many XML entities.');
    }
    const document = parser.parseFromString(source, 'application/xml');
    if (Elements(document, 'parsererror').length || !document.documentElement) {
        return Failure(`The EPUB contains invalid XML in “${name}”.`);
    }
    let count = 0;
    const pending: { node: Node; depth: number }[] = [{ node: document.documentElement, depth: 0 }];
    while (pending.length) {
        const entry = pending.pop()!;
        if (++count > 250_000 || entry.depth > 100) {
            return Failure('An EPUB document is too complex to import.');
        }
        for (const child of Array.from(entry.node.childNodes)) pending.push({ node: child, depth: entry.depth + 1 });
    }
    return Success(document);
}

/** Import semantic content only; publisher HTML/CSS never enters the live DOM. */
export async function ParseEpub(bytes: ArrayBuffer, file_name: string): Promise<Result<{ article: Article; assets: Map<string, Blob> }>> {
    const opened = EpubZip.Open(bytes);
    if (!opened.ok) {
        return opened;
    }
    const zip = opened.value;
    const encrypted = new Set<string>();
    const read = async (path: string): Promise<Result<Uint8Array<ArrayBuffer>>> => {
        if (encrypted.has(path)) {
            return Failure('Encrypted EPUB content is not supported.');
        }
        return zip.Read(path);
    };
    const read_xml = async (path: string): Promise<Result<Document>> => {
        const data = await read(path);
        if (!data.ok) {
            return data;
        }
        return Xml(data.value, path);
    };
    if (!zip.Has('mimetype')) {
        return Failure('This file is not a valid EPUB book.');
    }
    const mimetype = await read('mimetype');
    if (!mimetype.ok) {
        return mimetype;
    }
    const decoded_mimetype = Decode(mimetype.value);
    if (!decoded_mimetype.ok) {
        return decoded_mimetype;
    }
    if (decoded_mimetype.value !== 'application/epub+zip') {
        return Failure('This file is not a valid EPUB book.');
    }
    const container_result = await read_xml('META-INF/container.xml');
    if (!container_result.ok) {
        return container_result;
    }
    const container = container_result.value;
    const rootfile = Elements(container, 'rootfile').find(element => element.getAttribute('media-type') === 'application/oebps-package+xml')
        ?? Elements(container, 'rootfile')[0];
    const package_path = Link(rootfile?.getAttribute('full-path') ?? '').path;
    if (!package_path) {
        return Failure('The EPUB does not identify its package document.');
    }

    if (zip.Has('META-INF/encryption.xml')) {
        const encryption_result = await read_xml('META-INF/encryption.xml');
        if (!encryption_result.ok) {
            return encryption_result;
        }
        const encryption = encryption_result.value;
        for (const reference of Elements(encryption, 'CipherReference')) {
            const path = Link(reference.getAttribute('URI') ?? '').path;
            if (path) {
                encrypted.add(path);
            }
        }
    }
    const package_result = await read_xml(package_path);
    if (!package_result.ok) {
        return package_result;
    }
    const document = package_result.value;
    const package_element = document.documentElement;
    if (package_element.localName !== 'package' || !/^[23](?:\.|$)/u.test(package_element.getAttribute('version') ?? '')) {
        return Failure('Choose an EPUB 2 or EPUB 3 book.');
    }
    const metadata = Children(package_element, 'metadata')[0];
    const manifest_element = Children(package_element, 'manifest')[0];
    const spine_element = Children(package_element, 'spine')[0];
    if (!metadata || !manifest_element || !spine_element) {
        return Failure('The EPUB package is missing metadata, its manifest, or its reading order.');
    }
    const fixed_layout = Elements(metadata, 'meta').some(meta =>
        meta.getAttribute('property') === 'rendition:layout' && Text(meta).toLowerCase() === 'pre-paginated'
        || meta.getAttribute('name') === 'fixed-layout' && meta.getAttribute('content')?.toLowerCase() === 'true');
    if (fixed_layout || Elements(spine_element, 'itemref').some(item => Words(item.getAttribute('properties')).includes('rendition:layout-pre-paginated'))) {
        return Failure('Fixed-layout EPUB books are not supported. Choose a reflowable EPUB.');
    }
    const manifest = new Map<string, ManifestItem>();
    const by_path = new Map<string, ManifestItem>();
    for (const element of Children(manifest_element, 'item')) {
        const id = element.getAttribute('id') ?? '';
        if (!id || manifest.has(id)) {
            return Failure('The EPUB manifest contains missing or duplicate identifiers.');
        }
        const item: ManifestItem = {
            id, path: Link(element.getAttribute('href') ?? '', package_path).path,
            media_type: element.getAttribute('media-type')?.toLowerCase() ?? '',
            properties: Words(element.getAttribute('properties')), fallback: element.getAttribute('fallback') ?? undefined,
        };
        manifest.set(id, item);
        if (item.path) {
            by_path.set(item.path, item);
        }
    }
    const reading_order: ManifestItem[] = [];
    for (const reference of Children(spine_element, 'itemref')) {
        if (reference.getAttribute('linear') === 'no') {
            continue;
        }
        let item = manifest.get(reference.getAttribute('idref') ?? '');
        const visited = new Set<string>();
        while (item && !['application/xhtml+xml', 'text/html'].includes(item.media_type)) {
            if (visited.has(item.id)) {
                return Failure('The EPUB contains circular chapter fallbacks.');
            }
            visited.add(item.id);
            item = item.fallback ? manifest.get(item.fallback) : undefined;
        }
        if (!item?.path) {
            return Failure('An EPUB chapter is missing or is not supported XHTML content.');
        }
        if (reading_order.some(existing => existing.path === item.path)) {
            return Failure('The EPUB reading order repeats a chapter.');
        }
        reading_order.push(item);
    }
    if (!reading_order.length) {
        return Failure('The EPUB has no readable chapters.');
    }
    const section_ids = new Map(reading_order.map(item => [item.path!, GenerateUUID('chapter')]));
    const navigation_paths = new Set(Array.from(manifest.values()).filter(item => item.properties.includes('nav')).map(item => item.path));
    const guide_targets: EpubTocTarget[] = [];
    for (const guide of Children(package_element, 'guide')) {
        for (const reference of Children(guide, 'reference')) {
            if (!Words(reference.getAttribute('type')).includes('toc')) {
                continue;
            }
            const target = Link(reference.getAttribute('href') ?? '', package_path);
            if (target.path) {
                guide_targets.push({ path: target.path, ...(target.fragment ? { fragment: target.fragment } : {}) });
            }
        }
    }
    const chapter_titles = new Map<string, string>();
    const navigation = Array.from(manifest.values()).find(item => item.properties.includes('nav'));
    if (navigation?.path) {
        const navigation_result = await read_xml(navigation.path);
        if (!navigation_result.ok) {
            return navigation_result;
        }
        const navigation_document = navigation_result.value;
        const toc = Elements(navigation_document, 'nav').find(element => Words(element.getAttributeNS('http://www.idpf.org/2007/ops', 'type')
            ?? element.getAttribute('epub:type')).includes('toc'));
        if (toc) {
            for (const anchor of Elements(toc, 'a')) {
                const path = Link(anchor.getAttribute('href') ?? '', navigation.path).path;
                const title = Text(anchor);
                if (path && title && !chapter_titles.has(path)) {
                    chapter_titles.set(path, title);
                }
            }
        }
    }
    const ncx = manifest.get(spine_element.getAttribute('toc') ?? '')
        ?? Array.from(manifest.values()).find(item => item.media_type === 'application/x-dtbncx+xml');
    if (ncx?.path) {
        const ncx_result = await read_xml(ncx.path);
        if (!ncx_result.ok) {
            return ncx_result;
        }
        const ncx_document = ncx_result.value;
        for (const point of Elements(ncx_document, 'navPoint')) {
            const path = Link(Children(point, 'content')[0]?.getAttribute('src') ?? '', ncx.path).path;
            const title = Text(Children(point, 'navLabel')[0]);
            if (path && title && !chapter_titles.has(path)) {
                chapter_titles.set(path, title);
            }
        }
    }

    const assets = new Map<string, Blob>();
    const asset_ids = new Map<string, string>();
    const sections: ArticleSection[] = [];
    let cover: ArticleImage | undefined;
    let total_characters = 0;
    let last_yield = performance.now();
    for (const item of reading_order) {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        const path = item.path!;
        const chapter_result = await read_xml(path);
        if (!chapter_result.ok) {
            return chapter_result;
        }
        const chapter = chapter_result.value;
        const body = Elements(chapter, 'body')[0];
        if (!body) {
            return Failure(`The EPUB chapter “${path}” has no body.`);
        }
        const removed_navigation = RemoveEpubNavigation(body, {
            path, navigation_document: navigation_paths.has(path), guide_targets,
        });
        const heading = Array.from(body.getElementsByTagName('*')).find(element => /^h[1-6]$/u.test(element.localName));
        const title = (removed_navigation ? Text(heading) : '') || chapter_titles.get(path) || Text(heading)
            || (removed_navigation ? '' : Text(Elements(chapter, 'title')[0])) || `Chapter ${sections.length + 1}`;
        const section: ArticleSection = {
            id: section_ids.get(path)!, type: ArticleSectionType.CHAPTER, title, content: '', header: '', footer: '', other: [], decorations: [], images: [], references: [],
        };
        const children = async (element: Element): Promise<Result<string>> => {
            let output = '';
            for (const child of Array.from(element.childNodes)) {
                if (performance.now() - last_yield >= 8) {
                    await new Promise<void>(resolve => setTimeout(resolve, 0));
                    last_yield = performance.now();
                }
                const rendered = await render(child);
                if (!rendered.ok) {
                    return rendered;
                }
                output += rendered.value;
            }
            return Success(output);
        };
        const image = async (element: Element): Promise<Result<string>> => {
            const alt = element.getAttribute('alt') ?? element.getAttribute('aria-label') ?? '';
            const source = element.getAttribute('src') ?? element.getAttribute('href') ?? element.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? '';
            const image_path = Link(source, path).path;
            const resource = image_path ? by_path.get(image_path) : undefined;
            let asset: { id: string; mime_type: string } | undefined;
            if (image_path && resource && raster_types.has(resource.media_type)) {
                let id = asset_ids.get(image_path);
                if (!id) {
                    const data = await read(image_path);
                    if (!data.ok) {
                        return data;
                    }
                    id = GenerateUUID('image');
                    assets.set(id, new Blob([data.value], { type: resource.media_type }));
                    asset_ids.set(image_path, id);
                }
                asset = { id, mime_type: resource.media_type };
            }
            const id = `epub_img_${section.images.length + 1}`;
            section.images.push({ id, alt, ...(asset ? { asset } : {}), ...(element.hasAttribute('title') ? { title: element.getAttribute('title')! } : {}) });
            return Success(`{{image:${id}}}`);
        };
        const render = async (node: Node): Promise<Result<string>> => {
            if (node.nodeType === 3 || node.nodeType === 4) {
                return Success(Escape((node.nodeValue ?? '').replace(/\s+/gu, ' ')));
            }
            if (node.nodeType !== 1) {
                return Success('');
            }
            const element = node as Element;
            const tag = element.localName.toLowerCase();
            if (OmittedElement(element)) {
                return Success('');
            }
            if (tag === 'img' || tag === 'image') {
                return image(element);
            }
            if (tag === 'br') {
                return Success('\n');
            }
            if (tag === 'hr') {
                return Success('\n\n---\n\n');
            }
            if (tag === 'pre') {
                const text = element.textContent?.replace(/\r\n?/gu, '\n').replace(/^\n|\n$/gu, '') ?? '';
                const fence = Fence(text, 3);
                return Success(`\n\n${fence}\n${text}\n${fence}\n\n`);
            }
            if (tag === 'code' || tag === 'kbd' || tag === 'samp') {
                const text = (element.textContent ?? '').replace(/\s+/gu, ' ');
                if (!text) {
                    return Success('');
                }
                const fence = Fence(text, 1);
                const pad = /^`|`$/u.test(text) || (/^ | $/u.test(text) && /\S/u.test(text));
                return Success(`${fence}${pad ? ' ' : ''}${text}${pad ? ' ' : ''}${fence}`);
            }
            if (tag === 'ul' || tag === 'ol') {
                const rows: string[] = [];
                const start = Math.max(1, Math.min(1_000_000, Number.parseInt(element.getAttribute('start') ?? '1', 10) || 1));
                for (const child of Children(element, 'li')) {
                    const rendered = await children(child);
                    if (!rendered.ok) {
                        return rendered;
                    }
                    const lines = NormalizeWhitespace(rendered.value).split('\n');
                    const marker = `${tag === 'ol' ? `${start + rows.length}.` : '-'} `;
                    const indentation = ' '.repeat(marker.length);
                    rows.push(marker + lines[0] + lines.slice(1).map(line => `\n${line ? indentation + line : ''}`).join(''));
                }
                return Success(`\n\n${rows.join('\n')}\n\n`);
            }
            if (tag === 'table') {
                const rows: string[][] = [];
                for (const row of Elements(element, 'tr')) {
                    const cells: string[] = [];
                    for (const cell of Array.from(row.children).filter(child => ['td', 'th'].includes(child.localName))) {
                        const rendered = await children(cell);
                        if (!rendered.ok) {
                            return rendered;
                        }
                        cells.push(rendered.value.trim().replace(/\n+/gu, ' '));
                    }
                    if (cells.length) {
                        rows.push(cells);
                    }
                }
                if (!rows.length) {
                    return Success('');
                }
                const columns = rows.reduce((maximum, row) => Math.max(maximum, row.length), 0);
                // Ragged tables must not expand a small source into a huge padded grid.
                if (columns * rows.length > 1_000_000) {
                    return Failure('An EPUB table is too complex to import.');
                }
                const lines = rows.map(row => `| ${Array.from({ length: columns }, (_, index) => row[index] ?? '').join(' | ')} |`);
                lines.splice(1, 0, `| ${Array.from({ length: columns }, () => '---').join(' | ')} |`);
                return Success(`\n\n${lines.join('\n')}\n\n`);
            }
            const rendered = await children(element);
            if (!rendered.ok) {
                return rendered;
            }
            const content = rendered.value;
            if (tag === 'a') {
                const target = Link(element.getAttribute('href') ?? '', path);
                const section_id = target.path ? section_ids.get(target.path) : undefined;
                if ((!target.url && !section_id) || !content.trim()) {
                    return Success(content);
                }
                const id = `epub_ref_${section.references.length + 1}`;
                section.references.push({ id, text: content, ...(target.url ? { url: target.url } : { target: { section_id } }),
                    ...(element.hasAttribute('title') ? { title: element.getAttribute('title')! } : {}) });
                return Success(`{{reference:${id}}}`);
            }
            if (/^h[1-6]$/u.test(tag)) {
                return Success(`\n\n${'#'.repeat(Number(tag[1]))} ${content.trim()}\n\n`);
            }
            if (tag === 'strong' || tag === 'b') {
                return Success(content.trim() ? `**${content}**` : content);
            }
            if (tag === 'em' || tag === 'i') {
                return Success(content.trim() ? `_${content}_` : content);
            }
            if (tag === 'del' || tag === 's' || tag === 'strike') {
                return Success(content.trim() ? `~~${content}~~` : content);
            }
            if (tag === 'mark') {
                return Success(content.trim() ? `==${content}==` : content);
            }
            if (tag === 'blockquote') {
                return Success(`\n\n${content.trim().split('\n').map(line => `> ${line}`).join('\n')}\n\n`);
            }
            if (block_tags.has(tag)) {
                return Success(`\n\n${content.trim()}\n\n`);
            }
            return Success(content);
        };
        const rendered = await children(body);
        if (!rendered.ok) {
            return rendered;
        }
        section.content = NormalizeWhitespace(rendered.value);
        if (removed_navigation && !section.content) {
            continue;
        }
        section.decorations = MarkdownDecorations(section);
        total_characters += section.content.length + section.references.reduce((count, reference) => count + reference.text.length, 0)
            + section.images.reduce((count, image) => count + image.alt.length, 0);
        if (total_characters > max_characters) {
            return Failure('EPUB books must contain 5 million extracted characters or fewer.');
        }
        const first_image = section.images[0];
        if (!sections.length && !cover && section.images.length === 1 && first_image.asset
            && assets.get(first_image.asset.id)?.size && ImageOnlyChapter(body)) {
            cover = first_image;
            continue;
        }
        sections.push(section);
        if (sections.length > max_chapters) {
            return Failure('EPUB books must contain 1000 chapters or fewer.');
        }
    }
    if (!sections.length && !cover) {
        return Failure('The EPUB has no readable chapters.');
    }
    RemoveMissingChapterReferences(sections);
    return Success({
        article: {
            id: GenerateUUID('article'), format: 'epub', sections,
            ...(cover ? { cover } : {}),
            name: Text(Elements(metadata, 'title')[0]) || file_name.replace(/\.epub$/iu, '') || 'Untitled book',
            ...(Elements(metadata, 'creator').length ? { author: Elements(metadata, 'creator').map(creator => Text(creator)).filter(Boolean).join(', ') } : {}),
        }, assets,
    });
}
