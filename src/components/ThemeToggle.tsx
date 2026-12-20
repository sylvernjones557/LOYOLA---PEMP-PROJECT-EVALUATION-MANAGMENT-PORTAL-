import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

type Theme = 'dark' | 'light';

function currentTheme(): Theme {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

/**
 * Light/dark theme toggle — icon + small text label, shown on every page
 * (landing nav, portal top bars, student QR intake header).
 * State lives on <html data-theme> (set pre-paint by the inline script in
 * index.html) and persists in localStorage; instances sync via a window
 * event because desktop + mobile headers can both be mounted.
 */
export function ThemeToggle({ className = '' }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>(() => currentTheme());

  useEffect(() => {
    const sync = () => setTheme(currentTheme());
    window.addEventListener('pemp-theme-change', sync);
    return () => window.removeEventListener('pemp-theme-change', sync);
  }, []);

  const toggle = () => {
    const next: Theme = currentTheme() === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    document.documentElement.classList.toggle('dark', next === 'dark');
    try {
      localStorage.setItem('pemp-theme', next);
    } catch {
      /* storage unavailable (private mode) — theme still applies this session */
    }
    setTheme(next);
    window.dispatchEvent(new Event('pemp-theme-change'));
  };

  const isLight = theme === 'light';

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={isLight ? 'Switch to dark theme' : 'Switch to light theme'}
      title={isLight ? 'Switch to dark theme' : 'Switch to light theme'}
      className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 rounded-[10px] border border-white/[0.12] bg-white/[0.05] hover:bg-white/[0.1] text-[12px] font-medium text-text-secondary hover:text-on-surface transition-colors shrink-0 ${className}`}
    >
      {isLight ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
      <span>{isLight ? 'Dark' : 'Light'}</span>
    </button>
  );
}
