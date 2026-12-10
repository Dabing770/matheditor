/*
 * Toolbar contents.
 * Special characters follow the groups of the Finnish matriculation exam editor
 * (digabi/rich-text-editor). `c` is inserted as text outside formulas, `tex`
 * inside formulas. `pop` marks the characters shown in the always-visible row.
 */
window.ME_SYMBOL_GROUPS = [
  {
    id: 'basic',
    chars: [
      { c: '°', tex: '^{\\circ}', pop: true },
      { c: '·', tex: '\\cdot', pop: true },
      { c: '×', tex: '\\times', pop: true },
      { c: '±', tex: '\\pm', pop: true },
      { c: '∞', tex: '\\infty', pop: true },
      { c: '²', tex: '^2', pop: true },
      { c: '³', tex: '^3', pop: true },
      { c: '½', tex: '\\frac{1}{2}', pop: true },
      { c: '⅓', tex: '\\frac{1}{3}', pop: true },
      { c: 'π', tex: '\\pi', pop: true },
      { c: '‰', tex: '\\text{‰}', pop: true },
      { c: 'α', tex: '\\alpha', pop: true },
      { c: 'β', tex: '\\beta', pop: true },
      { c: 'Γ', tex: '\\Gamma' },
      { c: 'γ', tex: '\\gamma' },
      { c: 'Δ', tex: '\\Delta' },
      { c: 'δ', tex: '\\delta' },
      { c: 'ε', tex: '\\varepsilon' },
      { c: 'ζ', tex: '\\zeta' },
      { c: 'η', tex: '\\eta' },
      { c: 'θ', tex: '\\theta' },
      { c: 'ϑ', tex: '\\vartheta' },
      { c: 'ι', tex: '\\iota' },
      { c: 'κ', tex: '\\kappa' },
      { c: 'Λ', tex: '\\Lambda' },
      { c: 'λ', tex: '\\lambda' },
      { c: 'μ', tex: '\\mu' },
      { c: 'ν', tex: '\\nu' },
      { c: 'Ξ', tex: '\\Xi' },
      { c: 'ξ', tex: '\\xi' },
      { c: 'Π', tex: '\\Pi' },
      { c: 'ρ', tex: '\\rho' },
      { c: 'Σ', tex: '\\Sigma' },
      { c: 'σ', tex: '\\sigma' },
      { c: 'τ', tex: '\\tau' },
      { c: 'Υ', tex: '\\Upsilon' },
      { c: 'υ', tex: '\\upsilon' },
      { c: 'Φ', tex: '\\Phi' },
      { c: 'φ', tex: '\\varphi' },
      { c: 'ϕ', tex: '\\phi' },
      { c: 'χ', tex: '\\chi' },
      { c: 'Ψ', tex: '\\Psi' },
      { c: 'ψ', tex: '\\psi' },
      { c: 'Ω', tex: '\\Omega' },
      { c: 'ω', tex: '\\omega' },
      { c: '∂', tex: '\\partial' }
    ]
  },
  {
    id: 'algebra',
    chars: [
      { c: '≠', tex: '\\neq', pop: true },
      { c: '≈', tex: '\\approx', pop: true },
      { c: '≤', tex: '\\leq', pop: true },
      { c: '≥', tex: '\\geq', pop: true },
      { c: '<', tex: '<' },
      { c: '>', tex: '>' },
      { c: '∼', tex: '\\sim' },
      { c: '≡', tex: '\\equiv' },
      { c: '≢', tex: '\\not\\equiv' },
      { c: '∘', tex: '\\circ' },
      { c: '…', tex: '\\ldots' },
      { c: '∝', tex: '\\propto' }
    ]
  },
  {
    id: 'geometry',
    chars: [
      { c: '∢', tex: '\\sphericalangle', pop: true },
      { c: '∠', tex: '\\angle' },
      { c: '|', tex: '\\mid', pop: true },
      { c: '‖', tex: '\\parallel', pop: true },
      { c: '⊥', tex: '\\perp' },
      { c: '△', tex: '\\triangle' },
      { c: '⇌', tex: '\\rightleftharpoons' },
      { c: '↑', tex: '\\uparrow' },
      { c: '↓', tex: '\\downarrow' },
      { c: '↗', tex: '\\nearrow' },
      { c: '↘', tex: '\\searrow' },
      { c: '↔', tex: '\\leftrightarrow' }
    ]
  },
  {
    id: 'logic',
    chars: [
      { c: '→', tex: '\\rightarrow', pop: true },
      { c: '⇒', tex: '\\Rightarrow', pop: true },
      { c: '⇔', tex: '\\Leftrightarrow', pop: true },
      { c: '∈', tex: '\\in', pop: true },
      { c: '∉', tex: '\\notin' },
      { c: 'ℕ', tex: '\\mathbb{N}' },
      { c: 'ℤ', tex: '\\mathbb{Z}', pop: true },
      { c: 'ℚ', tex: '\\mathbb{Q}' },
      { c: 'ℝ', tex: '\\mathbb{R}', pop: true },
      { c: 'ℂ', tex: '\\mathbb{C}' },
      { c: '∃', tex: '\\exists' },
      { c: '∀', tex: '\\forall' },
      { c: '∩', tex: '\\cap' },
      { c: '∪', tex: '\\cup' },
      { c: '∖', tex: '\\setminus' },
      { c: '⊂', tex: '\\subset' },
      { c: '⊆', tex: '\\subseteq' },
      { c: '⊄', tex: '\\not\\subset' },
      { c: '∅', tex: '\\emptyset' },
      { c: '∧', tex: '\\wedge' },
      { c: '∨', tex: '\\vee' },
      { c: '¬', tex: '\\neg' },
      { c: '∇', tex: '\\nabla' }
    ]
  }
];

/*
 * Formula commands, shown while a formula is open.
 * `label` is rendered with MathJax for the button face.
 * `mq` is how the visual editor (MathQuill) inserts it: [method, argument, keystrokes after].
 * `tex` is inserted into the LaTeX box instead; ‸ marks where the cursor goes.
 * When `mq` is null, or MathQuill cannot handle it, the LaTeX box is used.
 */
window.ME_COMMANDS = [
  { label: '\\frac{\\square}{\\square}', mq: ['cmd', '\\frac'], tex: '\\frac{‸}{}' },
  { label: '\\sqrt{\\square}', mq: ['cmd', '\\sqrt'], tex: '\\sqrt{‸}' },
  { label: '\\sqrt[\\square]{\\square}', mq: ['cmd', '\\nthroot'], tex: '\\sqrt[‸]{}' },
  { label: '\\square^{\\square}', mq: ['cmd', '^'], tex: '^{‸}' },
  { label: '\\square_{\\square}', mq: ['cmd', '_'], tex: '_{‸}' },
  { label: '\\left(\\square\\right)', mq: ['cmd', '('], tex: '\\left(‸\\right)' },
  { label: '\\left[\\square\\right]', mq: ['cmd', '['], tex: '\\left[‸\\right]' },
  { label: '\\left|\\square\\right|', mq: ['cmd', '|'], tex: '\\left|‸\\right|' },
  { label: '\\int_{\\square}^{\\square}', mq: ['cmd', '\\int'], tex: '\\int_{‸}^{}' },
  { label: '\\sum_{\\square}^{\\square}', mq: ['cmd', '\\sum'], tex: '\\sum_{‸}^{}' },
  { label: '\\lim_{\\square}', mq: ['write', '\\lim_{}', ['Left']], tex: '\\lim_{‸}' },
  { label: '\\lim_{x\\to\\infty}', mq: ['write', '\\lim_{x\\to\\infty}'], tex: '\\lim_{x\\to\\infty}' },
  { label: '\\overrightarrow{\\square}', mq: ['write', '\\overrightarrow{}', ['Left']], tex: '\\overrightarrow{‸}' },
  { label: '\\overline{\\square}', mq: ['cmd', '\\overline'], tex: '\\overline{‸}' },
  { label: '\\binom{\\square}{\\square}', mq: ['cmd', '\\binom'], tex: '\\binom{‸}{}' },
  { label: '\\sin', mq: ['write', '\\sin'], tex: '\\sin' },
  { label: '\\cos', mq: ['write', '\\cos'], tex: '\\cos' },
  { label: '\\tan', mq: ['write', '\\tan'], tex: '\\tan' },
  { label: '\\ln', mq: ['write', '\\ln'], tex: '\\ln' },
  { label: '\\log_{\\square}', mq: ['write', '\\log_{}', ['Left']], tex: '\\log_{‸}' },
  { label: '\\text{Aa}', mq: ['cmd', '\\text'], tex: '\\text{‸}' },
  { label: '\\begin{cases}\\square\\\\\\square\\end{cases}', mq: null, tex: '\\begin{cases} ‸ \\\\  \\end{cases}' },
  { label: '\\begin{pmatrix}\\square&\\square\\\\\\square&\\square\\end{pmatrix}', mq: null, tex: '\\begin{pmatrix} ‸ &  \\\\  &  \\end{pmatrix}' }
];
