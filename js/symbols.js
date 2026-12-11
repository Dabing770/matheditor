/*
 * Toolbar contents, copied from the Finnish matriculation exam editor
 * (digabi/rich-text-editor: src/app/components/toolbar/math-char-data.ts and
 * math-shortcut-data.ts) so that every button produces the same LaTeX.
 *
 * Special characters: `c` is the button face and what is inserted as text outside
 * formulas; `tex` is what goes into a formula (when digabi gives no LaTeX, the
 * character itself). `cmd` means the visual editor inserts it with MathQuill's
 * cmd() instead of write(). `pop` marks the characters shown in the always-visible
 * row: as in digabi, the first 13 / 3 / 3 / 6 characters of each group.
 *
 * The character and command lists come from digabi/rich-text-editor:
 *   Copyright 2017 Matriculation Examination Board, Finland
 *   Permission is hereby granted, free of charge, to any person obtaining a copy of this software
 *   and associated documentation files (the "Software"), to deal in the Software without
 *   restriction, including without limitation the rights to use, copy, modify, merge, publish,
 *   distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
 *   Software is furnished to do so, subject to the following conditions:
 *   The above copyright notice and this permission notice shall be included in all copies or
 *   substantial portions of the Software.
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
 *   BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
 *   NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
 *   DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 *   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */
(function () {
  const groups = [
    {
      id: 'basic',
      popular: 13,
      chars: [
        ['°'], ['·', '\\cdot'], ['×', '\\times'], ['±', '\\pm'], ['∞', '\\infty'], ['²', '^2'], ['³', '^3'],
        ['½', '\\frac{1}{2}'], ['⅓', '\\frac{1}{3}'], ['π', '\\pi'], ['‰'], ['α', '\\alpha'], ['β', '\\beta'],
        ['Γ', '\\Gamma'], ['γ', '\\gamma'], ['Δ', '\\Delta'], ['δ', '\\delta'], ['ε', '\\varepsilon'],
        ['ζ', '\\zeta'], ['η', '\\eta'], ['θ', '\\theta'], ['ϑ', '\\vartheta'], ['ι', '\\iota'], ['κ', '\\kappa'],
        ['Λ', '\\Lambda'], ['λ', '\\lambda'], ['µ', '\\mu'], ['ν', '\\nu'], ['Ξ', '\\Xi'], ['ξ', '\\xi'],
        ['∏', '\\Pi'], ['ρ', '\\rho'], ['∑', '\\Sigma'], ['σ', '\\sigma'], ['τ', '\\tau'], ['Υ', '\\Upsilon'],
        ['υ', '\\upsilon'], ['Φ', '\\Phi'], ['ϕ', '\\phi'], ['χ', '\\chi'], ['Ψ', '\\Psi'], ['ψ', '\\psi'],
        ['Ω', '\\Omega'], ['ω', '\\omega'], ['∂', '\\partial'], ['φ', '\\varphi']
      ]
    },
    {
      id: 'algebra',
      popular: 3,
      chars: [
        ['≠', '\\neq'], ['≈', '\\approx'], ['≤', '\\leq'], ['≥', '\\geq'], ['<'], ['>'], ['∼', '\\sim'],
        ['≡', '\\equiv'], ['≢', '\\not\\equiv'], ['∘', '\\circ'], ['…', '\\ldots'], ['∝', '\\propto']
      ]
    },
    {
      id: 'geometry',
      popular: 3,
      chars: [
        ['∢', '\\sphericalangle'], ['|', '\\mid'], ['‖', '\\parallel'], ['⇌', '\\xrightleftharpoons', true], ['⇅'],
        ['∠', '\\angle'], ['↑', '\\uparrow'], ['↗', '\\nearrow'], ['↘', '\\searrow'], ['↓', '\\downarrow'],
        ['↔', '\\leftrightarrow'], ['⊥', '\\perp']
      ]
    },
    {
      id: 'logic',
      popular: 6,
      chars: [
        ['→', '\\rightarrow'], ['⇒', '\\Rightarrow'], ['⇔', '\\Leftrightarrow'], ['∈', '\\in'], ['ℤ', '\\mathbb{Z}'],
        ['ℝ', '\\mathbb{R}'], ['∃', '\\exists'], ['∀', '\\forall'], ['ℕ', '\\mathbb{N}'], ['ℚ', '\\mathbb{Q}'],
        ['∩', '\\cap'], ['∪', '\\cup'], ['∖', '\\setminus'], ['⊂', '\\subset'], ['⊄', '\\not\\subset'],
        ['∉', '\\notin'], ['∅', '\\varnothing'], ['∧', '\\wedge'], ['∨', '\\vee'], ['¬', '\\neg'], ['∇', '\\nabla']
      ]
    }
  ];

  window.ME_SYMBOL_GROUPS = groups.map(g => ({
    id: g.id,
    chars: g.chars.map(([c, tex, cmd], i) => ({ c, tex: tex || c, cmd: !!cmd, pop: i < g.popular }))
  }));

  /*
   * Formula commands, shown while a formula is open, in digabi's order.
   * `action` and `fn` are passed to the visual editor as mq[fn](action) (fn defaults to cmd).
   * `label` is what is inserted when the LaTeX box has the focus; X marks the empty places.
   * The button face is the label rendered with X shown as a box (or the action when there is no label).
   */
  window.ME_COMMANDS = [
    { action: '\\sqrt', label: '\\sqrt{X}' },
    { action: '^', label: 'x^{X}' },
    { action: '\\frac', label: '\\frac{X}{X}' },
    { action: '\\int', label: '\\int_{X}^{X}' },
    { action: '\\lim_', label: '\\lim_{X}', fn: 'typedText' },
    { action: '\\overrightarrow', label: '\\overrightarrow{X}' },
    { action: '\\overleftarrow', label: '\\overleftarrow{X}' },
    { action: '\\sin' },
    { action: '\\cos' },
    { action: '\\tan' },
    { action: '|', label: '\\left|X\\right|' },
    { action: '[', label: '\\left[X\\right]' },
    { action: ']x]', label: ']X]', fn: 'write' },
    { action: '\\cases', label: '\\begin{cases}\nX\\\\\nX\n\\end{cases}' },
    { action: '\\matrix', label: '\\begin{matrix}\nX&X\\\\\nX&X\n\\end{matrix}' },
    { action: '\\frac{a}{b}^{\\text{(}x}', label: '\\frac{X}{X}^{\\text{(}X}', fn: 'write' },
    { action: '\\binom', label: '\\binom{X}{X}' },
    { action: '\\nthroot', label: '\\sqrt[X]{X}' },
    { action: '_', label: 'x_X' },
    { action: '\\sum', label: '\\sum_{X}^{X}' },
    { action: '\\intsub', label: '\\bigg/_{\\!\\!\\!\\!X}^{X}' },
    { action: '\\lim_{x\\rightarrow\\infty}', label: '\\lim_{x\\rightarrow\\infty}', fn: 'write' },
    { action: '\\underrightarrow', label: '\\underrightarrow{X}' },
    { action: '\\overline', label: '\\overline{X}' },
    { action: '\\bar{\\text{i}}', fn: 'write' },
    { action: '\\bar{\\text{j}}', fn: 'write' },
    { action: '\\bar{\\text{k}}', fn: 'write' },
    { action: '(', label: '\\left(X\\right)' },
    { action: ']x[', label: ']X[', fn: 'write' },
    { action: '[x[', label: '[X[', fn: 'write' },
    { action: '_{ }^{ } ', label: '_{X}^{X}X', fn: 'write' },
    { action: '\\array', label: '\\begin{array}{l|l}\nX&X\\\\\n\\hline\nX&X\n\\end{array}' },
    { action: '^{x\\text{)}}\\frac{a}{b}', label: '^{X\\text{)}}\\frac{X}{X}', fn: 'write' },
    { action: '\\mathrm', label: '\\mathrm{T}' }
  ];
})();
