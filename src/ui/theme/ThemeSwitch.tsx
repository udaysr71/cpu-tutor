/** The theme switch: a pill with a sliding knob and the current theme's name. */
import { switchTheme, useTheme } from './theme.ts';

export function ThemeSwitch() {
  const theme = useTheme((s) => s.theme);
  const label = theme === 'dark' ? 'Dark' : 'Light';
  const other = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      className="theme-switch"
      role="switch"
      aria-checked={theme === 'light'}
      aria-label="Light theme"
      title={`Change to the ${other} theme`}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        switchTheme(r.left + r.width / 2, r.top + r.height / 2);
      }}
    >
      <span className="track">
        <span className="knob" />
      </span>
      <span className="label" aria-hidden="true">
        {label}
      </span>
    </button>
  );
}
