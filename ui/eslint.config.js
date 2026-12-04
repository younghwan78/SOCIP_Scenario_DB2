// D-2 quality gate: a small rule set that CI enforces (npm run lint). Rules that would only restyle working code
// are left out; rules are added when the code they guard is clean.
import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import jsxA11y from 'eslint-plugin-jsx-a11y'

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'coverage'] },
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended, jsxA11y.flatConfigs.recommended],
    languageOptions: { ecmaVersion: 2022, globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      // inline prompts (register reason, timeline search) focus their field on purpose
      'jsx-a11y/no-autofocus': 'off',
    },
  },
  {
    // Frozen diagrams (IP sequence / timing): their look and pointer behaviour are pinned and the files are not edited
    // for lint. Keyboard access to them is a separate, deliberate change.
    files: [
      'src/lib/sequence.ts', 'src/components/GraphView.tsx', 'src/components/IpInternalView.tsx', 'src/components/TimelineView.tsx',
      'src/components/CadenceView.tsx', 'src/components/TimingCompare.tsx', 'src/components/HandoffView.tsx', 'src/components/TimingCharts.tsx',
    ],
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: {
      'react-hooks/exhaustive-deps': 'off',
      'jsx-a11y/click-events-have-key-events': 'off',
      'jsx-a11y/no-static-element-interactions': 'off',
      'jsx-a11y/no-noninteractive-tabindex': 'off',
      'jsx-a11y/no-noninteractive-element-interactions': 'off',
    },
  },
)
