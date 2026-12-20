import { registerSW } from 'virtual:pwa-register';
import '@fontsource-variable/inter/opsz.css';
import { applyTheme } from './theme';
import './components/app-shell';

applyTheme();

// The new version takes over at once (autoUpdate); the app reloads when nothing can be lost.
registerSW({ immediate: true, onNeedReload: () => document.querySelector('app-shell')?.updateReady() });
