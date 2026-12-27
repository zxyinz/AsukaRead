export type LatexNodeType = 'row' | 'identifier' | 'number' | 'operator' | 'text' | 'fraction' | 'sqrt' | 'superscript' | 'subscript' | 'subsuperscript';

export class LatexNode {
    constructor(readonly type: LatexNodeType, readonly content = '', readonly children: LatexNode[] = []) {
    }
}

const command_symbols: Record<string, { type: LatexNodeType; content: string }> = {
    alpha: { type: 'identifier', content: 'α' },
    beta: { type: 'identifier', content: 'β' },
    gamma: { type: 'identifier', content: 'γ' },
    delta: { type: 'identifier', content: 'δ' },
    epsilon: { type: 'identifier', content: 'ε' },
    theta: { type: 'identifier', content: 'θ' },
    lambda: { type: 'identifier', content: 'λ' },
    mu: { type: 'identifier', content: 'μ' },
    pi: { type: 'identifier', content: 'π' },
    rho: { type: 'identifier', content: 'ρ' },
    sigma: { type: 'identifier', content: 'σ' },
    tau: { type: 'identifier', content: 'τ' },
    phi: { type: 'identifier', content: 'φ' },
    omega: { type: 'identifier', content: 'ω' },
    Gamma: { type: 'identifier', content: 'Γ' },
    Delta: { type: 'identifier', content: 'Δ' },
    Theta: { type: 'identifier', content: 'Θ' },
    Lambda: { type: 'identifier', content: 'Λ' },
    Pi: { type: 'identifier', content: 'Π' },
    Sigma: { type: 'identifier', content: 'Σ' },
    Phi: { type: 'identifier', content: 'Φ' },
    Omega: { type: 'identifier', content: 'Ω' },
    sum: { type: 'operator', content: '∑' },
    prod: { type: 'operator', content: '∏' },
    int: { type: 'operator', content: '∫' },
    partial: { type: 'operator', content: '∂' },
    nabla: { type: 'operator', content: '∇' },
    infty: { type: 'operator', content: '∞' },
    times: { type: 'operator', content: '×' },
    cdot: { type: 'operator', content: '·' },
    pm: { type: 'operator', content: '±' },
    le: { type: 'operator', content: '≤' },
    leq: { type: 'operator', content: '≤' },
    ge: { type: 'operator', content: '≥' },
    geq: { type: 'operator', content: '≥' },
    neq: { type: 'operator', content: '≠' },
    approx: { type: 'operator', content: '≈' },
    to: { type: 'operator', content: '→' },
    rightarrow: { type: 'operator', content: '→' },
    leftarrow: { type: 'operator', content: '←' },
    Rightarrow: { type: 'operator', content: '⇒' },
    in: { type: 'operator', content: '∈' },
    notin: { type: 'operator', content: '∉' },
    forall: { type: 'operator', content: '∀' },
    exists: { type: 'operator', content: '∃' },
};

class LatexParser {
    private index = 0;

    constructor(private readonly source: string) {
    }

    private ParseSequence(stop_at_brace = false): LatexNode[] {
        const nodes: LatexNode[] = [];
        while (this.index < this.source.length) {
            if (stop_at_brace && this.source[this.index] === '}') {
                this.index++;
                break;
            }
            if (/\s/.test(this.source[this.index])) {
                this.index++;
                continue;
            }

            let base = this.ParseAtom();
            let superscript: LatexNode | undefined;
            let subscript: LatexNode | undefined;
            while (this.source[this.index] === '^' || this.source[this.index] === '_') {
                const marker = this.source[this.index++];
                const argument = this.ParseArgument();
                if (marker === '^') {
                    superscript = argument;
                } else {
                    subscript = argument;
                }
            }

            if (superscript && subscript) {
                base = new LatexNode('subsuperscript', '', [base, subscript, superscript]);
            } else if (superscript) {
                base = new LatexNode('superscript', '', [base, superscript]);
            } else if (subscript) {
                base = new LatexNode('subscript', '', [base, subscript]);
            }
            nodes.push(base);
        }
        return nodes;
    }

    private ParseAtom(): LatexNode {
        const character = this.source[this.index];
        if (character === '{') {
            this.index++;
            return new LatexNode('row', '', this.ParseSequence(true));
        }
        if (character === '\\') {
            return this.ParseCommand();
        }
        if (/\d/.test(character)) {
            return new LatexNode('number', this.ConsumeWhile(/[\d.]/));
        }
        if (/[A-Za-z]/.test(character)) {
            return new LatexNode('identifier', this.ConsumeWhile(/[A-Za-z]/));
        }

        this.index++;
        return new LatexNode('operator', character);
    }

    private ParseCommand(): LatexNode {
        this.index++;
        const command = /[A-Za-z]/.test(this.source[this.index] ?? '') ? this.ConsumeWhile(/[A-Za-z]/) : (this.source[this.index++] ?? '');

        if (command === 'frac') {
            return new LatexNode('fraction', '', [this.ParseArgument(), this.ParseArgument()]);
        }
        if (command === 'sqrt') {
            return new LatexNode('sqrt', '', [this.ParseArgument()]);
        }
        if (command === 'text' || command === 'mathrm' || command === 'mathbf') {
            return new LatexNode('text', this.ParseGroupText());
        }
        if (command === 'left' || command === 'right') {
            return this.ParseAtom();
        }
        if ([',', ';', '!', 'quad', 'qquad'].includes(command)) {
            return new LatexNode('text', command === 'quad' ? ' ' : command === 'qquad' ? '  ' : '');
        }

        const symbol = command_symbols[command];
        return symbol ? new LatexNode(symbol.type, symbol.content) : new LatexNode('identifier', command);
    }

    private ParseArgument(): LatexNode {
        while (/\s/.test(this.source[this.index] ?? '')) {
            this.index++;
        }
        return this.ParseAtom();
    }

    private ParseGroupText(): string {
        while (/\s/.test(this.source[this.index] ?? '')) {
            this.index++;
        }
        if (this.source[this.index] !== '{') {
            return this.source[this.index++] ?? '';
        }

        this.index++;
        const start = this.index;
        let depth = 1;
        while (this.index < this.source.length && depth > 0) {
            if (this.source[this.index] === '{') {
                depth++;
            }
            if (this.source[this.index] === '}') {
                depth--;
            }
            this.index++;
        }
        return this.source.slice(start, Math.max(start, this.index - 1));
    }

    private ConsumeWhile(pattern: RegExp): string {
        const start = this.index;
        while (this.index < this.source.length && pattern.test(this.source[this.index])) {
            this.index++;
        }
        return this.source.slice(start, this.index);
    }

    Parse(): LatexNode {
        return new LatexNode('row', '', this.ParseSequence());
    }
}

export function ParseLatex(source: string): LatexNode {
    return new LatexParser(source).Parse();
}
