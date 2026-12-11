import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useLocalStorage } from './hooks/useLocalStorage';

const ThemeContext = createContext(null);

const THEME_ATTRIBUTE = 'data-theme';
const STORAGE_KEY = 'senova-theme';

export const ThemeProvider = ({ children, defaultTheme = 'system' }) => {
  const [theme, setTheme] = useLocalStorage(STORAGE_KEY, defaultTheme);
  const [resolvedTheme, setResolvedTheme] = useState('light');
  const [mounted, setMounted] = useState(false);

  // Apply theme to document
  useEffect(() => {
    setMounted(true);

    const root = document.documentElement;
    let resolved;

    if (theme === 'system') {
      resolved = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } else {
      resolved = theme;
    }

    setResolvedTheme(resolved);
    root.setAttribute(THEME_ATTRIBUTE, resolved);
    root.classList.toggle('dark', resolved === 'dark');
  }, [theme]);

  // Listen for system theme changes
  useEffect(() => {
    if (theme !== 'system') return;

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e) => {
      const resolved = e.matches ? 'dark' : 'light';
      setResolvedTheme(resolved);
      document.documentElement.setAttribute(THEME_ATTRIBUTE, resolved);
      document.documentElement.classList.toggle('dark', resolved === 'dark');
    };

    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => {
      if (prev === 'light') return 'dark';
      if (prev === 'dark') return 'system';
      return 'light';
    });
  };

  const setLightTheme = () => setTheme('light');
  const setDarkTheme = () => setTheme('dark');
  const setSystemTheme = () => setTheme('system');

  const value = useMemo(
    () => ({
      theme,
      resolvedTheme,
      setTheme,
      toggleTheme,
      setLightTheme,
      setDarkTheme,
      setSystemTheme,
      mounted,
    }),
    [theme, resolvedTheme, setTheme]
  );

  if (!mounted) {
    return (
      <ThemeContext.Provider value={value}>
        {children}
      </ThemeContext.Provider>
    );
  }

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};

export default ThemeProvider;