export interface EpubTocTarget {
    path: string;
    /** Decoded fragment identifier, without the leading '#'. */
    fragment?: string;
}

interface NavigationOptions {
    navigation_document: boolean;
    guide_targets: readonly EpubTocTarget[];
    path: string;
}

const epub_namespace = 'http://www.idpf.org/2007/ops';
const list_tags = new Set(['ol', 'ul', 'dl']);
const literal_tags = new Set(['img', 'image', 'svg', 'math', 'pre', 'table', 'audio', 'video', 'object']);
const inline_tags = new Set(['a', 'span', 'b', 'strong', 'i', 'em', 'small', 'sup', 'sub']);

function Descendants(element: Element): Element[] {
    return Array.from(element.getElementsByTagName('*'));
}

function Tokens(value: string | null): string[] {
    return value?.trim().split(/\s+/u).filter(Boolean) ?? [];
}

function Types(element: Element): string[] {
    return Tokens(element.getAttributeNS(epub_namespace, 'type') ?? element.getAttribute('epub:type'));
}

function IsHeading(element: Element): boolean {
    return /^h[1-6]$/u.test(element.localName);
}

function IsTocHeading(element: Element): boolean {
    return IsHeading(element) && /^(?:table\s+of\s+contents|contents|toc|目录|目錄|目次)[\s:：.。]*$/iu.test(element.textContent?.trim() ?? '');
}

function IsTocHeadingContainer(element: Element): boolean {
    if (IsHeading(element)) {
        return IsTocHeading(element);
    }
    return ['header', 'div', 'section'].includes(element.localName)
        && Array.from(element.childNodes).every(node => node.nodeType === 1
            ? IsTocHeadingContainer(node as Element) || IsEmptyMarker(node as Element)
            : !node.textContent?.trim())
        && Descendants(element).some(IsTocHeading);
}

function IsInternalLink(element: Element): boolean {
    const href = element.getAttribute('href')?.trim();
    return !!href && !/^(?:[a-z][a-z\d+.-]*:|\/\/)/iu.test(href);
}

/** Require link entries, not merely a chapter with a lot of links mixed into prose. */
function IsLinkedText(element: Element): boolean {
    let links = 0;
    const visit = (node: Node, group_label = false): boolean => {
        if (node.nodeType === 3 || node.nodeType === 4) {
            return !node.textContent?.trim() || group_label || /^[\d\s.()、-]+$/u.test(node.textContent);
        }
        if (node.nodeType !== 1) {
            return true;
        }
        const child = node as Element;
        const tag = child.localName;
        if (literal_tags.has(tag) || IsHeading(child)) {
            return false;
        }
        if (tag === 'a' && child.hasAttribute('href')) {
            if (!IsInternalLink(child) || Descendants(child).some(descendant => literal_tags.has(descendant.localName))) {
                return false;
            }
            links++;
            return true;
        }
        const group = tag === 'li' && Array.from(child.children).some(item => list_tags.has(item.localName));
        return Array.from(child.childNodes).every(item => visit(item, group
            ? item.nodeType !== 1 || inline_tags.has((item as Element).localName)
            : group_label && inline_tags.has(tag)));
    };
    return visit(element) && links > 0;
}

/** A dedicated navigation container contains headings and link structures, with no prose or artwork. */
function IsNavigationContainer(element: Element, any_heading: boolean): boolean {
    let links = false;
    const visit = (node: Node): boolean => {
        if (node.nodeType === 3 || node.nodeType === 4) {
            return !node.textContent?.trim();
        }
        if (node.nodeType !== 1) {
            return true;
        }
        const child = node as Element;
        const tag = child.localName;
        if (literal_tags.has(tag)) {
            return false;
        }
        if (IsHeading(child)) {
            return any_heading || IsTocHeading(child);
        }
        if (list_tags.has(tag) || tag === 'p' || tag === 'a' && child.hasAttribute('href')) {
            const linked = IsLinkedText(child);
            links ||= linked;
            return linked;
        }
        return Array.from(child.childNodes).every(visit);
    };
    return visit(element) && links;
}

function IsEmptyMarker(element: Element): boolean {
    return ['a', 'span'].includes(element.localName) && !element.textContent?.trim()
        && !Descendants(element).some(child => literal_tags.has(child.localName));
}

/** Mutate the inert publication DOM before body conversion, preserving surrounding reading content. */
export function RemoveEpubNavigation(body: Element, options: NavigationOptions): boolean {
    let removed = false;
    const remove = (element: Element): void => {
        if (element === body) {
            removed ||= body.hasChildNodes();
            body.replaceChildren();
        } else if (body.contains(element)) {
            element.remove();
            removed = true;
        }
    };
    const remove_heading_before = (element: Element): void => {
        let previous = element.previousElementSibling;
        while (previous && IsEmptyMarker(previous)) {
            previous = previous.previousElementSibling;
        }
        if (previous && IsTocHeadingContainer(previous)) {
            remove(previous);
        }
    };

    // A manifest navigation document may contain real reading content alongside its navigation aids.
    for (const element of [body, ...Descendants(body)]) {
        const types = Types(element);
        const toc = types.includes('toc') || Tokens(element.getAttribute('role')).includes('doc-toc');
        const auxiliary = options.navigation_document && element.localName === 'nav'
            && types.some(type => type === 'page-list' || type === 'landmarks');
        if (toc || auxiliary) {
            if (toc) {
                remove_heading_before(element);
            }
            remove(element);
        }
    }

    const remove_region = (marker: Element): void => {
        const candidates: Element[] = [marker];
        let found_links = false;
        let sibling = marker.nextElementSibling;
        const heading_level = IsHeading(marker) ? Number(marker.localName[1]) : 0;
        while (sibling) {
            if (IsEmptyMarker(sibling)) {
                candidates.push(sibling);
            } else if (IsHeading(sibling)) {
                const subordinate = heading_level > 0 && Number(sibling.localName[1]) > heading_level;
                if ((!IsTocHeading(sibling) && !subordinate) || !sibling.nextElementSibling
                    || !IsNavigationContainer(sibling.nextElementSibling, false)) {
                    break;
                }
                candidates.push(sibling);
            } else if (IsNavigationContainer(sibling, false)) {
                found_links = true;
                candidates.push(sibling);
            } else {
                break;
            }
            sibling = sibling.nextElementSibling;
        }
        if (found_links) {
            for (const element of candidates) {
                remove(element);
            }
        }
    };

    const remove_from_container = (container: Element): void => {
        if (IsNavigationContainer(container, true)) {
            remove_heading_before(container);
            remove(container);
            return;
        }
        for (const heading of Descendants(container).filter(IsTocHeading)) {
            if (body.contains(heading)) {
                remove_region(heading);
            }
        }
        // A guide can point to an unheaded TOC before the first real chapter.
        for (const element of Array.from(container.children)) {
            if (IsEmptyMarker(element)) {
                continue;
            }
            if (!IsNavigationContainer(element, false)) {
                break;
            }
            remove(element);
        }
    };

    for (const target of options.guide_targets) {
        if (target.path !== options.path) {
            continue;
        }
        if (!target.fragment) {
            remove_from_container(body);
            continue;
        }
        const element = [body, ...Descendants(body)].find(candidate => candidate.getAttribute('id') === target.fragment
            || candidate.localName === 'a' && candidate.getAttribute('name') === target.fragment);
        if (!element) {
            continue;
        }
        let marker = element;
        if (element.localName === 'a' && element.parentElement && (IsHeading(element.parentElement)
            || element.parentElement.localName === 'p' && !element.parentElement.textContent?.trim())) {
            marker = element.parentElement;
        }
        if (IsHeading(marker) || IsEmptyMarker(marker) || marker.localName === 'p' && !marker.textContent?.trim()) {
            remove_region(marker);
        } else {
            remove_from_container(marker);
        }
    }
    return removed;
}
