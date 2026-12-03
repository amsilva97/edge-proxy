import path from 'path';
import { EdgeBlockData, EdgeDirectiveContext, EdgeDirectives, EdgePrimitive, EdgeSlot } from './edgeDirective';

/** Folders inside the nginx root that hold app-managed files */
export interface NginxDirs {
    root: string;
    sitesAvailable: string;
    sitesEnabled: string;
    ssl: string;
    /** Certificates turned off in the app: kept here so nginx still holds every file */
    sslDisabled: string;
    snippets: string;
    roles: string;
}

export function GetNginxDirs(nginxRoot: string): NginxDirs {
    return {
        root: nginxRoot,
        sitesAvailable: path.join(nginxRoot, 'sites-available'),
        sitesEnabled: path.join(nginxRoot, 'sites-enabled'),
        ssl: path.join(nginxRoot, 'ssl'),
        sslDisabled: path.join(nginxRoot, 'ssl-disabled'),
        snippets: path.join(nginxRoot, 'snippets'),
        roles: path.join(nginxRoot, 'roles'),
    };
}

/** Extension the app writes certificates with, unless a cert's meta says otherwise */
export const DEFAULT_CERT_EXT = '.cert';
export const KEY_EXT = '.key';
/** Certificate extensions recognised in an existing nginx ssl folder, in order of preference */
export const CERT_EXTS = ['.cert', '.crt', '.pem'] as const;

const SSL_EXT_PATTERN = /\.(cert|crt|pem|key)$/;
const NEEDS_QUOTES = /[\s;{}#"']/;
/** How an explicit empty string ("") from a config is stored, so it is not mistaken for an unset slot */
const EMPTY_VALUE = '""';

export interface BuildOptions {
    nginxRoot: string;
    /** Certificate extension per ssl name (for certs that were imported as .crt or .pem) */
    certExts?: Readonly<Record<string, string>>;
}

function isPathPrimitive(primitive: EdgePrimitive | undefined): primitive is 'ssl' | 'snippet' | 'role' {
    return primitive === 'ssl' || primitive === 'snippet' || primitive === 'role';
}

function dirForPrimitive(dirs: NginxDirs, primitive: 'ssl' | 'snippet' | 'role'): string {
    if (primitive === 'ssl') return dirs.ssl;
    if (primitive === 'snippet') return dirs.snippets;
    return dirs.roles;
}

/** Quotes a value when nginx would otherwise split or misread it */
export function QuoteNginxValue(value: string): string {
    if (value !== '' && !NEEDS_QUOTES.test(value)) return value;
    return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * Splits a block's values from its children. Children are always the last item, but the number
 * of header values varies (optional slots, or extras like `location ~ ^/api/`).
 */
function splitContext(rest: EdgeBlockData[]): { slotVals: EdgeBlockData[]; children: EdgeBlockData[] } {
    const last = rest[rest.length - 1];
    if (!Array.isArray(last)) return { slotVals: rest, children: [] };
    return { slotVals: rest.slice(0, -1), children: last as unknown as EdgeBlockData[] };
}

/** Converts edge block data to Nginx configuration */
export function BuildNginxConfig(blocks: EdgeBlockData[], options: BuildOptions): string {
    const dirs = GetNginxDirs(options.nginxRoot);
    const certExts = options.certExts ?? {};

    function childContext(name: string): EdgeDirectiveContext {
        const val = (EdgeDirectiveContext as Record<string, unknown>)[name];
        if (typeof val === 'number') return val as EdgeDirectiveContext;
        return EdgeDirectiveContext.any;
    }

    function pathSlotValue(name: string, value: string, primitive: 'ssl' | 'snippet' | 'role'): string {
        // absolute paths point outside the app's folders (e.g. /etc/nginx/proxy_params): keep them as written
        if (path.isAbsolute(value)) return value;
        if (primitive !== 'ssl') return path.join(dirForPrimitive(dirs, primitive), value);
        const ext = name.endsWith('_key') ? KEY_EXT : (certExts[value] ?? DEFAULT_CERT_EXT);
        return path.join(dirs.ssl, value + ext);
    }

    function _build(block: EdgeBlockData, indent: number, context: EdgeDirectiveContext = EdgeDirectiveContext.any): string {
        const [name, ...rest] = block;
        const pad = '    '.repeat(indent);
        const directive = EdgeDirectives.find(d => d.key === name && (d.context & context) !== 0)
            ?? EdgeDirectives.find(d => d.key === name);
        const nonCtxParams = directive?.params.filter(p => p.primitive !== 'context') ?? [];
        const hasContext = directive?.params.some(p => p.primitive === 'context') ?? false;

        const applySlots = (vals: unknown[]) =>
            vals.map((v, i) => {
                if (v === EMPTY_VALUE) return EMPTY_VALUE;
                if (!v && v !== 0) return '';
                const slot = nonCtxParams[i];
                if (isPathPrimitive(slot?.primitive)) return QuoteNginxValue(pathSlotValue(name, String(v), slot.primitive));
                const suffix = slot?.suffix ?? slot?.subSlot?.suffix;
                return QuoteNginxValue(suffix ? `${v}${suffix}` : String(v));
            }).filter(Boolean);

        // custom values are stored exactly as they should be written (already quoted where needed)
        if (name === 'custom_directive') {
            const [customKey, customValue] = rest as unknown as string[];
            if (!customKey) return '';
            return customValue ? `${pad}${customKey} ${customValue};` : `${pad}${customKey};`;
        }

        if (name === 'custom_context') {
            const { slotVals, children } = splitContext(rest);
            const [contextName, ...extraData] = slotVals as unknown as string[];
            if (!contextName) return '';
            const inner = children.map(c => _build(c, indent + 1, EdgeDirectiveContext.any)).filter(Boolean).join('\n');
            const parts = [contextName, ...extraData.filter(Boolean)];
            return `${pad}${parts.join(' ')} {\n${inner}\n${pad}}`;
        }

        const nextCtx = childContext(name);
        if (hasContext) {
            const { slotVals, children } = splitContext(rest);
            const inner = children.map(c => _build(c, indent + 1, nextCtx)).filter(Boolean).join('\n');
            const params = applySlots(slotVals);
            const header = params.length ? `${name} ${params.join(' ')}` : name;
            return `${pad}${header} {\n${inner}\n${pad}}`;
        }

        // directives that take no values at all (e.g. internal) are written bare
        if (directive && directive.params.length === 0) return `${pad}${name};`;
        const values = applySlots(rest);
        if (values.length === 0) return '';
        return `${pad}${name} ${values.join(' ')};`;
    }

    return blocks.map(b => _build(b, 0)).filter(Boolean).join('\n') + '\n';
}

type Token = { type: 'word' | '{' | '}' | ';'; value: string };

function tokenize(input: string): Token[] {
    const tokens: Token[] = [];
    let i = 0;
    while (i < input.length) {
        if (/\s/.test(input[i])) { i++; continue; }
        if (input[i] === '#') { while (i < input.length && input[i] !== '\n') i++; continue; }
        if (input[i] === '"' || input[i] === "'") {
            const quote = input[i++];
            let val = '';
            while (i < input.length && input[i] !== quote) {
                // nginx only unescapes \" \' and \\ — keep other backslashes (e.g. the \. in a regex)
                if (input[i] === '\\' && ['"', "'", '\\'].includes(input[i + 1])) i++;
                val += input[i++];
            }
            i++; // closing quote
            tokens.push({ type: 'word', value: val });
            continue;
        }
        if (input[i] === '{') { tokens.push({ type: '{', value: '{' }); i++; continue; }
        if (input[i] === '}') { tokens.push({ type: '}', value: '}' }); i++; continue; }
        if (input[i] === ';') { tokens.push({ type: ';', value: ';' }); i++; continue; }
        // anything else is part of a word — stop at whitespace or special chars
        let word = '';
        while (i < input.length && !/[\s{};#"']/.test(input[i])) word += input[i++];
        if (word) tokens.push({ type: 'word', value: word });
    }
    return tokens;
}

/**
 * Turns a file path from a config into the app's name for it (ssl/snippet/role name).
 * Paths outside the app's folder stay as absolute paths so they are written back unchanged.
 */
function toAppName(value: string, directive: string, primitive: 'ssl' | 'snippet' | 'role', dirs: NginxDirs, options: ParseOptions): string {
    const absolute = path.resolve(dirs.root, value);
    const relative = path.relative(dirForPrimitive(dirs, primitive), absolute);
    const isOutside = !relative || relative.startsWith('..') || path.isAbsolute(relative) || relative.includes(path.sep);
    if (isOutside) return absolute;
    if (primitive !== 'ssl') return relative;
    // only use an ssl name when building it back gives the same file (fullchain.pem with no pair stays a path)
    const name = relative.replace(SSL_EXT_PATTERN, '');
    const certExt = options.knownSsls?.[name];
    if (certExt === undefined) return absolute;
    const expectedExt = directive.endsWith('_key') ? KEY_EXT : certExt;
    return relative === name + expectedExt ? name : absolute;
}

export interface ParseOptions {
    /** Certificate extension per app ssl name; ssl paths that don't match one of these stay absolute paths */
    knownSsls?: Readonly<Record<string, string>>;
}

/** Parses Nginx configuration into edge block data */
export function ParseNginxConfig(nginxConfig: string, nginxRoot: string, options: ParseOptions = {}): EdgeBlockData[] {
    const dirs = GetNginxDirs(nginxRoot);

    // BuildNginxConfig transforms certain slot values into full paths, have to undo that here
    function reverseSlot(directive: string, value: string, slot: EdgeSlot | undefined): unknown {
        // an explicit "" in the config is a real value; a bare empty slot means "not set" to the editor
        if (value === '') return EMPTY_VALUE;
        if (!slot) return value; // extra values (e.g. server_name with multiple names) just pass through
        if (isPathPrimitive(slot.primitive)) return toAppName(value, directive, slot.primitive, dirs, options);
        // some slots have a suffix baked in (e.g. "ms", "s") — strip it so the value round-trips cleanly
        const suffix = slot.suffix ?? slot.subSlot?.suffix;
        if (suffix && value.endsWith(suffix)) return value.slice(0, -suffix.length);
        // tried leaving numbers as strings but the block data comparison broke
        if (slot.primitive === 'number') { const n = Number(value); return isNaN(n) ? value : n; }
        return value;
    }

    const tokens = tokenize(nginxConfig);
    let pos = 0;

    function peek(): Token | undefined { return tokens[pos]; }
    function consume(): Token { return tokens[pos++]; }

    function parseBlocks(): EdgeBlockData[] {
        const blocks: EdgeBlockData[] = [];
        // stop at } so the caller can consume it — don't consume it here or nesting breaks
        while (pos < tokens.length && peek()?.type !== '}') {
            const block = parseStatement();
            if (block) blocks.push(block);
        }
        return blocks;
    }

    function parseStatement(): EdgeBlockData | null {
        const keyToken = consume();
        if (!keyToken || keyToken.type !== 'word') return null; // garbage token, skip
        const key = keyToken.value;
        // unknown keys are written back verbatim, so keep quotes (e.g. the "" key inside a map block)
        const customKey = QuoteNginxValue(key);

        // collect all value tokens before we hit a { or ;
        const vals: string[] = [];
        while (pos < tokens.length && peek()!.type === 'word') vals.push(consume().value);
        // unknown directives keep every value, re-quoted, as one string so nothing is dropped
        const customValue = vals.map(QuoteNginxValue).join(' ');

        const next = peek();

        if (next?.type === ';') {
            consume();
            const directive = EdgeDirectives.find(d => d.key === key);
            // unrecognized directive — wrap it so BuildNginxConfig can reproduce it
            if (!directive) return ['custom_directive', customKey as never, customValue as never];
            const nonCtxParams = directive.params.filter(p => p.primitive !== 'context');
            const reversed = vals.map((v, i) => reverseSlot(key, v, nonCtxParams[i]));
            return [key, ...reversed] as unknown as EdgeBlockData;
        }

        if (next?.type === '{') {
            consume();
            const children = parseBlocks();
            if (peek()?.type === '}') consume(); // eat the closing brace
            const directive = EdgeDirectives.find(d => d.key === key);
            // unknown block context (geo, map, etc.) — custom_context takes [name, extraData?, children]
            if (!directive) return ['custom_context', customKey as never, customValue as never, children as never];
            const nonCtxParams = directive.params.filter(p => p.primitive !== 'context');
            const reversed = vals.map((v, i) => reverseSlot(key, v, nonCtxParams[i]));
            // children always go at the end, after the slot values — matches how BuildNginxConfig reads them
            return [key, ...reversed, children] as unknown as EdgeBlockData;
        }

        return null;
    }

    return parseBlocks();
}

/** Lists the app-managed names (ssl, snippet or role) a config refers to. Paths outside the app's folders are left out. */
export function FindUsedDirectiveValues(blocks: EdgeBlockData[], primitiveKey: EdgePrimitive): string[] {
    const values: Set<string> = new Set();
    function walk(items: EdgeBlockData[]) {
        for (const block of items) {
            const [name, ...rest] = block;
            const directive = EdgeDirectives.find(d => d.key === name);
            if (!directive) continue;
            const nonCtxParams = directive.params.filter(p => p.primitive !== 'context');
            const hasContext = directive.params.some(p => p.primitive === 'context');
            nonCtxParams.forEach((param, i) => {
                const value = rest[i];
                if (param.primitive !== primitiveKey || !value) return;
                if (isPathPrimitive(param.primitive) && path.isAbsolute(String(value))) return;
                values.add(String(value));
            });
            // children are the last item, however many header values the block has
            if (hasContext) walk(splitContext(rest).children);
        }
    }
    walk(blocks);
    return [...values];
}
