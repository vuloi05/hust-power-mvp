import { Icon } from '../../components/Icon';
import { useI18n, type ThemeMode } from '../../i18n';

export interface ThemeToggleProps {
  readonly theme: ThemeMode;
  readonly onToggle: () => void;
}

export function ThemeToggle({ theme, onToggle }: ThemeToggleProps) {
  const { t } = useI18n();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      role="switch"
      className={`pl-ws-theme-switch ${isDark ? 'is-dark' : 'is-light'}`}
      onClick={onToggle}
      aria-checked={isDark}
      aria-label={t.themeToggleAria(theme)}
      title={t.themeToggleAria(theme)}
    >
      <span className="pl-ws-theme-switch-track" aria-hidden="true">
        <span className="pl-ws-theme-switch-glyph is-sun">
          <Icon name="pl-sun" size={16} />
        </span>
        <span className="pl-ws-theme-switch-glyph is-moon">
          <Icon name="pl-moon" size={16} />
        </span>
        <span className="pl-ws-theme-switch-thumb">
          <Icon name={isDark ? 'pl-moon' : 'pl-sun'} size={16} />
        </span>
      </span>
    </button>
  );
}
